/**
 * @file 從固定版本原始碼編譯本機影音引擎，並封存可重現建置需要的資料。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, copyFile, writeFile, rename, rm, access, open } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBinary, sha256, run } from './engine-utils.mjs';
import { SOURCES, ffmpegFlags, lameFlags, pkgconfFlags, assertRedistributable } from './engine-plan.mjs';

/**
 * 不使用 shell 啟動建置步驟，將輸出交給目前終端機並等待程序關閉。
 * @param {string} file 執行檔路徑。
 * @param {string[]} args 保留字面值的參數陣列。
 * @param {object} [options={}] 子程序的工作目錄與環境等設定。
 * @returns {Promise<void>} 程序以零結束碼關閉後完成。
 * @throws {Error} 程序無法啟動、非零結束或被訊號終止。
 */
export async function execute(file, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(file, args, { ...options, shell: false, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${file} failed (${signal ?? code}). See compiler output above.`));
    });
  });
}
/**
 * 核對原始碼壓縮檔的 SHA-256，拒絕使用與固定版本不符的資料。
 * @param {string} path 壓縮檔路徑。
 * @param {string} expected 預先固定的 SHA-256 字串。
 * @returns {Promise<void>} 雜湊相符後完成。
 * @throws {Error} 檔案無法讀取或雜湊不符。
 */
export async function verifyArchive(path, expected) {
  if (await sha256(path) !== expected) throw new Error(`Source archive checksum mismatch: ${path}. Remove this archive and retry.`);
}
/**
 * 優先使用已下載的原始碼；新下載先寫入 .part，校驗成功後才改名。
 * @param {object} source 固定來源計畫中的下載與雜湊資料。
 * @param {string} cache 原始碼下載快取目錄。
 * @returns {Promise<string>} 通過 SHA-256 檢查的壓縮檔路徑。
 */
async function obtainSource(source, cache) {
  const archive = join(cache, source.filename);
  try { await access(archive); }
  catch {
    console.log(`Downloading ${source.filename}…`);
    const partial = `${archive}.part`;
    try {
      await execute('/usr/bin/curl', ['--fail', '--location', '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '15', '--max-time', '300', '--output', partial, source.url]);
      await verifyArchive(partial, source.sha256); await rename(partial, archive);
    } finally { await rm(partial, { force: true }); }
  }
  await verifyArchive(archive, source.sha256);
  return archive;
}
/**
 * 重用有效引擎，或依序編譯 pkgconf、LAME 與 FFmpeg／FFprobe。
 * 建置使用專案快取與鎖檔；驗證後才發布執行檔、原始碼、授權及資訊清單。
 * @returns {Promise<void>} 已有可用快取或本次引擎準備完成後結束。
 * @throws {Error} 平台、路徑、建置鎖、下載、編譯或引擎驗證失敗。
 */
export async function prepareEngines() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Requires an Apple Silicon Mac (darwin-arm64).');
  const project = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const root = join(project, 'resources/bin/darwin-arm64');
  const licenses = join(project, 'resources/licenses');
  const sourceResources = join(licenses, 'sources');
  const cache = join(project, '.cache/engine-build');
  // Configure generates shell fragments internally. Restrict the build prefix
  // rather than interpolating arbitrary project paths into those fragments.
  if (!/^[a-zA-Z0-9_./-]+$/.test(cache)) throw new Error('Build the project in a path containing only letters, numbers, underscores, hyphens and slashes.');
  const scriptHash = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).update(await readFile(fileURLToPath(new URL('./engine-plan.mjs', import.meta.url)))).digest('hex');
  try {
    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
    if (manifest.buildKey === scriptHash) {
      for (const name of ['ffmpeg', 'ffprobe']) {
        if (await sha256(join(root, name)) !== manifest.files[name].sha256) throw new Error('rebuild');
        assertRedistributable(manifest.files[name].buildConfiguration);
        checkBinary(join(root, name));
      }
      for (const source of Object.values(SOURCES)) await verifyArchive(join(sourceResources, source.filename), source.sha256);
      await access(join(licenses, 'FFmpeg-LICENSE.txt'));
      console.log('Cached source-built FFmpeg / FFprobe are ready.'); return;
    }
  } catch { /* Missing, obsolete or tampered assets must be rebuilt. */ }
  run('/usr/bin/xcrun', ['--find', 'clang']);
  await mkdir(cache, { recursive: true });
  const lockPath = join(cache, 'build.lock');
  let lock;
  try { lock = await open(lockPath, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another engine build is active. If a previous build was interrupted, remove ${lockPath} after confirming it is no longer running.`);
    throw error;
  }
  await lock.writeFile(String(process.pid));
  try {
    const archives = {};
    for (const [name, source] of Object.entries(SOURCES)) archives[name] = await obtainSource(source, cache);
    const work = join(cache, 'work'); const prefix = join(work, 'install');
    await rm(work, { recursive: true, force: true }); await mkdir(work, { recursive: true });
    for (const archive of Object.values(archives)) await execute('/usr/bin/tar', ['-xf', archive, '-C', work]);
    const env = { ...process.env, CC: '/usr/bin/clang', CXX: '/usr/bin/clang++',
      MACOSX_DEPLOYMENT_TARGET: '12.0', CFLAGS: '-O2 -mmacosx-version-min=12.0',
      CXXFLAGS: '-O2 -mmacosx-version-min=12.0', LDFLAGS: '-mmacosx-version-min=12.0',
      PKG_CONFIG_PATH: '', PKG_CONFIG_LIBDIR: join(prefix, 'lib/pkgconfig'), CPATH: '', LIBRARY_PATH: '' };
    const jobs = String(Math.min(8, availableParallelism()));
    const pkgconf = join(work, SOURCES.pkgconf.directory);
    console.log('Building local pkgconf (pkg-config compatible build tool)…');
    await execute('/bin/sh', ['configure', ...pkgconfFlags(prefix)], { cwd: pkgconf, env });
    await execute('/usr/bin/make', ['-j', jobs], { cwd: pkgconf, env });
    await execute('/usr/bin/make', ['install'], { cwd: pkgconf, env });
    env.PKG_CONFIG = join(prefix, 'bin/pkgconf');
    env.PATH = `${join(prefix, 'bin')}:${env.PATH ?? '/usr/bin:/bin'}`;
    // LAME 4.0 requires pkg-config even with its frontend and decoder disabled.
    // Use the real local implementation and isolate its search to this prefix.
    if (run(env.PKG_CONFIG, ['--version']).trim() !== SOURCES.pkgconf.version) throw new Error('Local pkgconf installation did not produce the expected version.');
    await execute(env.PKG_CONFIG, ['--atleast-pkgconfig-version', '0.9.0'], { env });
    const lame = join(work, SOURCES.lame.directory);
    console.log('Building static LAME (MP3 encoder)…');
    await execute('/bin/sh', ['configure', ...lameFlags(prefix)], { cwd: lame, env });
    await execute('/usr/bin/make', ['-j', jobs], { cwd: lame, env });
    await execute('/usr/bin/make', ['install'], { cwd: lame, env });
    const ffmpeg = join(work, SOURCES.ffmpeg.directory);
    const flags = ffmpegFlags(prefix);
    console.log('Building LGPL FFmpeg / FFprobe without nonfree components…');
    await execute('/bin/sh', ['configure', ...flags], { cwd: ffmpeg, env });
    await execute('/usr/bin/make', ['-j', jobs, 'ffmpeg', 'ffprobe'], { cwd: ffmpeg, env });
    const files = {};
    for (const name of ['ffmpeg', 'ffprobe']) {
      const path = join(ffmpeg, name); const checks = checkBinary(path);
      const buildConfiguration = run(path, ['-hide_banner', '-buildconf']);
      assertRedistributable(buildConfiguration);
      if (!buildConfiguration.includes('--disable-gpl') || !buildConfiguration.includes('--disable-autodetect')) throw new Error('Engine does not match the LGPL build plan.');
      files[name] = { sha256: await sha256(path), version: run(path, ['-version']).split('\n')[0],
        license: 'LGPL-2.1-or-later', buildConfiguration, sourceUrl: SOURCES.ffmpeg.url,
        sourceCodeUrl: SOURCES.ffmpeg.url, ...checks };
    }
    await mkdir(root, { recursive: true }); await mkdir(sourceResources, { recursive: true });
    for (const [name, archive] of Object.entries(archives)) await copyFile(archive, join(sourceResources, SOURCES[name].filename));
    await copyFile(join(ffmpeg, 'COPYING.LGPLv2.1'), join(licenses, 'FFmpeg-LICENSE.txt'));
    await copyFile(join(lame, 'COPYING'), join(licenses, 'LAME-LICENSE.txt'));
    await copyFile(join(pkgconf, 'COPYING'), join(licenses, 'PKGCONF-LICENSE.txt'));
    for (const name of ['build-engines.mjs', 'engine-plan.mjs', 'engine-utils.mjs']) await copyFile(fileURLToPath(new URL(name, import.meta.url)), join(sourceResources, name));
    const manifest = { schemaVersion: 1, platform: 'darwin', arch: 'arm64', buildKey: scriptHash,
      sourceUrl: SOURCES.ffmpeg.url, sourceCodeUrl: SOURCES.ffmpeg.url, sources: SOURCES,
      license: 'LGPL-2.1-or-later', distributionNotes: 'Source archives, licenses and build scripts included in Resources/licenses. Static external dependency: LAME (LGPL-2.0-or-later). H.264 is provided by Apple VideoToolbox. No GPL or nonfree components enabled.',
      configure: { pkgconf: pkgconfFlags(prefix), ffmpeg: flags, lame: lameFlags(prefix) }, compiler: run('/usr/bin/clang', ['--version']), files };
    await writeFile(join(licenses, 'engine-provenance.json'), JSON.stringify(manifest, null, 2));
    for (const name of ['ffmpeg', 'ffprobe']) {
      await copyFile(join(ffmpeg, name), join(root, `${name}.part`));
      await rename(join(root, `${name}.part`), join(root, name));
    }
    await writeFile(join(root, 'manifest.json.part'), JSON.stringify(manifest, null, 2));
    await rename(join(root, 'manifest.json.part'), join(root, 'manifest.json'));
    console.log('Source-built FFmpeg / FFprobe are ready.');
  } finally { await lock.close(); await rm(lockPath, { force: true }); }
}
