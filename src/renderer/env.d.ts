/**
 * @file 宣告 preload 注入 window 的型別契約，不於執行時建立全域物件。
 */
import type { MediaWeaveAPI } from '../shared/types.ts';
declare global { interface Window { mediaweave: MediaWeaveAPI } }
export {};
