/**
 * @file 啟用 Vue 單一檔案元件的 Vite 建置支援。
 */
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ plugins: [vue()] });
