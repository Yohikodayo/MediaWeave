// Archive hashes cross-checked against Homebrew source formula metadata.
// Homebrew is not used at build time.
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
export function pkgconfFlags(prefix) {
  return [`--prefix=${prefix}`, '--disable-shared', '--enable-static', '--disable-dependency-tracking'];
}
export function lameFlags(prefix) {
  return [`--prefix=${prefix}`, '--disable-shared', '--enable-static',
    '--disable-frontend', '--disable-decoder', '--disable-dependency-tracking'];
}
export function assertRedistributable(configuration) {
  if (/(?:^|\s)--enable-nonfree(?:\s|$|=)/.test(configuration)) {
    throw new Error('The engine was built with --enable-nonfree and cannot be bundled for redistribution.');
  }
}
