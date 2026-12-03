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

/**
 * 單次工作所需的已驗證來源、目標、媒體資訊、預設及覆寫授權。
 */
interface JobInput { input: InputFile; target: TargetFile; media: MediaInfo; preset: Preset; quality: Quality; overwrite: boolean }
/**
 * 工作管理器依賴的引擎命令、狀態通知與診斷儲存介面。
 */
interface Dependencies {
  ffmpeg: Command; ffprobe: Command; update: (job: ConversionJob) => void;
  log: (id: string, text: string, paths: string[]) => Promise<void>;
}
/**
 * 限制同時一個轉檔工作，集中管理程序、取消、驗證、提交與清理。
 */
export class JobManager {
  private deps: Dependencies;
  private child?: ChildProcessWithoutNullStreams;
  private job?: ConversionJob;
  private done: Promise<void> = Promise.resolve();
  private busy = false;
  private committing = false;
  /**
   * 注入引擎與通知依賴，不在建立實例時啟動轉檔。
   * @param deps 引擎命令與由主程序提供的回呼函式。
   */
  constructor(deps: Dependencies) { this.deps = deps; }
  /**
   * 取得目前或最近一次工作的深層副本，避免外部直接修改狀態。
   * @returns 工作快照；尚未建立工作時為 undefined。
   */
  get current(): ConversionJob | undefined { return this.job ? structuredClone(this.job) : undefined; }
  /**
   * 判斷是否仍有工作正在執行或完成清理。
   * @returns 工作鎖尚未釋放時為 true。
   */
  get active(): boolean { return this.busy; }
  /**
   * 將目前工作的深層副本交給通知回呼，不暴露內部狀態物件。
   */
  private publish(): void { if (this.job) this.deps.update(structuredClone(this.job)); }
  /**
   * 取得單工鎖並建立 queued 工作，再延後至微任務啟動實際處理。
   * @param options 已驗證的工作參數與覆寫授權。
   * @returns 建立當下的工作快照。
   * @throws {MediaError} 尚有工作未結束時回報 BUSY。
   */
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
  /**
   * 標記取消並通知執行中的子程序；已終止或開始提交的工作不再取消。
   * @param id 要取消的工作識別碼。
   * @throws {MediaError} 工作不存在或識別碼不符。
   */
  cancel(id: string): void {
    if (!this.job || this.job.id !== id) throw new MediaError('INVALID_INPUT', '找不到此轉檔工作。');
    if (!this.busy || this.committing || this.job.state === 'cancelling') return;
    this.job.state = 'cancelling'; this.publish();
    // run() owns process termination and waits for close before cleanup.
    this.child?.emit('mediaweave-cancel');
  }
  /**
   * 要求取消目前工作，等待子程序關閉與暫存清理後才結束。
   * @returns 目前工作的生命週期完成後結束。
   */
  async shutdown(): Promise<void> {
    if (this.job && this.busy) this.cancel(this.job.id);
    await this.done;
  }
  /**
   * 等待目前工作完成，工作成功與否須讀取 current 的狀態判斷。
   * @returns 工作處理與收尾結束後完成的 Promise。
   */
  async wait(): Promise<void> { await this.done; }
  /**
   * 判斷目前工作是否已提出取消要求且仍待收尾。
   * @returns 狀態為 cancelling 時為 true。
   */
  private cancelled(): boolean { return this.job?.state === 'cancelling'; }
  /**
   * 執行來源驗證、轉檔、輸出探測與提交，統一記錄終止狀態並收尾。
   * 等待子程序 close 後才釋放資源；提交失敗時保留可恢復的暫存結果。
   * @param options 建立工作時保存的參數。
   * @returns 工作結束並發布最終狀態後完成；轉檔錯誤記錄於工作資料。
   */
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
