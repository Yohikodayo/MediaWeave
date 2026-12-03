import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Settings } from '../../shared/types.ts';
/**
 * 讀取失敗或設定版本不相容時使用的預設值。
 */
const defaults: Settings = { schemaVersion: 1, presetId: 'mp4', quality: 'balanced' };
/**
 * 管理帶版本的本機 JSON 設定，透過序列化寫入避免暫存檔互相競爭。
 */
export class SettingsStore {
  private path: string;
  private pending: Promise<void> = Promise.resolve();
  /**
   * 指定設定檔位置；目錄在實際寫入時才建立。
   * @param path 本機設定 JSON 的完整路徑。
   */
  constructor(path: string) { this.path = path; }
  /**
   * 讀取並挑選支援的設定欄位；缺檔、毀損或不相容時回復預設值。
   * @returns 通過基本欄位檢查的設定。
   */
  async read(): Promise<Settings> {
    try {
      const data = JSON.parse(await readFile(this.path, 'utf8'));
      if (data.schemaVersion !== 1) return { ...defaults };
      return { schemaVersion: 1,
        presetId: typeof data.presetId === 'string' ? data.presetId.slice(0, 30) : defaults.presetId,
        quality: ['compact', 'balanced', 'high'].includes(data.quality) ? data.quality : defaults.quality,
        ...(typeof data.outputDirectory === 'string' ? { outputDirectory: data.outputDirectory } : {}) };
    } catch { return { ...defaults }; }
  }
  /**
   * 在呼叫時擷取設定快照，依呼叫順序寫入暫存檔後重新命名提交。
   * @param settings 本次要儲存的設定。
   * @returns 該次寫入完成的 Promise；單次失敗不會阻塞後續寫入。
   */
  write(settings: Settings): Promise<void> {
    const snapshot = JSON.stringify(settings, null, 2);
    const write = this.pending.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(`${this.path}.tmp`, snapshot, { mode: 0o600 });
      await rename(`${this.path}.tmp`, this.path);
    });
    this.pending = write.catch(() => undefined);
    return write;
  }
}
