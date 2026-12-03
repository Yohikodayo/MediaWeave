import type { MediaInfo, Preset, Quality } from '../../shared/types.ts';
import { MediaError } from '../services/errors.ts';

export const PRESETS: Preset[] = [
  { id: 'mp4', label: 'MP4 · H.264 / AAC', extension: 'mp4', muxer: 'mp4', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mov', label: 'MOV · H.264 / AAC', extension: 'mov', muxer: 'mov', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mkv', label: 'MKV · H.264 / AAC', extension: 'mkv', muxer: 'matroska', kind: 'video', videoEncoder: 'h264_videotoolbox', audioEncoder: 'aac' },
  { id: 'mp3', label: 'MP3 · MPEG Audio', extension: 'mp3', muxer: 'mp3', kind: 'audio', audioEncoder: 'libmp3lame' },
  { id: 'm4a', label: 'M4A · AAC', extension: 'm4a', muxer: 'ipod', kind: 'audio', audioEncoder: 'aac' },
  { id: 'wav', label: 'WAV · PCM 16-bit', extension: 'wav', muxer: 'wav', kind: 'audio', audioEncoder: 'pcm_s16le' },
  { id: 'flac', label: 'FLAC · Lossless', extension: 'flac', muxer: 'flac', kind: 'audio', audioEncoder: 'flac' }
];
export function compatible(media: MediaInfo, preset: Preset): boolean {
  return media.streams.some(s => s.type === preset.kind);
}
export function availablePresets(encoders: Set<string>, muxers: Set<string>, videoToolboxReady = true): Preset[] {
  return PRESETS.map(p => p.kind === 'video' && (!videoToolboxReady || !encoders.has('h264_videotoolbox'))
    ? { ...p, label: `${p.extension.toUpperCase()} · MPEG-4 / AAC（軟體編碼）`, videoEncoder: 'mpeg4' }
    : p).filter(p => encoders.has(p.audioEncoder) && (!p.videoEncoder || encoders.has(p.videoEncoder)) && muxers.has(p.muxer));
}
export function getPreset(id: string, presets = PRESETS): Preset {
  const preset = presets.find(p => p.id === id);
  if (!preset) throw new MediaError('UNSUPPORTED_PRESET', '此輸出格式無法由目前的轉檔引擎提供。');
  return preset;
}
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
