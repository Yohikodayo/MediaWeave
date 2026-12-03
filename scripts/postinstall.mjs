import { prepareEngines } from './build-engines.mjs';
import { ensureElectron } from './install-electron.mjs';

try {
  await ensureElectron();
  await prepareEngines();
} catch (error) {
  console.error(`MediaWeave setup failed: ${error.message}`);
  process.exitCode = 1;
}
