/**
 * 逐段解析 FFmpeg 的 -progress 輸出，保存跨區塊的不完整行與單調進度。
 */
export class ProgressParser {
  private pending = '';
  private last = 0;
  /**
   * 接收一段輸出並估算進度，轉檔完成前最高僅回報 99%。
   * @param chunk 本次收到的進度文字，可包含多行或不完整行。
   * @param duration 來源時長，單位為秒；未知時不估算百分比。
   * @returns 本次解析出的最新百分比，沒有可估算資料時為 undefined。
   */
  feed(chunk: string, duration?: number): number | undefined {
    this.pending += chunk;
    const lines = this.pending.split('\n');
    this.pending = lines.pop()!.slice(-4096);
    let progress: number | undefined;
    for (const line of lines) {
      const match = /^out_time_us=(\d+)/.exec(line);
      if (match && duration && duration > 0) {
        this.last = Math.max(this.last, Math.min(99, Number(match[1]) / 1e6 / duration * 100));
        progress = this.last;
      }
    }
    return progress;
  }
}
