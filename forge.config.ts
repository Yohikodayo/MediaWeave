import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { execFileSync } from 'node:child_process';
import electronChecksums from 'electron/checksums.json';

const config: ForgeConfig = {
  packagerConfig: {
    name: 'MediaWeave', executableName: 'MediaWeave', appBundleId: 'com.yohiko.mediaweave',
    appCategoryType: 'public.app-category.video', asar: true,
    // Use the installed package's trusted checksums with its cached archive.
    download: { checksums: electronChecksums },
    // Electron 39 requires macOS 12+. Engine checks enforce the same floor.
    extendInfo: { LSMinimumSystemVersion: '12.0' },
    // Omitting osxSign and osxNotarize disables Developer ID signing and notarization.
    extraResource: ['resources/bin', 'resources/licenses']
  },
  makers: [new MakerDMG({ name: 'MediaWeave', format: 'ULFO', overwrite: true })],
  plugins: [new VitePlugin({
    build: [
      { entry: 'src/main/index.ts', config: 'vite.main.config.ts', target: 'main' },
      { entry: 'src/preload/index.ts', config: 'vite.preload.config.ts', target: 'preload' }
    ],
    renderer: [{ name: 'main_window', config: 'vite.renderer.config.ts' }]
  })],
  hooks: {
    prePackage: async () => {
      execFileSync(process.execPath, ['scripts/prepare-npm-engines.mjs'], { stdio: 'inherit' });
      execFileSync(process.execPath, ['scripts/check-engines.mjs'], { stdio: 'inherit' });
    },
    postPackage: async (_config, result) => {
      // Local ad-hoc signatures keep Apple Silicon executables runnable.
      // This uses no certificate, Developer ID, Apple service or notarization.
      for (const outputPath of result.outputPaths) {
        execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', `${outputPath}/MediaWeave.app`], { stdio: 'inherit' });
      }
    }
  }
};
export default config;
