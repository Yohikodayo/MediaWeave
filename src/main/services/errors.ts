import type { AppError, ErrorCode, Result } from '../../shared/types.ts';
export class MediaError extends Error {
  readonly code: ErrorCode;
  readonly recoveryPath?: string;
  constructor(code: ErrorCode, message: string, recoveryPath?: string) {
    super(message); this.code = code; this.recoveryPath = recoveryPath;
  }
}
export function toAppError(error: unknown): AppError {
  if (error instanceof MediaError) return { code: error.code, message: error.message, ...(error.recoveryPath ? { recoveryPath: error.recoveryPath } : {}) };
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return { code: 'PERMISSION_DENIED', message: '無法讀寫檔案，請確認存取權限或改用其他位置。' };
  if (code === 'EEXIST') return { code: 'OUTPUT_CONFLICT', message: '輸出檔已存在，請重新選擇輸出位置。' };
  return { code: 'CONVERSION_FAILED', message: '作業失敗，請確認檔案與可用磁碟空間。' };
}
export async function result<T>(action: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, value: await action() }; }
  catch (error) { return { ok: false, error: toAppError(error) }; }
}
