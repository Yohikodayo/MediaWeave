/**
 * @file 驗證來源校驗、建置計畫與子程序失敗傳遞，不取代真實編譯測試。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SOURCES, assertRedistributable, ffmpegFlags, lameFlags, pkgconfFlags } from '../scripts/engine-plan.mjs';
import { verifyArchive, execute } from '../scripts/build-engines.mjs';

test('the source build excludes nonfree/GPL and includes the required media engines', () => {
  const flags = ffmpegFlags('/tmp/mediaweave-build');
  assert.ok(flags.includes('--disable-nonfree'));
  assert.ok(flags.includes('--disable-gpl'));
  assert.ok(flags.includes('--disable-autodetect'));
  assert.ok(flags.includes('--enable-videotoolbox'));
  assert.ok(flags.includes('--enable-libmp3lame'));
  assert.ok(flags.includes('--pkg-config=/tmp/mediaweave-build/bin/pkgconf'));
  assert.ok(flags.includes('--pkg-config-flags=--static'));
  assert.ok(pkgconfFlags('/tmp/mediaweave-build').includes('--disable-shared'));
  assert.ok(lameFlags('/tmp/mediaweave-build').includes('--disable-decoder'));
  assertRedistributable(flags.join(' '));
  assert.throws(() => assertRedistributable('configuration:\n  --enable-gpl --enable-nonfree --enable-neon'));
  for (const source of Object.values(SOURCES)) {
    assert.match(source.url, /^https:\/\//);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
  }
});
test('download verification rejects changed source archives', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mediaweave-source-'));
  try {
    const path = join(directory, 'source.tar.xz');
    await writeFile(path, 'original source');
    const expected = createHash('sha256').update('original source').digest('hex');
    await verifyArchive(path, expected);
    await writeFile(path, 'different source');
    await assert.rejects(verifyArchive(path, expected), /checksum mismatch/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test('build steps propagate subprocess failures and use literal argument arrays', async () => {
  await execute(process.execPath, ['-e', 'if (process.argv[1] !== "$(literal); spaces") process.exit(1)', '$(literal); spaces']);
  await assert.rejects(execute(process.execPath, ['-e', 'process.exit(7)']), /failed \(7\)/);
  await assert.rejects(execute('/nonexistent/mediaweave-compiler', []));
});
