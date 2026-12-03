/**
 * @file 提供 npm 引擎準備入口，執行可重現的原始碼建置並回報失敗原因。
 */
// npm lifecycle entry point: use the reproducible source build, not nonfree binaries.
import { prepareEngines } from './build-engines.mjs';
try {
  await prepareEngines();
} catch (error) {
  console.error(`Engine preparation failed: ${error.message}`);
  console.error('Fix the reported download or compiler error, then run npm run engines:prepare. Full Xcode is not required.');
  process.exitCode = 1;
}
