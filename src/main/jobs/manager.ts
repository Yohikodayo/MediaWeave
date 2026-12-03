import { randomUUID } from 'node:crypto';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { ConversionJob, MediaInfo, Preset, Quality } from '../../shared/types.ts';
import { MediaError, toAppError } from '../services/errors.ts';
import { spawnCommand, terminate } from '../media/process.ts';
import type { Command } from '../media/process.ts';
import { probe } from '../media/probe.ts';
import { buildArgs } from '../media/presets.ts';
import { ProgressParser } from '../media/progress.ts';
import { commitOutput, createTemporary, cleanupTemporary, validateInput } from '../services/files.ts';
import type { InputFile, TargetFile, TemporaryOutput } from '../services/files.ts';

interface JobInput { input: InputFile; target: TargetFile; media: MediaInfo; preset: Preset; quality: Quality; overwrite: boolean }
interface Dependencies {
  ffmpeg: Command; ffprobe: Command; update: (job: ConversionJob) => void;
  log: (id: string, text: string, paths: string[]) => Promise<void>;
}
export class JobManager {
  private deps: Dependencies;
  private child?: ChildProcessWithoutNullStreams;
  private job?: ConversionJob;
  private done: Promise<void> = Promise.resolve();
  private busy = false;
  private committing = false;
  constructor(deps: Dependencies) { this.deps = deps; }
  get current(): ConversionJob | undefined { return this.job ? structuredClone(this.job) : undefined; }
  get active(): boolean { return this.busy; }
  private publish(): void { if (this.job) this.deps.update(structuredClone(this.job)); }
  start(options: JobInput): ConversionJob {
    if (this.busy) throw new MediaError('BUSY', '請等待目前轉檔完成或取消。');
    this.busy = true; this.committing = false;
    this.job = { id: randomUUID(), state: 'queued', outputName: options.target.path.split('/').pop()! };
    this.publish();
    const initial = this.current!;
    // Defer work to let the caller receive queued before later updates.
    this.done = Promise.resolve().then(() => this.run(options));
    return initial;
  }
  cancel(id: string): void {
    if (!this.job || this.job.id !== id) throw new MediaError('INVALID_INPUT', '找不到此轉檔工作。');
    if (!this.busy || this.committing || this.job.state === 'cancelling') return;
    this.job.state = 'cancelling'; this.publish();
    // run() owns process termination and waits for close before cleanup.
    this.child?.emit('mediaweave-cancel');
  }
  async shutdown(): Promise<void> {
    if (this.job && this.busy) this.cancel(this.job.id);
    await this.done;
  }
  async wait(): Promise<void> { await this.done; }
  private cancelled(): boolean { return this.job?.state === 'cancelling'; }
  private async run(options: JobInput): Promise<void> {
    let temp: TemporaryOutput | undefined; let stderr = ''; let preserve = false;
    try {
      await validateInput(options.input);
      if (this.cancelled()) return;
      temp = await createTemporary(options.target);
      if (this.cancelled()) return;
      this.job!.state = 'running'; this.publish();
      const args = buildArgs(options.input.path, temp.path, options.media, options.preset, options.quality);
      const code = await new Promise<number | null>((resolve, reject) => {
        const child = spawnCommand(this.deps.ffmpeg, args); this.child = child;
        const parser = new ProgressParser(); let stop: (() => void) | undefined; let spawnError: Error | undefined;
        child.stdin.end();
        child.once('mediaweave-cancel', () => { stop = terminate(child); });
        child.stdout.on('data', (chunk: Buffer) => {
          const progress = parser.feed(chunk.toString(), options.media.duration);
          if (progress !== undefined && !this.cancelled()) { this.job!.progress = progress; this.publish(); }
        });
        child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-64 * 1024); });
        child.once('error', error => { spawnError = error; });
        child.once('close', exitCode => { stop?.(); this.child = undefined; if (spawnError) reject(new MediaError('ENGINE_UNAVAILABLE', '無法啟動 FFmpeg。')); else resolve(exitCode); });
      });
      if (this.cancelled()) return;
      if (code !== 0) throw new MediaError('CONVERSION_FAILED', '轉檔失敗。請確認來源格式、磁碟空間與引擎支援。');
      const output = await probe(this.deps.ffprobe, temp.path);
      if (!output.size || !output.streams.some(s => s.type === options.preset.kind)) throw new MediaError('CONVERSION_FAILED', '輸出檔案未通過媒體檢查。');
      if (this.cancelled()) return;
      this.committing = true;
      try { await commitOutput(temp, options.target, options.input, options.overwrite); }
      catch (error) {
        preserve = true;
        const detail = toAppError(error);
        throw new MediaError('OUTPUT_COMMIT_FAILED', `輸出無法提交：${detail.message} 已保留可恢復的暫存檔。`, temp.path);
      }
      this.job!.state = 'succeeded'; this.job!.progress = 100; this.job!.outputPath = options.target.path;
    } catch (error) {
      if (!this.cancelled()) { this.job!.state = 'failed'; this.job!.error = toAppError(error); }
    } finally {
      if (temp && !preserve) {
        try { await cleanupTemporary(temp); }
        catch { stderr += '\nTemporary output cleanup failed.'; this.job!.error = { code: 'PERMISSION_DENIED', message: '暫存檔清理失敗，請手動移除。', recoveryPath: temp.path }; }
      }
      if (this.cancelled()) this.job!.state = 'cancelled';
      await this.deps.log(this.job!.id, stderr || this.job!.state, [options.input.path, options.target.path, temp?.path ?? '']).catch(() => undefined);
      this.busy = false; this.committing = false; this.publish();
    }
  }
}
