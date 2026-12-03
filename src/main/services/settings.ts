import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Settings } from '../../shared/types.ts';
const defaults: Settings = { schemaVersion: 1, presetId: 'mp4', quality: 'balanced' };
export class SettingsStore {
  private path: string;
  private pending: Promise<void> = Promise.resolve();
  constructor(path: string) { this.path = path; }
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
