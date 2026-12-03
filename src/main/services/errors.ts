import type { AppError, ErrorCode, Result } from '../../shared/types.ts';
/**
 * 帶有應用程式錯誤碼及可選恢復位置的例外，用於跨模組錯誤處理。
 */
export class MediaError extends Error {
  readonly code: ErrorCode;
  readonly recoveryPath?: string;
  /**
   * 建立可轉換為 IPC 錯誤結果的例外。
   * @param code 應用程式定義的錯誤分類。
   * @param message 可供使用者閱讀的錯誤說明。
   * @param recoveryPath 輸出提交失敗時保留結果的位置。
   */
  constructor(code: ErrorCode, message: string, recoveryPath?: string) {
    super(message); this.code = code; this.recoveryPath = recoveryPath;
  }
}
/**
 * 將已知例外或檔案系統錯誤映射為可供介面使用的錯誤資料。
 * @param error 捕捉到的未知錯誤。
 * @returns 不包含原始堆疊資訊的結構化錯誤。
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof MediaError) return { code: error.code, message: error.message, ...(error.recoveryPath ? { recoveryPath: error.recoveryPath } : {}) };
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return { code: 'PERMISSION_DENIED', message: '無法讀寫檔案，請確認存取權限或改用其他位置。' };
  if (code === 'EEXIST') return { code: 'OUTPUT_CONFLICT', message: '輸出檔已存在，請重新選擇輸出位置。' };
  return { code: 'CONVERSION_FAILED', message: '作業失敗，請確認檔案與可用磁碟空間。' };
}
/**
 * 將非同步動作包裝為成功或失敗結果，供 IPC 邊界統一回傳。
 * @param action 要執行的非同步動作。
 * @returns 成功時包含 value，失敗時包含經正規化的 error。
 */
export async function result<T>(action: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, value: await action() }; }
  catch (error) { return { ok: false, error: toAppError(error) }; }
}
