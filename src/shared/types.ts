/**
 * @file 定義主程序、preload 與介面共同使用的資料契約。
 */
/**
 * 主程序與介面共用的錯誤分類，不以原始例外文字判斷流程。
 */
export type ErrorCode = 'INVALID_INPUT' | 'UNSUPPORTED_PRESET' | 'OUTPUT_CONFLICT' |
  'PERMISSION_DENIED' | 'ENGINE_UNAVAILABLE' | 'CONVERSION_FAILED' | 'OUTPUT_COMMIT_FAILED' | 'BUSY';
/**
 * 可透過 IPC 傳遞的錯誤資料；恢復位置僅於保留輸出時提供。
 */
export interface AppError { code: ErrorCode; message: string; recoveryPath?: string }
/**
 * 以 ok 區分成功資料與錯誤資料的 IPC 回傳契約。
 */
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };
/**
 * 可供轉檔的影音串流描述，index 對應 FFprobe 的原始串流索引。
 * @property sampleRate 音訊取樣率，單位為 Hz。
 */
export interface MediaStream {
  index: number; type: 'video' | 'audio'; codec: string;
  width?: number; height?: number; channels?: number; sampleRate?: number;
}
/**
 * 來源媒體的顯示資料；使用受控 id 識別，不暴露來源操作路徑。
 * @property size 檔案大小，單位為位元組。
 * @property duration 可選時長，單位為秒；未知時不提供。
 */
export interface MediaInfo {
  id: string; name: string; container: string; size: number; duration?: number; streams: MediaStream[];
}
/**
 * 介面與主程序共同允許的精簡、平衡及高品質設定。
 */
export type Quality = 'compact' | 'balanced' | 'high';
/**
 * 輸出預設契約，明確區分容器、副檔名、影音類型與編碼器。
 */
export interface Preset {
  id: string; label: string; extension: string; muxer: string; kind: 'video' | 'audio';
  videoEncoder?: string; audioEncoder: string;
}
/**
 * 原生儲存對話框建立的受控目標；displayPath 僅供介面顯示。
 */
export interface OutputTarget { id: string; name: string; displayPath: string }
/**
 * 轉檔請求只包含來源與目標識別碼、預設及品質，不接受命令字串。
 */
export interface ConversionRequest { inputId: string; outputTargetId: string; presetId: string; quality: Quality }
/**
 * 單工轉檔生命週期狀態；取消須先進入 cancelling 再完成收尾。
 */
export type JobState = 'queued' | 'running' | 'cancelling' | 'cancelled' | 'succeeded' | 'failed';
/**
 * 可傳送至介面的工作快照與可選輸出、錯誤資訊。
 * @property progress 可選的 0 至 100 百分比；未知時長時可能不提供。
 */
export interface ConversionJob {
  id: string; state: JobState; progress?: number; outputName: string;
  outputPath?: string; error?: AppError;
}
/**
 * 帶有 schemaVersion 的本機偏好，不保存媒體內容或工作佇列。
 */
export interface Settings { schemaVersion: 1; presetId: string; quality: Quality; outputDirectory?: string }
/**
 * 介面初始化所需的引擎狀態、可用預設、偏好與最近工作快照。
 */
export interface AppState {
  engine: { ready: boolean; message: string }; presets: Preset[]; settings: Settings; job?: ConversionJob;
}
/**
 * contextBridge 暴露給介面的固定操作集合，不提供通用 IPC 能力。
 */
export interface MediaWeaveAPI {
  /**
   * 取得引擎、預設、設定與最近一次工作的初始化快照。
   * @returns 主程序保存的應用程式狀態。
   */
  getState(): Promise<Result<AppState>>;
  /**
   * 開啟原生選檔視窗並探測來源。
   * @returns 成功時為媒體資訊，使用者取消時成功資料為 null。
   */
  selectInput(): Promise<Result<MediaInfo | null>>;
  /**
   * 匯入使用者拖入的本機 File，由主程序驗證並探測。
   * @param file 拖放事件提供、具有磁碟來源的 File 物件。
   * @returns 匯入後的媒體資訊或結構化錯誤。
   */
  importDroppedFile(file: File): Promise<Result<MediaInfo>>;
  /**
   * 為指定來源與輸出預設選擇儲存位置。
   * @param inputId 已匯入的來源識別碼。
   * @param presetId 可用的輸出預設識別碼。
   * @returns 成功時為輸出目標，使用者取消時成功資料為 null。
   */
  selectOutput(inputId: string, presetId: string): Promise<Result<OutputTarget | null>>;
  /**
   * 請求建立單一轉檔工作，必要的覆寫確認由主程序處理。
   * @param request 僅含受控識別碼與品質的轉檔設定。
   * @returns 建立當下的工作快照或結構化錯誤。
   */
  startConversion(request: ConversionRequest): Promise<Result<ConversionJob>>;
  /**
   * 請求取消指定工作，實際完成時間由狀態事件回報。
   * @param jobId 要取消的工作識別碼。
   * @returns 取消請求的處理結果，不代表子程序已關閉。
   */
  cancelConversion(jobId: string): Promise<Result<void>>;
  /**
   * 請主程序在 Finder 中顯示指定已完成工作的輸出。
   * @param jobId 成功完成的工作識別碼。
   * @returns Finder 操作請求的處理結果。
   */
  revealOutput(jobId: string): Promise<Result<void>>;
  /**
   * 訂閱工作快照更新；元件卸載時須解除訂閱。
   * @param listener 接收工作狀態與進度快照的回呼函式。
   * @returns 移除此訂閱的函式。
   */
  onJobUpdate(listener: (job: ConversionJob) => void): () => void;
}
