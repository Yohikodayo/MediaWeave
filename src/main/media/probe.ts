import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { stat } from 'node:fs/promises';
import type { MediaInfo, MediaStream } from '../../shared/types.ts';
import { capture } from './process.ts';
import type { Command } from './process.ts';
import { MediaError } from '../services/errors.ts';
/**
 * 解析 FFprobe JSON，保留有效影音串流並排除封面圖片。
 * @param raw FFprobe 回傳的 JSON 文字。
 * @param name 顯示用檔名。
 * @param size 來源檔案大小，單位為位元組。
 * @returns 含新識別碼的媒體資訊；未知或無效時長不設定 duration。
 * @throws {MediaError} JSON 無效、資訊不完整或沒有可轉換串流。
 */
export function parseProbe(raw: string, name: string, size: number): MediaInfo {
  let data;
  try { data = JSON.parse(raw); } catch { throw new MediaError('INVALID_INPUT', '媒體資訊不是有效的 JSON。'); }
  if (!data || !Array.isArray(data.streams) || !data.format) throw new MediaError('INVALID_INPUT', '媒體資訊不完整。');
  const streams: MediaStream[] = [];
  for (const stream of data.streams) {
    if (!stream || !['video', 'audio'].includes(stream.codec_type) || !Number.isInteger(stream.index) || stream.index < 0 || stream.disposition?.attached_pic === 1) continue;
    streams.push({ index: stream.index, type: stream.codec_type, codec: String(stream.codec_name ?? 'unknown'),
      ...(Number.isFinite(stream.width) ? { width: stream.width } : {}),
      ...(Number.isFinite(stream.height) ? { height: stream.height } : {}),
      ...(Number.isFinite(stream.channels) ? { channels: stream.channels } : {}),
      ...(Number.isFinite(Number(stream.sample_rate)) ? { sampleRate: Number(stream.sample_rate) } : {}) });
  }
  if (!streams.length) throw new MediaError('INVALID_INPUT', '檔案中找不到可轉換的影片或音訊串流。');
  const duration = Number(data.format.duration);
  return { id: randomUUID(), name, size, container: String(data.format.format_name ?? 'unknown'), streams,
    ...(Number.isFinite(duration) && duration > 0 ? { duration } : {}) };
}
/**
 * 確認目標為一般檔案後，以受限協定執行 FFprobe 探測。
 * @param command FFprobe 執行檔與可選前置參數。
 * @param path 要探測的本機檔案路徑。
 * @returns 解析完成的媒體資訊。
 * @throws {MediaError} 檔案類型、探測程序或回傳內容不合法。
 */
export async function probe(command: Command, path: string): Promise<MediaInfo> {
  const info = await stat(path);
  if (!info.isFile()) throw new MediaError('INVALID_INPUT', '請選擇一般影音檔案。');
  const raw = await capture(command, ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_format', '-show_streams', '-of', 'json', '-i', path]);
  return parseProbe(raw, basename(path), info.size);
}
