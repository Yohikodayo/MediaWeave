import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
/**
 * 保存有長度與份數限制的本機診斷紀錄，並遮蔽已知檔案路徑。
 */
export class DiagnosticLog {
  private directory: string;
  /**
   * 指定診斷紀錄目錄；實際儲存時才建立。
   * @param directory 本機日誌資料夾路徑。
   */
  constructor(directory: string) { this.directory = directory; }
  /**
   * 截取訊息尾端、遮蔽路徑並僅保留最新五份工作日誌。
   * @param jobId 主程序產生的工作 UUID，用於檔名。
   * @param text 要保存的診斷文字。
   * @param paths 應遮蔽的完整檔案路徑清單。
   * @returns 寫入與舊日誌清理完成後結束。
   */
  async save(jobId: string, text: string, paths: string[]): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    let redacted = text.slice(-64 * 1024);
    for (const path of paths.filter(Boolean).sort((a, b) => b.length - a.length)) redacted = redacted.split(path).join('[local-file]');
    redacted = redacted.replace(/\/Users\/[^/\s]+/g, '/Users/[user]');
    await writeFile(join(this.directory, `${jobId}.log`), redacted, { mode: 0o600 });
    const files = await Promise.all((await readdir(this.directory)).filter(name => /^[\da-f-]+\.log$/.test(name)).map(async name => ({ name, time: (await stat(join(this.directory, name))).mtimeMs })));
    files.sort((a, b) => b.time - a.time);
    await Promise.all(files.slice(5).map(file => unlink(join(this.directory, file.name))));
  }
}
