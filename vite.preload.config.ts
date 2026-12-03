/**
 * @file 將 preload 輸出為固定檔名的 CommonJS，供 sandbox 視窗載入。
 */
import { defineConfig } from 'vite';
export default defineConfig({
  build: { rollupOptions: { external: ['electron'], output: { format: 'cjs', entryFileNames: 'preload.js' } } }
});
