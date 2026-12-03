/**
 * @file 在封裝前檢查引擎架構、最低系統、相依性、版本、雜湊與授權資料。
 */
import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, join } from 'node:path';
import { checkBinary, sha256, run } from './engine-utils.mjs';
try {
  const root = resolve('resources/bin/darwin-arm64');
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  if (manifest.schemaVersion !== 1 || manifest.arch !== 'arm64' || manifest.platform !== 'darwin') throw new Error('Invalid engine manifest');
  const license = await readFile(resolve('resources/licenses/FFmpeg-LICENSE.txt'), 'utf8');
  if (license.length < 100 || !manifest.sourceCodeUrl || !manifest.license) throw new Error('Missing license / source-code provenance');
  for (const name of ['ffmpeg', 'ffprobe']) {
    const path = join(root, name); await access(path, constants.X_OK); checkBinary(path);
    if (await sha256(path) !== manifest.files[name].sha256) throw new Error(`${name}: checksum mismatch`);
    if (run(path, ['-version']).split('\n')[0] !== manifest.files[name].version) throw new Error(`${name}: version mismatch`);
  }
  console.log('Engine hashes, architecture, minimum OS, dynamic dependencies and provenance verified.');
} catch (error) { console.error(`Engine check failed: ${error.message}\nPrepare engines using npm run engines:prepare. See README.md.`); process.exitCode = 1; }
