import { MediaError } from '../services/errors.ts';
import type { ConversionRequest } from '../../shared/types.ts';
/**
 * 驗證 IPC 識別碼僅含英數字與連字號，長度為 1 至 80 個字元。
 * @param value 尚未信任的 IPC 輸入值。
 * @returns 通過驗證的識別碼字串。
 * @throws {MediaError} 型別或格式錯誤時回報 INVALID_INPUT。
 */
export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value)) throw new MediaError('INVALID_INPUT', '無效的檔案或工作識別碼。');
  return value;
}
/**
 * 驗證轉檔請求的欄位白名單、識別碼與品質列舉值。
 * @param value 尚未信任的 IPC 請求內容。
 * @returns 僅含允許欄位的轉檔請求；檔案參照是否存在由呼叫端確認。
 * @throws {MediaError} 必填欄位無效或包含額外欄位。
 */
export function conversionRequest(value: unknown): ConversionRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MediaError('INVALID_INPUT', '無效的轉檔設定。');
  const data = value as Record<string, unknown>;
  if (typeof data.quality !== 'string' || !['compact', 'balanced', 'high'].includes(data.quality)) throw new MediaError('INVALID_INPUT', '無效的品質設定。');
  if (Object.keys(data).some(key => !['inputId', 'outputTargetId', 'presetId', 'quality'].includes(key))) throw new MediaError('INVALID_INPUT', '轉檔設定含不支援的欄位。');
  return { inputId: identifier(data.inputId), outputTargetId: identifier(data.outputTargetId), presetId: identifier(data.presetId), quality: data.quality as ConversionRequest['quality'] };
}
