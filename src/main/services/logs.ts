import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
export class DiagnosticLog {
  private directory: string;
  constructor(directory: string) { this.directory = directory; }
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
