import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { MediaError } from '../services/errors.ts';
export interface Command { file: string; prefix?: string[] }
const probes = new Set<ChildProcessWithoutNullStreams>();
export function hasActiveCaptures(): boolean { return probes.size > 0; }
export async function shutdownCaptures(): Promise<void> {
  await Promise.all([...probes].map(child => new Promise<void>(resolve => {
    const stop = terminate(child);
    child.once('close', () => { stop(); resolve(); });
  })));
}
export function spawnCommand(command: Command, args: string[]): ChildProcessWithoutNullStreams {
  return spawn(command.file, [...(command.prefix ?? []), ...args], { shell: false, stdio: 'pipe', windowsHide: true });
}
export function terminate(child: ChildProcessWithoutNullStreams): () => void {
  child.kill('SIGTERM');
  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 2500);
  timer.unref();
  return () => clearTimeout(timer);
}
export function capture(command: Command, args: string[], timeout = 15000, limit = 4 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnCommand(command, args);
    probes.add(child);
    let output = ''; let bytes = 0; let failure: Error | undefined; let stop: (() => void) | undefined;
    const abort = (error: Error) => { if (!failure) { failure = error; stop = terminate(child); } };
    const timer = setTimeout(() => abort(new MediaError('INVALID_INPUT', '媒體探測逾時或引擎無回應。')), timeout);
    child.stdin.end();
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limit) abort(new MediaError('INVALID_INPUT', '媒體資訊超出可處理範圍。'));
      else output += chunk.toString('utf8');
    });
    // Drain stderr; capture callers return concise structured errors rather than raw paths.
    child.stderr.resume();
    child.on('error', error => { failure = new MediaError('ENGINE_UNAVAILABLE', `無法執行轉檔引擎：${(error as NodeJS.ErrnoException).code ?? 'UNKNOWN'}`); });
    child.on('close', code => {
      probes.delete(child);
      clearTimeout(timer); stop?.();
      if (failure) reject(failure);
      else if (code !== 0) reject(new MediaError('INVALID_INPUT', '引擎無法讀取此檔案，檔案可能損壞或格式不受支援。'));
      else resolve(output);
    });
  });
}
