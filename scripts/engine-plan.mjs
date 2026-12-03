/**
 * @file 保存固定來源版本、校驗值及各建置階段的受控設定參數。
 */
// Archive hashes cross-checked against Homebrew source formula metadata.
// Homebrew is not used at build time.
/**
 * 固定建置來源的版本、下載位置、解壓目錄與 SHA-256；下載後必須逐一核對。
 */
export const SOURCES = {
  pkgconf: {
    version: '3.0.11', url: 'https://distfiles.ariadne.space/pkgconf/pkgconf-3.0.11.tar.xz',
    sha256: 'd0cd841bc8e55b9da888106c00dc256d05b7d1d8e5a46f4be4eb4c5125bd2dc4',
    filename: 'pkgconf-3.0.11.tar.xz', directory: 'pkgconf-3.0.11'
  },
  ffmpeg: {
    version: '7.1.6', url: 'https://ffmpeg.org/releases/ffmpeg-7.1.6.tar.xz',
    sha256: 'd1406dea139dba8b99409d78222272fe25fe30cc5dad7e11c70874f45e4ed17f',
    filename: 'ffmpeg-7.1.6.tar.xz', directory: 'ffmpeg-7.1.6'
  },
  lame: {
    version: '4.0', url: 'https://downloads.sourceforge.net/project/lame/lame/4.0/lame-4.0.tar.gz',
    sha256: '3df5124d5ad3a98312ffd7ba6a9b36230e4f8a3e66d3ce0f425e336c32d216eb',
    filename: 'lame-4.0.tar.gz', directory: 'lame-4.0'
  }
};
/**
 * 建立僅使用允許元件的 FFmpeg 設定參數，明確指定本機 pkgconf。
 * @param {string} prefix 專案快取內的相依套件安裝前綴。
 * @returns {string[]} 停用 GPL、nonfree、自動偵測及網路的 configure 參數。
 */
export function ffmpegFlags(prefix) {
  return [
    `--prefix=${prefix}`, '--cc=/usr/bin/clang', '--cxx=/usr/bin/clang++',
    '--arch=arm64', '--target-os=darwin', '--disable-gpl', '--disable-nonfree',
    '--disable-autodetect', '--disable-shared', '--enable-static',
    '--disable-doc', '--disable-debug', '--disable-ffplay', '--disable-network',
    '--disable-devices', '--enable-indev=lavfi', '--enable-videotoolbox',
    '--enable-audiotoolbox', '--enable-libmp3lame', `--pkg-config=${prefix}/bin/pkgconf`, '--pkg-config-flags=--static',
    `--extra-cflags=-mmacosx-version-min=12.0 -I${prefix}/include`,
    `--extra-ldflags=-mmacosx-version-min=12.0 -L${prefix}/lib`
  ];
}
/**
 * 建立 pkgconf 的靜態建置設定，避免依賴開發機的動態函式庫。
 * @param {string} prefix 專案快取內的安裝前綴。
 * @returns {string[]} pkgconf 的 configure 參數。
 */
export function pkgconfFlags(prefix) {
  return [`--prefix=${prefix}`, '--disable-shared', '--enable-static', '--disable-dependency-tracking'];
}
/**
 * 建立 LAME 靜態函式庫設定，停用前端與需要額外相依套件的解碼器。
 * @param {string} prefix 專案快取內的安裝前綴。
 * @returns {string[]} LAME 的 configure 參數。
 */
export function lameFlags(prefix) {
  return [`--prefix=${prefix}`, '--disable-shared', '--enable-static',
    '--disable-frontend', '--disable-decoder', '--disable-dependency-tracking'];
}
/**
 * 拒絕明確啟用 nonfree 的建置設定；此檢查不等同完整授權審查。
 * @param {string} configuration 執行檔回報的建置參數文字。
 * @throws {Error} 偵測到 --enable-nonfree 參數。
 */
export function assertRedistributable(configuration) {
  if (/(?:^|\s)--enable-nonfree(?:\s|$|=)/.test(configuration)) {
    throw new Error('The engine was built with --enable-nonfree and cannot be bundled for redistribution.');
  }
}
