import { access, realpath, stat, lstat, link, unlink, rename, mkdtemp, rmdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { Stats } from 'node:fs';
import { MediaError } from './errors.ts';

/**
 * 檔案身分與版本快照，以裝置、inode、大小及修改時間辨識檔案變更。
 */
export interface FileIdentity { dev: number; ino: number; size: number; mtimeMs: number }
/**
 * 已解析真實路徑並取得身分快照的來源檔案。
 */
export interface InputFile { path: string; identity: FileIdentity }
/**
 * 驗證過的輸出路徑；existing 保存選取當時既有檔案的快照。
 */
export interface TargetFile { path: string; existing?: FileIdentity }
/**
 * 本次工作專屬的暫存目錄與保留輸出副檔名的檔案路徑。
 */
export interface TemporaryOutput { directory: string; path: string }
/**
 * 從檔案狀態擷取身分與變更比對需要的欄位。
 * @param info 檔案系統回傳的狀態。
 * @returns 不含其他檔案屬性的身分快照。
 */
export function identity(info: Stats): FileIdentity {
  return { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs };
}
/**
 * 以裝置編號與 inode 比對是否指向同一檔案，包括硬連結。
 * @param a 第一份身分快照。
 * @param b 第二份身分快照。
 * @returns 兩者指向相同檔案時為 true。
 */
function sameFile(a: FileIdentity, b: FileIdentity): boolean { return a.dev === b.dev && a.ino === b.ino; }
/**
 * 同時比對檔案身分、大小與修改時間，判斷快照是否仍一致。
 * @param a 原始身分快照。
 * @param b 目前身分快照。
 * @returns 所有追蹤欄位一致時為 true。
 */
function unchanged(a: FileIdentity, b: FileIdentity): boolean { return sameFile(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs; }
/**
 * 解析真實路徑，確認來源為可讀的一般檔案並保存身分。
 * @param path 尚待驗證的本機路徑。
 * @returns 正規化路徑與檔案身分快照。
 * @throws {MediaError} 路徑格式或檔案類型無效；檔案系統錯誤原樣交由上層處理。
 */
export async function readInput(path: unknown): Promise<InputFile> {
  if (typeof path !== 'string' || !path || path.includes('\0') || path.length > 32768) throw new MediaError('INVALID_INPUT', '無效的來源路徑。');
  const canonical = await realpath(path);
  const info = await stat(canonical);
  if (!info.isFile()) throw new MediaError('INVALID_INPUT', '請選擇一般影音檔案。');
  await access(canonical, constants.R_OK);
  return { path: canonical, identity: identity(info) };
}
/**
 * 重新讀取來源，確認檔案仍與選取時的身分快照一致。
 * @param input 原先保存的來源參照。
 * @returns 驗證完成後結束。
 * @throws {MediaError} 來源已變更時回報 INVALID_INPUT。
 */
export async function validateInput(input: InputFile): Promise<void> {
  const current = await readInput(input.path);
  if (!unchanged(input.identity, current.identity)) throw new MediaError('INVALID_INPUT', '來源檔案已變更，請重新選取。');
}
/**
 * 檢查輸出資料夾權限、副檔名及來源衝突，保存既有目標快照。
 * 不預先建立或保留輸出檔案，提交時仍須處理後續出現的衝突。
 * @param path 原生儲存對話框回傳的輸出路徑。
 * @param input 不可被覆寫的來源參照。
 * @param extension 預設要求的副檔名，不含句點。
 * @returns 正規化的目標路徑與可選的既有檔案身分。
 * @throws {MediaError} 副檔名錯誤、目標為符號連結或與來源相同。
 */
export async function targetFile(path: string, input: InputFile, extension: string): Promise<TargetFile> {
  const directory = await realpath(dirname(path));
  await access(directory, constants.W_OK);
  const finalPath = join(directory, basename(path));
  if (extname(finalPath).toLowerCase() !== `.${extension}`) throw new MediaError('INVALID_INPUT', `輸出副檔名必須為 .${extension}。`);
  if (resolve(finalPath) === resolve(input.path)) throw new MediaError('OUTPUT_CONFLICT', '輸出不可與來源檔案相同。');
  try {
    const info = await lstat(finalPath);
    if (info.isSymbolicLink() || !info.isFile()) throw new MediaError('OUTPUT_CONFLICT', '輸出目標不可為符號連結或資料夾。');
    if (sameFile(identity(info), input.identity)) throw new MediaError('OUTPUT_CONFLICT', '輸出與來源指向同一個檔案。');
    return { path: finalPath, existing: identity(info) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { path: finalPath };
    throw error;
  }
}
/**
 * 在輸出資料夾內建立唯一暫存目錄，避免跨檔案系統提交。
 * @param target 已驗證的最終輸出目標。
 * @returns 本工作擁有的目錄與暫存檔案路徑；尚未建立媒體檔。
 */
export async function createTemporary(target: TargetFile): Promise<TemporaryOutput> {
  const directory = await mkdtemp(join(dirname(target.path), '.mediaweave-'));
  return { directory, path: join(directory, `output${extname(target.path)}`) };
}
/**
 * 移除本工作的暫存檔與空目錄，不遞迴刪除其他內容。
 * @param temp 本工作建立的暫存輸出參照。
 * @returns 清理完成後結束；暫存檔已不存在時仍嘗試移除目錄。
 * @throws 目錄非空或權限不足等檔案系統錯誤。
 */
export async function cleanupTemporary(temp: TemporaryOutput): Promise<void> {
  await unlink(temp.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(temp.directory);
}
/**
 * 重新驗證來源後提交暫存結果；未授權覆寫時以硬連結避免取代既有檔案。
 * 覆寫僅針對與原快照一致的目標；成功後的暫存清理由呼叫端另外處理。
 * @param temp 通過輸出媒體檢查的暫存結果。
 * @param target 最終輸出路徑及選取時的目標快照。
 * @param input 需再次確認未變更的來源參照。
 * @param overwrite 使用者是否已明確確認覆寫既有目標。
 * @returns 最終檔名提交成功後結束。
 * @throws {MediaError} 來源或既有目標已變更；提交失敗的檔案系統錯誤由上層處理。
 */
export async function commitOutput(temp: TemporaryOutput, target: TargetFile, input: InputFile, overwrite: boolean): Promise<void> {
  await validateInput(input);
  if (target.existing && overwrite) {
    // Consent applies only to the version selected by the native save dialog.
    const info = await lstat(target.path).catch(() => undefined);
    if (!info || !info.isFile() || !unchanged(identity(info), target.existing) || sameFile(identity(info), input.identity)) {
      throw new MediaError('OUTPUT_CONFLICT', '輸出目標已變更，請重新選擇位置。');
    }
    await rename(temp.path, target.path);
  } else {
    // link is atomic and cannot replace a file created while conversion was running.
    await link(temp.path, target.path);
  }
  // The caller cleans up separately. Once the final name is committed, a
  // temporary-directory cleanup error must not be reported as a failed commit.
}
