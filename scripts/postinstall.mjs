/**
 * @file npm 安裝後先確認 Electron 可執行檔，再準備專案隨附影音引擎。
 */
import { prepareEngines } from './build-engines.mjs';
import { ensureElectron } from './install-electron.mjs';

try {
  await ensureElectron();
  await prepareEngines();
} catch (error) {
  console.error(`MediaWeave setup failed: ${error.message}`);
  process.exitCode = 1;
}
