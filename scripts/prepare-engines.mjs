/**
 * @file 驗證自訂引擎與來源中繼資料後複製資源，產生版本、雜湊及授權紀錄。
 */
import { mkdir, copyFile, chmod, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { run, sha256, checkBinary } from './engine-utils.mjs';

const { values } = parseArgs({ options: { ffmpeg: { type: 'string' }, ffprobe: { type: 'string' }, metadata: { type: 'string' } } });
try {
  if (!values.ffmpeg || !values.ffprobe || !values.metadata) throw new Error('Usage: npm run engines:prepare -- --ffmpeg /path/ffmpeg --ffprobe /path/ffprobe --metadata /path/metadata.json');
  const metadata = JSON.parse(await readFile(resolve(values.metadata), 'utf8'));
  for (const key of ['sourceUrl', 'sourceCodeUrl', 'license', 'licenseTextFile', 'distributionNotes']) if (typeof metadata[key] !== 'string' || !metadata[key].trim()) throw new Error(`Missing metadata.${key}`);
  for (const key of ['sourceUrl', 'sourceCodeUrl']) if (!/^https:\/\//.test(metadata[key])) throw new Error(`${key} must be an HTTPS URL`);
  const licenseText = await readFile(resolve(metadata.licenseTextFile), 'utf8');
  if (licenseText.length < 100) throw new Error('Provide the complete applicable third-party license text.');
  const root = resolve('resources/bin/darwin-arm64');
  const files = {};
  // Validate both inputs before copying either.
  for (const name of ['ffmpeg', 'ffprobe']) {
    const source = resolve(values[name]); const hash = await sha256(source);
    if (hash !== metadata[`${name}Sha256`]) throw new Error(`${name}: checksum does not match reviewed metadata`);
    const checks = checkBinary(source);
    files[name] = { sha256: hash, version: run(source, ['-version']).split('\n')[0], buildConfiguration: run(source, ['-buildconf']), ...checks };
  }
  await mkdir(root, { recursive: true }); await mkdir(resolve('resources/licenses'), { recursive: true });
  for (const name of ['ffmpeg', 'ffprobe']) { await copyFile(resolve(values[name]), join(root, name)); await chmod(join(root, name), 0o755); }
  const manifest = { schemaVersion: 1, platform: 'darwin', arch: 'arm64', sourceUrl: metadata.sourceUrl, sourceCodeUrl: metadata.sourceCodeUrl, license: metadata.license, distributionNotes: metadata.distributionNotes, files };
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await writeFile(resolve('resources/licenses/FFmpeg-LICENSE.txt'), licenseText);
  await writeFile(resolve('resources/licenses/engine-provenance.json'), JSON.stringify(manifest, null, 2));
  console.log('Prepared verified arm64 engines. Review all distribution obligations before public release.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
