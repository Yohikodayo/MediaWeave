import { MediaError } from '../services/errors.ts';
import type { ConversionRequest } from '../../shared/types.ts';
export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value)) throw new MediaError('INVALID_INPUT', '無效的檔案或工作識別碼。');
  return value;
}
export function conversionRequest(value: unknown): ConversionRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MediaError('INVALID_INPUT', '無效的轉檔設定。');
  const data = value as Record<string, unknown>;
  if (typeof data.quality !== 'string' || !['compact', 'balanced', 'high'].includes(data.quality)) throw new MediaError('INVALID_INPUT', '無效的品質設定。');
  if (Object.keys(data).some(key => !['inputId', 'outputTargetId', 'presetId', 'quality'].includes(key))) throw new MediaError('INVALID_INPUT', '轉檔設定含不支援的欄位。');
  return { inputId: identifier(data.inputId), outputTargetId: identifier(data.outputTargetId), presetId: identifier(data.presetId), quality: data.quality as ConversionRequest['quality'] };
}
