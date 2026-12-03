/**
 * @file 在隔離環境中建立 Renderer 可用的固定 API 與可解除的工作事件訂閱。
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { CHANNELS } from '../shared/channels.ts';
import type { ConversionJob, MediaWeaveAPI } from '../shared/types.ts';
/**
 * 只暴露具型別的固定 API；所有檔案與程序操作仍由主程序執行。
 */
const api: MediaWeaveAPI = {
  /**
   * 取得引擎、預設、設定與最近一次工作的初始化快照。
   * @returns 主程序保存的應用程式狀態。
   */
  getState: () => ipcRenderer.invoke(CHANNELS.state),
  /**
   * 開啟原生選檔視窗並探測來源。
   * @returns 成功時為媒體資訊，使用者取消時成功資料為 null。
   */
  selectInput: () => ipcRenderer.invoke(CHANNELS.input),
  /**
   * 匯入使用者拖入的本機 File，由主程序驗證並探測。
   * @param file 拖放事件提供、具有磁碟來源的 File 物件。
   * @returns 匯入後的媒體資訊或結構化錯誤。
   */
  importDroppedFile: file => {
    const path = webUtils.getPathForFile(file);
    return ipcRenderer.invoke(CHANNELS.drop, path);
  },
  /**
   * 為指定來源與輸出預設選擇儲存位置。
   * @param inputId 已匯入的來源識別碼。
   * @param presetId 可用的輸出預設識別碼。
   * @returns 成功時為輸出目標，使用者取消時成功資料為 null。
   */
  selectOutput: (inputId, presetId) => ipcRenderer.invoke(CHANNELS.output, inputId, presetId),
  /**
   * 請求建立單一轉檔工作，必要的覆寫確認由主程序處理。
   * @param request 僅含受控識別碼與品質的轉檔設定。
   * @returns 建立當下的工作快照或結構化錯誤。
   */
  startConversion: request => ipcRenderer.invoke(CHANNELS.start, request),
  /**
   * 請求取消指定工作，實際完成時間由狀態事件回報。
   * @param jobId 要取消的工作識別碼。
   * @returns 取消請求的處理結果，不代表子程序已關閉。
   */
  cancelConversion: jobId => ipcRenderer.invoke(CHANNELS.cancel, jobId),
  /**
   * 請主程序在 Finder 中顯示指定已完成工作的輸出。
   * @param jobId 成功完成的工作識別碼。
   * @returns Finder 操作請求的處理結果。
   */
  revealOutput: jobId => ipcRenderer.invoke(CHANNELS.reveal, jobId),
  /**
   * 訂閱工作快照更新；元件卸載時須解除訂閱。
   * @param listener 接收工作狀態與進度快照的回呼函式。
   * @returns 移除此訂閱的函式。
   */
  onJobUpdate: listener => {
    const handler = (_event: Electron.IpcRendererEvent, job: ConversionJob) => listener(job);
    ipcRenderer.on(CHANNELS.update, handler);
    return () => ipcRenderer.removeListener(CHANNELS.update, handler);
  }
};
contextBridge.exposeInMainWorld('mediaweave', api);
