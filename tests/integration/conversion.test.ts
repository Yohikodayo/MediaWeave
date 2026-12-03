/**
 * @file 以真實隨附引擎生成素材，逐項驗證轉檔、音軌擷取及來源不變性。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadEngine } from '../../src/main/media/engine.ts';
import { capture } from '../../src/main/media/process.ts';
import { probe } from '../../src/main/media/probe.ts';
import { compatible } from '../../src/main/media/presets.ts';
import { readInput, targetFile } from '../../src/main/services/files.ts';
import { JobManager } from '../../src/main/jobs/manager.ts';

test('bundled FFmpeg converts generated video/audio through every available preset', async context => {
  // This suite intentionally fails when real reviewed engines are unavailable.
  const engine = await loadEngine(resolve('resources/bin/darwin-arm64'));
  const dir = await mkdtemp(join(tmpdir(), 'mediaweave-real-'));
  try {
    const videoPath = join(dir, '中文 空白 $(literal); video.mkv');
    const audioPath = join(dir, '中文 空白 audio.wav');
    await capture(engine.ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', '-c:v', 'ffv1', '-c:a', 'pcm_s16le', videoPath]);
    await capture(engine.ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000', '-t', '1', '-c:a', 'pcm_s16le', audioPath]);
    for (const source of [videoPath, audioPath]) {
      const original = await readFile(source);
      const input = await readInput(source); const media = await probe(engine.ffprobe, input.path);
      for (const preset of engine.presets.filter(p => compatible(media, p))) {
        await context.test(`${source === videoPath ? 'video' : 'audio'} → ${preset.id}`, async () => {
        const target = await targetFile(join(dir, `${media.id}-${preset.id}.${preset.extension}`), input, preset.extension);
        let diagnostic = '';
        const jobs = new JobManager({ ...engine, update: () => {}, log: async (_id, text) => { diagnostic = text; } });
        jobs.start({ input, target, media, preset, quality: 'balanced', overwrite: false }); await jobs.wait();
        assert.equal(jobs.current?.state, 'succeeded', `${preset.id}: ${JSON.stringify(jobs.current?.error)}\n${diagnostic}`);
        assert.equal(jobs.current?.progress, 100);
        const output = await probe(engine.ffprobe, target.path);
        assert.ok(output.size > 0); assert.ok(output.duration && Math.abs(output.duration - 1) < 0.5);
        assert.ok(output.streams.some(s => s.type === preset.kind));
        if (preset.kind === 'audio') assert.equal(output.streams.some(s => s.type === 'video'), false);
        });
      }
      assert.deepEqual(await readFile(source), original);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
