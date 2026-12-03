# Third-party engine provenance

`npm install` builds FFmpeg and FFprobe from the fixed FFmpeg and LAME source
archives defined in `scripts/engine-plan.mjs`. It verifies archive hashes and
disables GPL, nonfree and external-library autodetection. H.264 uses Apple's
VideoToolbox, and MP3 uses static LAME. The obsolete nonfree npm binary is no
longer a dependency.

Generated resources include the executables' versions, architecture, dynamic
dependencies, build flags, compiler version and hashes. Full source archives,
license texts and build scripts are copied here for inclusion in the App.
Retain these materials with redistributed binaries and evaluate the applicable
LGPL requirements for the actual distribution.

Run `npm run engines:prepare` after installing with `--ignore-scripts`.
`npm run engines:check` checks local runtime compatibility before packaging;
these checks do not submit anything to Apple.
