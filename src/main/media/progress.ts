export class ProgressParser {
  private pending = '';
  private last = 0;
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
