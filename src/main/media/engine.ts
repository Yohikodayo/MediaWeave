import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { capture } from './process.ts';
import type { Command } from './process.ts';
import { availablePresets } from './presets.ts';
import type { Preset } from '../../shared/types.ts';
import { MediaError } from '../services/errors.ts';
/**
 * 已驗證的影音引擎、可用預設與 FFmpeg 版本資訊。
 */
export interface Engine { ffmpeg: Command; ffprobe: Command; presets: Preset[]; version: string }
/**
 * 核對隨附引擎的架構、完整性與版本，再探測編碼能力。
 * 打包後若執行檔雜湊因簽章而改變，改驗證 App 的簽章完整性；
 * VideoToolbox 探測失敗時，依軟體編碼能力建立備援預設。
 * @param root 包含 ffmpeg、ffprobe 與 manifest.json 的資源目錄。
 * @param packagedBundle 打包後的 App 路徑；開發環境不提供此參數。
 * @returns 已可使用的引擎命令與輸出預設。
 * @throws {MediaError} 驗證或能力探測失敗時回報 ENGINE_UNAVAILABLE。
 */
export async function loadEngine(root: string, packagedBundle?: string): Promise<Engine> {
  try {
    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
    if (manifest.platform !== 'darwin' || manifest.arch !== 'arm64' || process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('architecture');
    let signatureVerified = false;
    for (const name of ['ffmpeg', 'ffprobe']) {
      const path = join(root, name);
      await access(path, constants.X_OK);
      const digest = createHash('sha256').update(await readFile(path)).digest('hex');
      if (digest !== manifest.files?.[name]?.sha256) {
        // Developer ID signing changes Mach-O bytes. The bundle seal then
        // authenticates the signed copies; the manifest keeps upstream hashes.
        if (!packagedBundle) throw new Error('checksum');
        if (!signatureVerified) {
          await capture({ file: '/usr/bin/codesign' }, ['--verify', '--deep', '--strict', packagedBundle]);
          signatureVerified = true;
        }
      }
    }
    const ffmpeg = { file: join(root, 'ffmpeg') }; const ffprobe = { file: join(root, 'ffprobe') };
    const version = await capture(ffmpeg, ['-version']);
    const probeVersion = await capture(ffprobe, ['-version']);
    if (version.split('\n')[0] !== manifest.files.ffmpeg.version || probeVersion.split('\n')[0] !== manifest.files.ffprobe.version) throw new Error('version');
    const encoderText = await capture(ffmpeg, ['-hide_banner', '-encoders']);
    const muxerText = await capture(ffmpeg, ['-hide_banner', '-muxers']);
    const encoders = new Set([...encoderText.matchAll(/^\s*[VAS][A-Z.]{5}\s+(\S+)/gm)].map(m => m[1]));
    const muxers = new Set([...muxerText.matchAll(/^\s*E\s+(\S+)/gm)].flatMap(m => m[1].split(',')));
    // The encoder can be compiled in while the current execution environment
    // cannot open its system service. Probe a generated frame before offering it.
    let videoToolboxReady = false;
    if (encoders.has('h264_videotoolbox')) {
      try {
        await capture(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x240:r=12', '-frames:v', '1', '-an', '-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-f', 'null', '-'], 5000);
        videoToolboxReady = true;
      } catch { /* Offer the explicitly labelled native MPEG-4 software preset. */ }
    }
    const presets = availablePresets(encoders, muxers, videoToolboxReady);
    if (!presets.length) throw new Error('no presets');
    return { ffmpeg, ffprobe, presets, version: version.split('\n')[0] };
  } catch {
    throw new MediaError('ENGINE_UNAVAILABLE', '找不到可用的隨附 FFmpeg／FFprobe。請依 README 準備 arm64 引擎並重新啟動。');
  }
}
