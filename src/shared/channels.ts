/**
 * @file 集中定義主程序與 preload 允許使用的 IPC 通道名稱。
 */
/**
 * 主程序與 preload 共用的 IPC 通道白名單，避免介面任意指定通道。
 */
export const CHANNELS = {
  state: 'mediaweave:state', input: 'mediaweave:input', drop: 'mediaweave:drop',
  output: 'mediaweave:output', start: 'mediaweave:start', cancel: 'mediaweave:cancel',
  reveal: 'mediaweave:reveal', update: 'mediaweave:job-update'
} as const;
