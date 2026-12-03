export type ErrorCode = 'INVALID_INPUT' | 'UNSUPPORTED_PRESET' | 'OUTPUT_CONFLICT' |
  'PERMISSION_DENIED' | 'ENGINE_UNAVAILABLE' | 'CONVERSION_FAILED' | 'OUTPUT_COMMIT_FAILED' | 'BUSY';
export interface AppError { code: ErrorCode; message: string; recoveryPath?: string }
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };
export interface MediaStream {
  index: number; type: 'video' | 'audio'; codec: string;
  width?: number; height?: number; channels?: number; sampleRate?: number;
}
export interface MediaInfo {
  id: string; name: string; container: string; size: number; duration?: number; streams: MediaStream[];
}
export type Quality = 'compact' | 'balanced' | 'high';
export interface Preset {
  id: string; label: string; extension: string; muxer: string; kind: 'video' | 'audio';
  videoEncoder?: string; audioEncoder: string;
}
export interface OutputTarget { id: string; name: string; displayPath: string }
export interface ConversionRequest { inputId: string; outputTargetId: string; presetId: string; quality: Quality }
export type JobState = 'queued' | 'running' | 'cancelling' | 'cancelled' | 'succeeded' | 'failed';
export interface ConversionJob {
  id: string; state: JobState; progress?: number; outputName: string;
  outputPath?: string; error?: AppError;
}
export interface Settings { schemaVersion: 1; presetId: string; quality: Quality; outputDirectory?: string }
export interface AppState {
  engine: { ready: boolean; message: string }; presets: Preset[]; settings: Settings; job?: ConversionJob;
}
export interface MediaWeaveAPI {
  getState(): Promise<Result<AppState>>;
  selectInput(): Promise<Result<MediaInfo | null>>;
  importDroppedFile(file: File): Promise<Result<MediaInfo>>;
  selectOutput(inputId: string, presetId: string): Promise<Result<OutputTarget | null>>;
  startConversion(request: ConversionRequest): Promise<Result<ConversionJob>>;
  cancelConversion(jobId: string): Promise<Result<void>>;
  revealOutput(jobId: string): Promise<Result<void>>;
  onJobUpdate(listener: (job: ConversionJob) => void): () => void;
}
