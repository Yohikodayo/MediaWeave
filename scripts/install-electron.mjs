/**
 * @file 透過已校驗的官方 ZIP 與 macOS ditto 修復不完整的 Electron 安裝。
 */
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { access, readFile, writeFile, rename, rm, mkdtemp, lstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execute } from './build-engines.mjs';

const require = createRequire(import.meta.url);
const relativeExecutable = 'Electron.app/Contents/MacOS/Electron';

/**
 * 核對解壓目錄的版本與主要執行檔，確認可供目前 macOS 安裝流程使用。
 * @param {string} dist Electron 解壓目錄。
 * @param {string} version npm 套件要求的版本字串。
 * @returns {Promise<string>} 具有執行權限的 Electron 主程式路徑。
 * @throws {Error} 版本不符、主要執行檔缺少或沒有執行權限。
 */
export async function verifyElectronDistribution(dist, version) {
  if ((await readFile(join(dist, 'version'), 'utf8')).trim().replace(/^v/, '') !== version) throw new Error('Electron distribution version does not match the npm package.');
  const executable = join(dist, relativeExecutable);
  if (!(await lstat(executable)).isFile()) throw new Error('Electron executable is missing or invalid.');
  await access(executable, constants.X_OK);
  return executable;
}
/**
 * 使用 npm 套件內的官方雜湊核對 Electron ZIP，包括既有下載快取。
 * @param {string} path Electron ZIP 路徑。
 * @param {string} expected 對應版本與架構的 SHA-256。
 * @returns {Promise<void>} 壓縮檔雜湊相符後完成。
 * @throws {Error} 預期雜湊不存在、檔案無法讀取或雜湊不符。
 */
export async function verifyElectronArchive(path, expected) {
  const actual = createHash('sha256').update(await readFile(path)).digest('hex');
  if (typeof expected !== 'string' || actual !== expected) throw new Error('Electron archive SHA-256 mismatch. The incomplete or modified archive will not be installed.');
}
/**
 * 檢查並修復 Electron 安裝，於暫存目錄驗證成功後才替換 dist。
 * 重新解壓失敗時保留原安裝，已完整安裝時只修復 path.txt。
 * @param {object} [options={}] 安裝位置與可注入的下載、解壓依賴，供測試使用。
 * @param {string} [options.packageRoot] Electron npm 套件根目錄。
 * @param {Function} [options.download] 回傳已下載 ZIP 路徑的非同步函式。
 * @param {Function} [options.extract] 接收 ZIP 與目標目錄的非同步解壓函式。
 * @returns {Promise<string>} 可執行的 Electron 主程式路徑。
 * @throws {Error} 平台不符，或下載、校驗、解壓、檔案提交失敗。
 */
export async function ensureElectron(options = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('MediaWeave requires macOS arm64.');
  const packageRoot = options.packageRoot ?? dirname(require.resolve('electron/package.json'));
  const metadata = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  const dist = join(packageRoot, 'dist');
  const pathFile = join(packageRoot, 'path.txt');
  try {
    const executable = await verifyElectronDistribution(dist, metadata.version);
    await writeFile(pathFile, relativeExecutable);
    return executable;
  } catch { /* Missing or partial installations are repaired from the official ZIP. */ }

  const filename = `electron-v${metadata.version}-darwin-arm64.zip`;
  const checksums = JSON.parse(await readFile(join(packageRoot, 'checksums.json'), 'utf8'));
  console.log(`Repairing Electron ${metadata.version} for macOS arm64…`);
  const download = options.download ?? (async () => {
    // Resolve the downloader shipped with this exact Electron npm package.
    const electronRequire = createRequire(join(packageRoot, 'package.json'));
    const { downloadArtifact } = electronRequire('@electron/get');
    return downloadArtifact({ version: metadata.version, artifactName: 'electron', platform: 'darwin', arch: 'arm64', checksums });
  });
  const archive = await download();
  await verifyElectronArchive(archive, checksums[filename]);
  const staging = await mkdtemp(join(packageRoot, '.mediaweave-electron-'));
  const backup = join(packageRoot, `.mediaweave-electron-backup-${randomUUID()}`);
  let movedOld = false; let installedNew = false; let committed = false;
  try {
    const extract = options.extract ?? ((archive, destination) => execute('/usr/bin/ditto', ['-x', '-k', archive, destination]));
    await extract(archive, staging);
    await verifyElectronDistribution(staging, metadata.version);
    try { await rename(dist, backup); movedOld = true; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rename(staging, dist); installedNew = true;
    await writeFile(`${pathFile}.tmp`, relativeExecutable);
    await rename(`${pathFile}.tmp`, pathFile); committed = true;
    console.log('Electron executable installed and verified.');
    return join(dist, relativeExecutable);
  } catch (error) {
    if (installedNew && !committed) await rm(dist, { recursive: true, force: true });
    if (movedOld && !committed) await rename(backup, dist);
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
    await rm(`${pathFile}.tmp`, { force: true });
    if (committed && movedOld) await rm(backup, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await ensureElectron(); }
  catch (error) { console.error(`Electron setup failed: ${error.message}`); process.exitCode = 1; }
}
