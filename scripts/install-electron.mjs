import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { access, readFile, writeFile, rename, rm, mkdtemp, lstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execute } from './build-engines.mjs';

const require = createRequire(import.meta.url);
const relativeExecutable = 'Electron.app/Contents/MacOS/Electron';

export async function verifyElectronDistribution(dist, version) {
  if ((await readFile(join(dist, 'version'), 'utf8')).trim().replace(/^v/, '') !== version) throw new Error('Electron distribution version does not match the npm package.');
  const executable = join(dist, relativeExecutable);
  if (!(await lstat(executable)).isFile()) throw new Error('Electron executable is missing or invalid.');
  await access(executable, constants.X_OK);
  return executable;
}
export async function verifyElectronArchive(path, expected) {
  const actual = createHash('sha256').update(await readFile(path)).digest('hex');
  if (typeof expected !== 'string' || actual !== expected) throw new Error('Electron archive SHA-256 mismatch. The incomplete or modified archive will not be installed.');
}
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
