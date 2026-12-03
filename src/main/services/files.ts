import { access, realpath, stat, lstat, link, unlink, rename, mkdtemp, rmdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { Stats } from 'node:fs';
import { MediaError } from './errors.ts';

export interface FileIdentity { dev: number; ino: number; size: number; mtimeMs: number }
export interface InputFile { path: string; identity: FileIdentity }
export interface TargetFile { path: string; existing?: FileIdentity }
export interface TemporaryOutput { directory: string; path: string }
export function identity(info: Stats): FileIdentity {
  return { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs };
}
function sameFile(a: FileIdentity, b: FileIdentity): boolean { return a.dev === b.dev && a.ino === b.ino; }
function unchanged(a: FileIdentity, b: FileIdentity): boolean { return sameFile(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs; }
export async function readInput(path: unknown): Promise<InputFile> {
  if (typeof path !== 'string' || !path || path.includes('\0') || path.length > 32768) throw new MediaError('INVALID_INPUT', '無效的來源路徑。');
  const canonical = await realpath(path);
  const info = await stat(canonical);
  if (!info.isFile()) throw new MediaError('INVALID_INPUT', '請選擇一般影音檔案。');
  await access(canonical, constants.R_OK);
  return { path: canonical, identity: identity(info) };
}
export async function validateInput(input: InputFile): Promise<void> {
  const current = await readInput(input.path);
  if (!unchanged(input.identity, current.identity)) throw new MediaError('INVALID_INPUT', '來源檔案已變更，請重新選取。');
}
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
export async function createTemporary(target: TargetFile): Promise<TemporaryOutput> {
  const directory = await mkdtemp(join(dirname(target.path), '.mediaweave-'));
  return { directory, path: join(directory, `output${extname(target.path)}`) };
}
export async function cleanupTemporary(temp: TemporaryOutput): Promise<void> {
  await unlink(temp.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(temp.directory);
}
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
