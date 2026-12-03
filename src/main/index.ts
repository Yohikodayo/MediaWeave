import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { CHANNELS } from '../shared/channels.ts';
import type { MediaInfo, OutputTarget, Settings } from '../shared/types.ts';
import { loadEngine } from './media/engine.ts';
import type { Engine } from './media/engine.ts';
import { probe } from './media/probe.ts';
import { hasActiveCaptures, shutdownCaptures } from './media/process.ts';
import { compatible, getPreset } from './media/presets.ts';
import { MediaError, result } from './services/errors.ts';
import { readInput, targetFile, validateInput } from './services/files.ts';
import type { InputFile, TargetFile } from './services/files.ts';
import { SettingsStore } from './services/settings.ts';
import { DiagnosticLog } from './services/logs.ts';
import { conversionRequest, identifier } from './ipc/validation.ts';
import { JobManager } from './jobs/manager.ts';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;
let window: BrowserWindow | undefined;
let engine: Engine | undefined;
let engineMessage = '';
let jobs: JobManager | undefined;
let quitting = false;
let selectingInput = false;
let selectingOutput = false;
const inputs = new Map<string, { input: InputFile; media: MediaInfo }>();
const targets = new Map<string, { target: TargetFile; inputId: string; presetId: string }>();
let settingsStore: SettingsStore;
let settings: Settings;
function requireEngine(): Engine {
  if (!engine) throw new MediaError('ENGINE_UNAVAILABLE', engineMessage);
  return engine;
}
function inputById(id: unknown) {
  const input = inputs.get(identifier(id));
  if (!input) throw new MediaError('INVALID_INPUT', '來源檔案已失效，請重新選取。');
  return input;
}
function trusted(event: IpcMainInvokeEvent): void {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new MediaError('INVALID_INPUT', '拒絕未授權的介面請求。');
  const url = event.senderFrame?.url ?? '';
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    if (new URL(url).origin !== new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).origin) throw new MediaError('INVALID_INPUT', '拒絕非預期來源。');
  } else if (!url.startsWith('file:') || fileURLToPath(url) !== join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)) {
    throw new MediaError('INVALID_INPUT', '拒絕非預期來源。');
  }
}
function handle(channel: string, action: (...args: unknown[]) => Promise<unknown>) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => result(async () => { trusted(event); return action(...args); }));
}
async function importInput(path: unknown): Promise<MediaInfo> {
  if (selectingInput || jobs?.active) throw new MediaError('BUSY', '目前正在處理檔案，請等待作業結束。');
  selectingInput = true;
  try {
    const { ffprobe } = requireEngine();
    const input = await readInput(path); const media = await probe(ffprobe, input.path);
    await validateInput(input);
    inputs.clear(); targets.clear(); inputs.set(media.id, { input, media });
    return media;
  } finally { selectingInput = false; }
}
function registerIPC() {
  handle(CHANNELS.state, async () => ({ engine: { ready: !!engine, message: engineMessage }, presets: engine?.presets ?? [], settings, job: jobs?.current }));
  handle(CHANNELS.input, async () => {
    requireEngine();
    if (jobs?.active || selectingInput) throw new MediaError('BUSY', '目前正在處理檔案。');
    const choice = await dialog.showOpenDialog(window!, { title: '選擇影音檔案', properties: ['openFile'] });
    return choice.canceled || !choice.filePaths[0] ? null : importInput(choice.filePaths[0]);
  });
  handle(CHANNELS.drop, path => importInput(path));
  handle(CHANNELS.output, async (id, presetId) => {
    if (selectingOutput || jobs?.active) throw new MediaError('BUSY', '目前正在處理輸出位置。');
    selectingOutput = true;
    try {
      const { input, media } = inputById(id); const preset = getPreset(identifier(presetId), requireEngine().presets);
      if (!compatible(media, preset)) throw new MediaError('UNSUPPORTED_PRESET', '來源檔案與此輸出格式不相容。');
      const name = `${basename(input.path, extname(input.path))}-converted.${preset.extension}`;
      const choice = await dialog.showSaveDialog(window!, { title: '選擇輸出檔案', defaultPath: join(settings.outputDirectory ?? dirname(input.path), name), filters: [{ name: preset.label, extensions: [preset.extension] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
      if (choice.canceled || !choice.filePath) return null;
      const target = await targetFile(choice.filePath, input, preset.extension); const outputId = randomUUID();
      targets.clear(); targets.set(outputId, { target, inputId: media.id, presetId: preset.id });
      const output: OutputTarget = { id: outputId, name: basename(target.path), displayPath: target.path };
      return output;
    } finally { selectingOutput = false; }
  });
  handle(CHANNELS.start, async raw => {
    const request = conversionRequest(raw); const { input, media } = inputById(request.inputId);
    const target = targets.get(request.outputTargetId); const preset = getPreset(request.presetId, requireEngine().presets);
    if (!target || target.inputId !== request.inputId || target.presetId !== request.presetId) throw new MediaError('INVALID_INPUT', '請重新選擇輸出位置。');
    if (jobs!.active) throw new MediaError('BUSY', '目前已有轉檔工作。');
    await validateInput(input);
    let overwrite = false;
    if (target.target.existing) {
      const choice = await dialog.showMessageBox(window!, { type: 'warning', title: '確認覆寫', message: `覆寫「${basename(target.target.path)}」？`, detail: '原有輸出檔會在轉檔成功後被取代。', buttons: ['取消', '覆寫'], defaultId: 0, cancelId: 0 });
      if (choice.response !== 1) throw new MediaError('OUTPUT_CONFLICT', '尚未確認覆寫，請選擇其他輸出檔名。');
      overwrite = true;
    }
    const job = jobs!.start({ input, media, target: target.target, preset, quality: request.quality, overwrite });
    targets.delete(request.outputTargetId);
    settings = { schemaVersion: 1, presetId: preset.id, quality: request.quality, outputDirectory: dirname(target.target.path) };
    void settingsStore.write(settings).catch(() => undefined);
    return job;
  });
  handle(CHANNELS.cancel, async id => { jobs?.cancel(identifier(id)); });
  handle(CHANNELS.reveal, async id => {
    const job = jobs?.current;
    if (!job || job.id !== identifier(id) || job.state !== 'succeeded' || !job.outputPath) throw new MediaError('INVALID_INPUT', '沒有可顯示的完成檔案。');
    shell.showItemInFolder(job.outputPath);
  });
}
async function createWindow() {
  window = new BrowserWindow({ width: 1120, height: 800, minWidth: 820, minHeight: 660,
    title: 'MediaWeave', backgroundColor: '#101417', titleBarStyle: 'hiddenInset',
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);
  window.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    const connect = MAIN_WINDOW_VITE_DEV_SERVER_URL ? ` 'self' ${new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).origin.replace(/^http/, 'ws')}` : " 'none'";
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src${connect}; object-src 'none'; base-uri 'none'; form-action 'none'`] } });
  });
  window.on('closed', () => { window = undefined; });
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) await window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  else await window.loadFile(join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
}
app.whenReady().then(async () => {
  settingsStore = new SettingsStore(join(app.getPath('userData'), 'settings.json')); settings = await settingsStore.read();
  const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
  try {
    engine = await loadEngine(join(root, app.isPackaged ? 'bin' : 'resources/bin', 'darwin-arm64'), app.isPackaged ? join(root, '../..') : undefined);
    engineMessage = engine.version;
    const logs = new DiagnosticLog(join(app.getPath('userData'), 'logs'));
    jobs = new JobManager({ ...engine, update: job => { if (window && !window.isDestroyed()) window.webContents.send(CHANNELS.update, job); }, log: (id, text, paths) => logs.save(id, text, paths) });
  } catch (error) { engineMessage = (error as Error).message; }
  registerIPC(); await createWindow();
  app.on('activate', () => { if (!window) void createWindow(); });
}).catch(error => { console.error(error); app.quit(); });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  if (!quitting && (jobs?.active || hasActiveCaptures())) {
    event.preventDefault(); quitting = true;
    // Job output verification may itself be probing; drain it before exiting.
    void Promise.all([jobs?.shutdown(), shutdownCaptures()]).finally(() => app.quit());
  }
});
