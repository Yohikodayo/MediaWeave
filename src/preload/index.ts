import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { CHANNELS } from '../shared/channels.ts';
import type { ConversionJob, MediaWeaveAPI } from '../shared/types.ts';
const api: MediaWeaveAPI = {
  getState: () => ipcRenderer.invoke(CHANNELS.state),
  selectInput: () => ipcRenderer.invoke(CHANNELS.input),
  importDroppedFile: file => {
    const path = webUtils.getPathForFile(file);
    return ipcRenderer.invoke(CHANNELS.drop, path);
  },
  selectOutput: (inputId, presetId) => ipcRenderer.invoke(CHANNELS.output, inputId, presetId),
  startConversion: request => ipcRenderer.invoke(CHANNELS.start, request),
  cancelConversion: jobId => ipcRenderer.invoke(CHANNELS.cancel, jobId),
  revealOutput: jobId => ipcRenderer.invoke(CHANNELS.reveal, jobId),
  onJobUpdate: listener => {
    const handler = (_event: Electron.IpcRendererEvent, job: ConversionJob) => listener(job);
    ipcRenderer.on(CHANNELS.update, handler);
    return () => ipcRenderer.removeListener(CHANNELS.update, handler);
  }
};
contextBridge.exposeInMainWorld('mediaweave', api);
