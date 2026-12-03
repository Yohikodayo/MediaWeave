/**
 * @file 以隔離替身驗證 Electron 安裝修復、校驗拒絕與失敗時保留原安裝。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ensureElectron, verifyElectronArchive } from '../scripts/install-electron.mjs';

/**
 * 建立含版本、校驗資料與不完整舊安裝的測試目錄，結束後統一清理。
 * @param {Function} action 接收套件根目錄與替身 ZIP 路徑的非同步測試。
 * @returns {Promise<void>} 測試與清理結束後完成。
 */
async function fixture(action) {
  const root = await mkdtemp(join(tmpdir(), 'mediaweave-electron-'));
  try {
    await writeFile(join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    const archive = join(root, 'download.zip'); await writeFile(archive, 'verified fixture archive');
    const hash = createHash('sha256').update('verified fixture archive').digest('hex');
    await writeFile(join(root, 'checksums.json'), JSON.stringify({ 'electron-v1.0.0-darwin-arm64.zip': hash }));
    await mkdir(join(root, 'dist')); await writeFile(join(root, 'dist/partial'), 'previous installation');
    await action(root, archive);
  } finally { await rm(root, { recursive: true, force: true }); }
}
/**
 * 建立足以通過版本及主要執行檔檢查的測試替身，不代表真實 Electron。
 * @param {string} destination 替身解壓目錄。
 * @param {string} [version='1.0.0'] 替身版本字串。
 * @returns {Promise<void>} 替身檔案建立完成後結束。
 */
async function complete(destination, version = '1.0.0') {
  await mkdir(join(destination, 'Electron.app/Contents/MacOS'), { recursive: true });
  await writeFile(join(destination, 'Electron.app/Contents/MacOS/Electron'), 'executable fixture', { mode: 0o755 });
  await writeFile(join(destination, 'version'), version);
}
test('Electron repair verifies, stages and commits a complete distribution', async () => fixture(async (root, archive) => {
  const executable = await ensureElectron({ packageRoot: root, download: async () => archive, extract: async (_archive, destination) => complete(destination) });
  assert.equal(await readFile(executable, 'utf8'), 'executable fixture');
  assert.equal(await readFile(join(root, 'path.txt'), 'utf8'), 'Electron.app/Contents/MacOS/Electron');
  assert.equal((await readdir(root)).some(name => name.startsWith('.mediaweave-electron-')), false);
  await ensureElectron({ packageRoot: root, download: async () => { throw new Error('Must use the complete installation.'); } });
}));
test('failed or incomplete extraction preserves the previous installation', async () => fixture(async (root, archive) => {
  await assert.rejects(ensureElectron({ packageRoot: root, download: async () => archive, extract: async () => {} }));
  assert.equal(await readFile(join(root, 'dist/partial'), 'utf8'), 'previous installation');
  await assert.rejects(readFile(join(root, 'path.txt')));
  assert.equal((await readdir(root)).some(name => name.startsWith('.mediaweave-electron-')), false);
  await assert.rejects(ensureElectron({ packageRoot: root, download: async () => archive, extract: async (_archive, destination) => complete(destination, '0.9.0') }));
  assert.equal(await readFile(join(root, 'dist/partial'), 'utf8'), 'previous installation');
}));
test('Electron rejects cached archives whose checksums do not match', async () => fixture(async (root, archive) => {
  await assert.rejects(verifyElectronArchive(archive, '0'.repeat(64)), /SHA-256 mismatch/);
  await writeFile(archive, 'corrupt');
  await assert.rejects(ensureElectron({ packageRoot: root, download: async () => archive, extract: async () => { throw new Error('Must not extract a corrupt archive.'); } }), /SHA-256 mismatch/);
  assert.equal(await readFile(join(root, 'dist/partial'), 'utf8'), 'previous installation');
}));
