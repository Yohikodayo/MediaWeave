/**
 * @file 驗證轉檔參數、IPC、進度、檔案安全、設定與受控子程序工作流程。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, symlink, link, readdir, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildArgs, PRESETS, availablePresets, compatible } from '../src/main/media/presets.ts';
import { ProgressParser } from '../src/main/media/progress.ts';
import { parseProbe } from '../src/main/media/probe.ts';
import { capture, shutdownCaptures, hasActiveCaptures } from '../src/main/media/process.ts';
import { conversionRequest } from '../src/main/ipc/validation.ts';
import { readInput, targetFile, createTemporary, commitOutput, cleanupTemporary } from '../src/main/services/files.ts';
import { SettingsStore } from '../src/main/services/settings.ts';
import { DiagnosticLog } from '../src/main/services/logs.ts';
import { JobManager } from '../src/main/jobs/manager.ts';
import type { MediaInfo, ConversionJob } from '../src/shared/types.ts';

const media: MediaInfo = { id: 'input-id', name: 'a.mp4', container: 'mp4', size: 30, duration: 10,
  streams: [{ index: 0, type: 'video', codec: 'h264' }, { index: 1, type: 'audio', codec: 'aac' }] };
/**
 * 建立以 Node.js 執行受控引擎替身的命令，驗證子程序生命週期。
 * @param mode 替身引擎的成功、失敗、逾時或取消模式。
 * @returns 測試用執行檔及固定前置參數。
 */
const command = (mode: string) => ({ file: process.execPath, prefix: [resolve('tests/fixtures/engine.mjs'), mode] });
/**
 * 建立獨立測試目錄，無論測試成功或失敗都於 finally 清除。
 * @param action 接收暫存目錄路徑的非同步測試動作。
 * @returns 測試與目錄清理完成後結束。
 */
async function workspace(action: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'mediaweave-test-'));
  try { await action(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
test('presets restrict encoders, muxers and input streams; audio extraction maps audio only', () => {
  assert.deepEqual(availablePresets(new Set(['flac']), new Set(['flac'])).map(p => p.id), ['flac']);
  assert.equal(availablePresets(new Set(['h264_videotoolbox', 'aac']), new Set()).length, 0);
  assert.equal(compatible({ ...media, streams: [media.streams[1]] }, PRESETS[0]), false);
  const source = '/tmp/中文 空白 $(touch malicious);.mp4';
  const args = buildArgs(source, '/tmp/out.mp3', media, PRESETS[3], 'high');
  assert.equal(args[args.indexOf('-i') + 1], source);
  assert.ok(args.includes('-vn')); assert.ok(args.includes('0:1')); assert.ok(args.includes('320k'));
  const video = buildArgs(source, '/tmp/out.mp4', media, PRESETS[0], 'balanced');
  assert.ok(video.includes('h264_videotoolbox')); assert.ok(video.includes('0:a:0?')); assert.ok(video.includes('+faststart'));
  assert.equal(video[video.indexOf('-b:v') + 1], '5M');
  assert.ok(!video.includes('-crf')); assert.ok(!video.includes('-preset'));
  const fallback = availablePresets(new Set(['mpeg4', 'aac', 'h264_videotoolbox']), new Set(['mp4']), false)[0];
  assert.equal(fallback.videoEncoder, 'mpeg4');
  assert.match(fallback.label, /MPEG-4.*軟體/);
  const softwareArgs = buildArgs(source, '/tmp/out.mp4', media, fallback, 'balanced');
  assert.ok(softwareArgs.includes('mpeg4')); assert.ok(!softwareArgs.includes('-allow_sw'));
  assert.throws(() => buildArgs(source, 'out', { ...media, streams: [] }, PRESETS[0], 'high'));
});
test('IPC rejects malformed requests and command injection fields', () => {
  const valid = { inputId: 'input-id', outputTargetId: 'output-id', presetId: 'mp4', quality: 'balanced' };
  assert.deepEqual(conversionRequest(valid), valid);
  for (const invalid of [null, [], { ...valid, quality: '-y' }, { ...valid, inputId: '../file' }, { ...valid, args: ['-y'] }, { ...valid, quality: ['balanced'] }]) assert.throws(() => conversionRequest(invalid));
});
test('probe rejects corrupt/incomplete media, skips cover art and accepts unknown duration', () => {
  for (const invalid of ['no', '{}', '{"format":{},"streams":[]}']) assert.throws(() => parseProbe(invalid, 'a', 10));
  const parsed = parseProbe(JSON.stringify({ format: { duration: 'N/A' }, streams: [
    { index: 0, codec_type: 'video', disposition: { attached_pic: 1 } }, { index: 1, codec_type: 'audio', codec_name: 'flac' }
  ] }), 'a', 10);
  assert.equal(parsed.duration, undefined); assert.equal(parsed.streams.length, 1);
});
test('progress supports split lines, monotonic updates, unknown duration and a 99% ceiling', () => {
  const parser = new ProgressParser(); assert.equal(parser.feed('out_time_us=500', 10), undefined);
  assert.equal(parser.feed('0000\n', 10), 50); assert.equal(parser.feed('out_time_us=2000000\n', 10), 50);
  assert.equal(parser.feed('out_time_us=10000000\n', 10), 99);
  assert.equal(new ProgressParser().feed('out_time_us=10000000\n'), undefined);
});
test('output rejects source aliases, symlinks and wrong extensions; commit cannot clobber new files', async () => workspace(async dir => {
  const path = join(dir, '中文 空白 $; source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
  await assert.rejects(targetFile(path, input, 'mp4'));
  await symlink(path, join(dir, 'symbol.mp4')); await assert.rejects(targetFile(join(dir, 'symbol.mp4'), input, 'mp4'));
  await link(path, join(dir, 'hard.mp4')); await assert.rejects(targetFile(join(dir, 'hard.mp4'), input, 'mp4'));
  await assert.rejects(targetFile(join(dir, 'bad.wav'), input, 'mp4'));
  const target = await targetFile(join(dir, 'new.mp4'), input, 'mp4'); const temp = await createTemporary(target);
  await writeFile(temp.path, 'converted'); await writeFile(target.path, 'racing file');
  await assert.rejects(commitOutput(temp, target, input, false));
  assert.equal(await readFile(target.path, 'utf8'), 'racing file'); assert.equal(await readFile(path, 'utf8'), 'source');
  await cleanupTemporary(temp);
}));
test('confirmed overwrite replaces only the reviewed destination; changed destination is rejected', async () => workspace(async dir => {
  const path = join(dir, 'source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
  const output = join(dir, 'out.mp4'); await writeFile(output, 'old');
  const target = await targetFile(output, input, 'mp4'); const temp = await createTemporary(target); await writeFile(temp.path, 'converted');
  await commitOutput(temp, target, input, true); assert.equal(await readFile(output, 'utf8'), 'converted');
  await cleanupTemporary(temp);
  const next = await targetFile(output, input, 'mp4'); const nextTemp = await createTemporary(next); await writeFile(nextTemp.path, 'new');
  await writeFile(output, 'different-length'); await assert.rejects(commitOutput(nextTemp, next, input, true)); await cleanupTemporary(nextTemp);
}));
test('committed output survives a separate temporary-directory cleanup failure', async () => workspace(async dir => {
  const path = join(dir, 'source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
  const target = await targetFile(join(dir, 'out.mp4'), input, 'mp4'); const temp = await createTemporary(target);
  await writeFile(temp.path, 'converted');
  await writeFile(join(temp.directory, 'unexpected-file'), 'keep');
  await commitOutput(temp, target, input, false);
  await assert.rejects(cleanupTemporary(temp));
  assert.equal(await readFile(target.path, 'utf8'), 'converted');
  assert.equal(await readFile(path, 'utf8'), 'source');
}));
test('concurrent settings writes preserve call order and snapshot their inputs', async () => workspace(async dir => {
  const store = new SettingsStore(join(dir, 'settings.json'));
  const first = { schemaVersion: 1 as const, presetId: 'mp4', quality: 'balanced' as const };
  const writes = [store.write(first), store.write({ schemaVersion: 1, presetId: 'flac', quality: 'high' })];
  first.presetId = 'mutated';
  await Promise.all(writes);
  assert.equal((await store.read()).presetId, 'flac');
  assert.deepEqual(await readdir(dir), ['settings.json']);
}));
test('settings recover from corruption and diagnostics stay bounded and redact source paths', async () => workspace(async dir => {
  const store = new SettingsStore(join(dir, 'settings.json')); assert.equal((await store.read()).schemaVersion, 1);
  await writeFile(join(dir, 'settings.json'), '{'); assert.equal((await store.read()).quality, 'balanced');
  await store.write({ schemaVersion: 1, presetId: 'flac', quality: 'high' }); assert.equal((await store.read()).presetId, 'flac');
  const logs = new DiagnosticLog(join(dir, 'logs'));
  for (let i = 0; i < 8; i++) await logs.save(`${i}-abc`, 'x'.repeat(70000) + '/private/source.mp4', ['/private/source.mp4']);
  const names = await readdir(join(dir, 'logs')); assert.equal(names.length, 5);
  for (const name of names) { const text = await readFile(join(dir, 'logs', name), 'utf8'); assert.ok(text.length <= 65536); assert.ok(!text.includes('/private/source.mp4')); }
}));
test('probe subprocess times out, bounds output and reports missing engine', async () => {
  await assert.rejects(capture(command('timeout'), [], 50));
  await assert.rejects(capture(command('large'), [], 5000, 100));
  await assert.rejects(capture({ file: '/nonexistent/mediaweave-engine' }, []));
});
test('shutdown drains outstanding probe processes', async () => {
  const pending = capture(command('timeout'), [], 5000);
  const rejected = assert.rejects(pending);
  assert.equal(hasActiveCaptures(), true);
  await shutdownCaptures(); await rejected;
  assert.equal(hasActiveCaptures(), false);
});
test('unwritable output directory is rejected', async context => {
  if (process.getuid?.() === 0 || process.platform === 'win32') { context.skip('Requires POSIX permissions and a non-root user.'); return; }
  await workspace(async dir => {
    const path = join(dir, 'source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
    await chmod(dir, 0o500);
    try { await assert.rejects(targetFile(join(dir, 'out.mp4'), input, 'mp4'), { code: 'EACCES' }); }
    finally { await chmod(dir, 0o700); }
  });
});
test('shutdown cancels an active conversion and waits for cleanup', async () => workspace(async dir => {
  const path = join(dir, 'source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
  const target = await targetFile(join(dir, 'out.mp4'), input, 'mp4');
  let ready: () => void = () => {};
  const running = new Promise<void>(resolve => { ready = resolve; });
  const manager = new JobManager({ ffmpeg: command('cancel'), ffprobe: command('probe'), log: async () => {}, update: job => { if (job.progress !== undefined) ready(); } });
  manager.start({ input, target, media, preset: PRESETS[0], quality: 'balanced', overwrite: false });
  await running; await manager.shutdown();
  assert.equal(manager.current?.state, 'cancelled'); assert.equal(manager.active, false);
  assert.deepEqual(await readdir(dir), ['source.mp4']);
}));
test('invalid output media fails verification and is cleaned up', async () => workspace(async dir => {
  const path = join(dir, 'source.mp4'); await writeFile(path, 'source'); const input = await readInput(path);
  const target = await targetFile(join(dir, 'out.mp4'), input, 'mp4');
  const manager = new JobManager({ ffmpeg: command('success'), ffprobe: command('invalid-probe'), log: async () => {}, update: () => {} });
  manager.start({ input, target, media, preset: PRESETS[0], quality: 'balanced', overwrite: false }); await manager.wait();
  assert.equal(manager.current?.state, 'failed'); assert.deepEqual(await readdir(dir), ['source.mp4']);
}));
for (const mode of ['success', 'fail', 'cancel', 'stubborn', 'queued-cancel', 'commit-conflict']) {
  test(`job lifecycle: ${mode}`, async () => workspace(async dir => {
    const path = join(dir, '中文 空白 $; source.mp4'); await writeFile(path, 'source');
    const input = await readInput(path); const target = await targetFile(join(dir, 'out.mp4'), input, 'mp4');
    const updates: ConversionJob[] = [];
    const manager = new JobManager({ ffmpeg: command(mode), ffprobe: command('probe'), log: async () => {}, update: value => {
      updates.push(value);
      if ((mode === 'cancel' || mode === 'stubborn') && value.progress !== undefined && value.state === 'running') manager.cancel(value.id);
    } });
    if (mode === 'commit-conflict') await writeFile(target.path, 'new occupant');
    const job = manager.start({ input, target, media, preset: PRESETS[0], quality: 'balanced', overwrite: false });
    assert.throws(() => manager.start({ input, target, media, preset: PRESETS[0], quality: 'balanced', overwrite: false }));
    if (mode === 'queued-cancel') manager.cancel(job.id);
    await manager.wait(); assert.equal(manager.active, false);
    assert.equal(updates.filter(j => ['failed', 'cancelled', 'succeeded'].includes(j.state)).length, 1);
    const final = manager.current!;
    if (mode === 'success') { assert.equal(final.state, 'succeeded'); assert.equal(final.progress, 100); assert.equal(await readFile(target.path, 'utf8'), 'fixture-output'); }
    else if (mode === 'fail') assert.equal(final.state, 'failed');
    else if (mode === 'commit-conflict') { assert.equal(final.error?.code, 'OUTPUT_COMMIT_FAILED'); assert.ok(final.error?.recoveryPath); assert.equal(await readFile(final.error!.recoveryPath!, 'utf8'), 'fixture-output'); }
    else assert.equal(final.state, 'cancelled');
    assert.equal(await readFile(path, 'utf8'), 'source');
    if (mode !== 'commit-conflict') assert.equal((await readdir(dir)).filter(name => name.startsWith('.mediaweave-')).length, 0);
    await manager.shutdown();
  }));
}
