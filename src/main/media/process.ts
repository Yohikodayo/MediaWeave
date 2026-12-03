import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { MediaError } from '../services/errors.ts';
/**
 * 子程序執行設定；prefix 用於固定前置參數，不代表 shell 命令。
 */
export interface Command { file: string; prefix?: string[] }
const probes = new Set<ChildProcessWithoutNullStreams>();
/**
 * 判斷是否仍有由 capture 啟動、尚未收到 close 事件的探測程序。
 * @returns 尚有追蹤中的程序時為 true。
 */
export function hasActiveCaptures(): boolean { return probes.size > 0; }
/**
 * 要求所有追蹤中的探測程序結束，必要時強制終止並等待 close。
 * @returns 所有探測程序關閉後結束。
 */
export async function shutdownCaptures(): Promise<void> {
  await Promise.all([...probes].map(child => new Promise<void>(resolve => {
    const stop = terminate(child);
    child.once('close', () => { stop(); resolve(); });
  })));
}
/**
 * 停用 shell，將固定前置參數與本次參數合併後啟動子程序。
 * @param command 執行檔路徑與固定前置參數。
 * @param args 本次執行的參數陣列。
 * @returns stdin、stdout 與 stderr 皆使用管線的子程序。
 */
export function spawnCommand(command: Command, args: string[]): ChildProcessWithoutNullStreams {
  return spawn(command.file, [...(command.prefix ?? []), ...args], { shell: false, stdio: 'pipe', windowsHide: true });
}
/**
 * 先送出 SIGTERM，2.5 秒後仍未取消計時則送出 SIGKILL。
 * @param child 要終止的子程序。
 * @returns 取消強制終止計時器的函式，呼叫端應於 close 事件後執行。
 */
export function terminate(child: ChildProcessWithoutNullStreams): () => void {
  child.kill('SIGTERM');
  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 2500);
  timer.unref();
  return () => clearTimeout(timer);
}
/**
 * 執行有逾時與輸出上限的探測命令，等待 close 後回傳或拋出錯誤。
 * @param command 執行檔與固定前置參數。
 * @param args 本次探測參數。
 * @param timeout 允許執行時間，單位為毫秒，預設 15000。
 * @param limit stdout 大小上限，單位為位元組，預設 4 MiB。
 * @returns 成功結束時收集的 stdout 文字；stderr 僅排空，不回傳。
 * @throws {MediaError} 啟動失敗、逾時、輸出超量或程序以非零代碼結束。
 */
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
