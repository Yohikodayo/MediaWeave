/**
 * @file 提供建置階段的同步命令、檔案雜湊及 Mach-O 相容性檢查。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/**
 * 同步執行建置檢查命令，限制執行時間與回傳資料大小。
 * @param {string} file 執行檔路徑。
 * @param {string[]} args 以陣列傳入的命令參數。
 * @returns {string} UTF-8 格式的 stdout。
 * @throws 命令失敗、逾時或輸出超過上限時的子程序錯誤。
 */
export function run(file, args) { return execFileSync(file, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024 }); }
/**
 * 讀取檔案並計算 SHA-256，供來源檔與引擎完整性檢查使用。
 * @param {string} path 要計算雜湊的檔案路徑。
 * @returns {Promise<string>} 十六進位 SHA-256 字串。
 */
export async function sha256(path) { return createHash('sha256').update(await readFile(path)).digest('hex'); }
/**
 * 以 Apple 命令列工具檢查 arm64、最低 macOS 與動態函式庫相依性。
 * @param {string} path 要檢查的 Mach-O 執行檔路徑。
 * @returns {object} 架構、最低系統版本與系統相依函式庫清單。
 * @throws {Error} 執行平台不符、包含非系統函式庫或最低系統高於 12.0。
 */
export function checkBinary(path) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Engine preparation and packaging require an Apple Silicon Mac.');
  const architecture = run('/usr/bin/lipo', ['-archs', path]).trim();
  if (architecture !== 'arm64') throw new Error(`${path}: expected a standalone arm64 executable, got ${architecture}`);
  const dependencies = run('/usr/bin/otool', ['-L', path]).split('\n').slice(1).map(line => line.trim().split(' ')[0]).filter(Boolean);
  if (dependencies.some(dep => !dep.startsWith('/usr/lib/') && !dep.startsWith('/System/Library/'))) throw new Error(`${path}: non-system dynamic dependencies are not supported: ${dependencies.join(', ')}`);
  const loadCommands = run('/usr/bin/otool', ['-l', path]);
  const minVersion = /cmd LC_BUILD_VERSION[\s\S]*?\bminos\s+([\d.]+)/.exec(loadCommands)?.[1] ?? /cmd LC_VERSION_MIN_MACOSX[\s\S]*?\bversion\s+([\d.]+)/.exec(loadCommands)?.[1];
  if (!minVersion || Number(minVersion.split('.')[0]) > 12 || (minVersion.startsWith('12.') && Number(minVersion.split('.')[1]) > 0)) throw new Error(`${path}: requires macOS ${minVersion ?? 'unknown'}; target is 12.0`);
  return { architecture, minimumMacOS: minVersion, dependencies };
}
