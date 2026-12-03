/**
 * @file 設定 Electron 主程序的輸出檔名，並保留 electron 為執行時相依項目。
 */
import { defineConfig } from 'vite';
export default defineConfig({ build: { rollupOptions: { external: ['electron'], output: { entryFileNames: 'main.js' } } } });
