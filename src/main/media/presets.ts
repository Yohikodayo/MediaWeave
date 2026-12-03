import type { MediaInfo, Preset, Quality } from '../../shared/types.ts';
import { MediaError } from '../services/errors.ts';

/**
 * 受控輸出預設清單；容器、編碼器與副檔名分別定義。
 * 實際啟用項目仍須依引擎能力與 VideoToolbox 探測結果篩選。
 */
export const PRESETS: Preset[] = [
  { id: 'mp4', label: 'MP4 · H.264 / AAC', extension: 'mp4', muxer: 'mp4', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mov', label: 'MOV · H.264 / AAC', extension: 'mov', muxer: 'mov', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mkv', label: 'MKV · H.264 / AAC', extension: 'mkv', muxer: 'matroska', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mp3', label: 'MP3 · MPEG Audio', extension: 'mp3', muxer: 'mp3', kind: 'audio', audioEncoder: 'libmp3lame' },
  { id: 'm4a', label: 'M4A · AAC', extension: 'm4a', muxer: 'ipod', kind: 'audio', audioEncoder: 'aac' },
  { id: 'wav', label: 'WAV · PCM 16-bit', extension: 'wav', muxer: 'wav', kind: 'audio', audioEncoder: 'pcm_s16le' },
  { id: 'flac', label: 'FLAC · Lossless', extension: 'flac', muxer: 'flac', kind: 'audio', audioEncoder: 'flac' }
];
/**
 * 判斷來源是否具有輸出預設需要的影像或音訊串流。
 * @param media 已探測的來源資訊。
 * @param preset 待檢查的輸出預設。
 * @returns 至少存在一條符合輸出類型的串流時為 true。
 */
export function compatible(media: MediaInfo, preset: Preset): boolean {
  return media.streams.some(s => s.type === preset.kind);
}
/**
 * 依編碼器與封裝器能力篩選預設，必要時使用明確標示的 MPEG-4 備援。
 * @param encoders 引擎回報的可用編碼器名稱集合。
 * @param muxers 引擎回報的可用封裝器名稱集合。
 * @param videoToolboxReady VideoToolbox 是否通過實際編碼探測，預設為 true。
 * @returns 引擎可提供的預設清單。
 */
export function availablePresets(encoders: Set<string>, muxers: Set<string>, videoToolboxReady = true): Preset[] {
  return PRESETS.map(p => p.kind === 'video' && (!videoToolboxReady || !encoders.has('h264_videotoolbox'))
    ? { ...p, label: `${p.extension.toUpperCase()} · MPEG-4 / AAC（軟體編碼）`, videoEncoder: 'mpeg4' }
    : p).filter(p => encoders.has(p.audioEncoder) && (!p.videoEncoder || encoders.has(p.videoEncoder)) && muxers.has(p.muxer));
}
/**
 * 從允許的清單取得指定輸出預設。
 * @param id 預設識別碼。
 * @param presets 查詢範圍，預設為內建清單。
 * @returns 相符的輸出預設。
 * @throws {MediaError} 找不到預設時回報 UNSUPPORTED_PRESET。
 */
export function getPreset(id: string, presets = PRESETS): Preset {
  const preset = presets.find(p => p.id === id);
  if (!preset) throw new MediaError('UNSUPPORTED_PRESET', '此輸出格式無法由目前的轉檔引擎提供。');
  return preset;
}
/**
 * 以參數陣列建立單檔轉換命令，不透過 shell 拼接指令。
 * 影片映射第一條有效影像與第一條音軌，音訊輸出只映射第一條音軌。
 * @param input 已驗證的來源絕對路徑。
 * @param output 本次工作的暫存輸出路徑。
 * @param media 來源媒體資訊。
 * @param preset 由主程序選出的受控預設。
 * @param quality 已通過驗證的品質設定。
 * @returns 可直接傳入 spawn 的 FFmpeg 參數。
 * @throws {MediaError} 來源缺少輸出類型需要的串流。
 */
export function buildArgs(input: string, output: string, media: MediaInfo, preset: Preset, quality: Quality): string[] {
  if (!compatible(media, preset)) throw new MediaError('UNSUPPORTED_PRESET', '來源檔案不包含此格式需要的影音串流。');
  const args = ['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:1', '-n', '-protocol_whitelist', 'file,pipe', '-i', input];
  if (preset.kind === 'video') {
    const video = media.streams.find(s => s.type === 'video')!;
    args.push('-map', `0:${video.index}`, '-map', '0:a:0?', '-c:v', preset.videoEncoder!,
      '-b:v', { compact: '2M', balanced: '5M', high: '10M' }[quality],
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p');
    if (preset.videoEncoder === 'h264_videotoolbox') args.push('-allow_sw', '1');
  } else {
    const audio = media.streams.find(s => s.type === 'audio')!;
    args.push('-map', `0:${audio.index}`, '-vn');
  }
  args.push('-c:a', preset.audioEncoder);
  if (preset.audioEncoder === 'aac' || preset.audioEncoder === 'libmp3lame') {
    args.push('-b:a', { compact: '128k', balanced: '192k', high: '320k' }[quality], '-ac', '2');
  }
  if (preset.id === 'mp4' || preset.id === 'mov' || preset.id === 'm4a') args.push('-movflags', '+faststart');
  args.push('-map_metadata', '-1', '-map_chapters', '-1', '-f', preset.muxer, output);
  return args;
}
