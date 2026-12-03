<script setup lang="ts">
/**
 * @file 管理單檔轉換介面的選檔、設定、工作訂閱與操作狀態。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { AppState, ConversionJob, MediaInfo, OutputTarget, Quality, Result } from '../shared/types.ts';

const api = window.mediaweave;
const state = ref<AppState>();
const media = ref<MediaInfo>();
const output = ref<OutputTarget>();
const presetId = ref('mp4');
const quality = ref<Quality>('balanced');
const job = ref<ConversionJob>();
const error = ref('');
const working = ref(false);
const hovering = ref(false);
const active = computed(() => !!job.value && ['queued', 'running', 'cancelling'].includes(job.value.state));
const disabled = computed(() => active.value || working.value || !state.value?.engine.ready);
const presets = computed(() => (state.value?.presets ?? []).filter(p => media.value?.streams.some(s => s.type === p.kind)));
const video = computed(() => media.value?.streams.find(s => s.type === 'video'));
const audio = computed(() => media.value?.streams.filter(s => s.type === 'audio') ?? []);
const lossless = computed(() => ['wav', 'flac'].includes(presetId.value));
const labels = { queued: '準備轉檔', running: '轉檔中', cancelling: '正在取消', cancelled: '已取消', succeeded: '轉檔完成', failed: '轉檔失敗' };
let unsubscribe: (() => void) | undefined;
/**
 * 取出 IPC 成功結果，或將結構化錯誤轉為介面可捕捉的例外。
 * @param response preload 回傳的操作結果。
 * @returns 成功分支的資料。
 * @throws {Error} 失敗分支中的使用者錯誤訊息。
 */
function unwrap<T>(response: Result<T>): T {
  if (!response.ok) throw new Error(response.error.message);
  return response.value;
}
/**
 * 統一設定介面忙碌狀態，捕捉操作錯誤並在結束後解除鎖定。
 * @param action 本次要執行的非同步介面操作。
 * @returns 操作處理完畢後結束；錯誤會寫入介面狀態。
 */
async function operation(action: () => Promise<void>) {
  working.value = true; error.value = '';
  try { await action(); } catch (cause) { error.value = cause instanceof Error ? cause.message : '無法完成操作。'; }
  finally { working.value = false; }
}
/**
 * 套用選檔結果，清除舊輸出與工作狀態，並確認預設仍相容。
 * @param value 新的媒體資訊；取消選檔時為 null 並保留原狀。
 */
function acceptMedia(value: MediaInfo | null) {
  if (!value) return;
  media.value = value; output.value = undefined; job.value = undefined;
  if (!presets.value.some(p => p.id === presetId.value)) presetId.value = presets.value[0]?.id ?? '';
}
/**
 * 介面可操作時開啟原生選檔視窗，再套用成功匯入的媒體。
 */
function chooseInput() { if (!disabled.value) void operation(async () => acceptMedia(unwrap(await api.selectInput()))); }
/**
 * 處理單檔拖放，經由 preload 取得檔案參照並交給主程序驗證。
 * @param event 來源區域的拖放事件。
 * @returns 匯入或錯誤訊息處理完成後結束。
 */
async function drop(event: DragEvent) {
  hovering.value = false;
  if (disabled.value) return;
  const files = event.dataTransfer?.files;
  if (!files || files.length !== 1) { error.value = '每次請拖入一個影音檔案。'; return; }
  await operation(async () => acceptMedia(unwrap(await api.importDroppedFile(files[0]))));
}
/**
 * 依目前來源及預設開啟儲存對話框；使用者取消時保留原目標。
 */
function chooseOutput() {
  if (!media.value || disabled.value) return;
  void operation(async () => { output.value = unwrap(await api.selectOutput(media.value!.id, presetId.value)) ?? output.value; });
}
/**
 * 提交目前來源、目標與品質，接收工作快照並清除已使用的輸出參照。
 * 若狀態事件先於 IPC 回應抵達，不將較新的狀態退回 queued。
 * @returns 請求處理完成後結束，實際轉檔進度由訂閱事件更新。
 */
async function start() {
  if (!media.value || !output.value || disabled.value) return;
  await operation(async () => {
    const started = unwrap(await api.startConversion({ inputId: media.value!.id, outputTargetId: output.value!.id, presetId: presetId.value, quality: quality.value }));
    // Updates may arrive before the invoke response. Do not regress an active or finished job to queued.
    if (job.value?.id !== started.id) job.value = started;
    output.value = undefined;
  });
}
/**
 * 將目前工作的取消要求交給主程序，等待後續事件更新狀態。
 */
function cancel() { if (job.value) void operation(async () => { unwrap(await api.cancelConversion(job.value!.id)); }); }
/**
 * 請求主程序在 Finder 中顯示目前工作產生的檔案。
 */
function reveal() { if (job.value) void operation(async () => { unwrap(await api.revealOutput(job.value!.id)); }); }
/**
 * 將秒數格式化為時、分、秒，無時長資訊時回傳提示文字。
 * @param seconds 可選的媒體時長，單位為秒。
 * @returns HH:mm:ss 格式或「未知時長」。
 */
function duration(seconds?: number): string {
  if (seconds === undefined) return '未知時長';
  return `${Math.floor(seconds / 3600).toString().padStart(2, '0')}:${Math.floor(seconds / 60 % 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}
/**
 * 以十進位容量單位格式化檔案大小，保留一位或兩位小數。
 * @param bytes 檔案大小，單位為位元組。
 * @returns MB 或 GB 的顯示文字。
 */
function size(bytes: number): string { return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`; }
onMounted(() => {
  if (!api) { error.value = '請使用 npm run dev 啟動桌面應用程式。'; return; }
  unsubscribe = api.onJobUpdate(value => { job.value = value; });
  void operation(async () => {
    state.value = unwrap(await api.getState()); presetId.value = state.value.settings.presetId;
    quality.value = state.value.settings.quality;
    if (!job.value) job.value = state.value.job;
  });
});
onUnmounted(() => unsubscribe?.());
</script>

<template>
  <div class="app-shell" @dragover.prevent @drop.prevent>
    <header class="titlebar"><span class="wordmark">MediaWeave<span class="brand-dot">●</span></span><span class="local-badge">本機處理 · 離線轉檔</span></header>
    <main>
      <div class="heading"><div><p class="eyebrow">VIDEO & AUDIO CONVERTER</p><h1>轉換格式，保留創作。</h1><p class="intro">影片轉檔、音訊轉換與音軌擷取，在這裡完成。</p></div><span class="version">01 / CONVERT</span></div>

      <div v-if="state && !state.engine.ready" class="notice" role="alert">{{ state.engine.message }}</div>
      <div v-if="error" class="notice" role="alert">{{ error }}</div>

      <section class="source-panel" :class="{ hovering, loaded: media }" @dragenter.prevent="hovering = !disabled" @dragleave.prevent="hovering = false" @dragover.prevent @drop.prevent.stop="drop">
        <div class="section-label"><span class="step">01</span> 來源檔案 <span v-if="media" class="file-tag">{{ video ? 'VIDEO' : 'AUDIO' }}</span></div>
        <template v-if="!media">
          <div class="empty-source"><div class="media-symbol" aria-hidden="true">＋</div><h2>將影音檔案拖曳至此</h2><p>每次轉換一個檔案，來源檔案完整保留。</p><button class="secondary" :disabled="disabled" @click="chooseInput">選擇檔案</button></div>
        </template>
        <template v-else>
          <div class="file-heading"><div class="media-symbol small" aria-hidden="true">{{ video ? '▶' : '♫' }}</div><div class="file-title"><h2 :title="media.name">{{ media.name }}</h2><p>{{ size(media.size) }} <span class="separator">/</span> {{ media.container }}</p></div><button class="text-button" :disabled="disabled" @click="chooseInput">更換檔案</button></div>
          <dl class="metadata"><div><dt>時長</dt><dd>{{ duration(media.duration) }}</dd></div><div><dt>{{ video ? '解析度' : '音訊取樣率' }}</dt><dd>{{ video ? `${video.width ?? '—'} × ${video.height ?? '—'}` : `${audio[0]?.sampleRate ?? '—'} Hz` }}</dd></div><div><dt>編碼</dt><dd>{{ video?.codec ?? audio[0]?.codec ?? '—' }}</dd></div><div><dt>音軌</dt><dd>{{ audio.length }}<span v-if="audio[0]"> · {{ audio[0].codec }} / {{ audio[0].channels ?? '—' }} ch</span></dd></div></dl>
        </template>
      </section>

      <section class="settings-panel">
        <div class="section-label"><span class="step">02</span> 輸出設定</div>
        <div class="settings-grid"><label>輸出格式<select v-model="presetId" :disabled="disabled || !media" @change="output = undefined"><option v-if="!media" value="mp4">先選擇來源檔案</option><option v-for="preset in presets" :key="preset.id" :value="preset.id">{{ preset.label }}</option></select></label><label>品質<select v-model="quality" :disabled="disabled || !media || lossless"><option value="compact">精簡 · 較小檔案</option><option value="balanced">平衡 · 標準品質</option><option value="high">高品質 · 較大檔案</option></select></label></div>
        <p v-if="lossless" class="field-note">{{ presetId === 'wav' ? '以 PCM 16-bit 輸出，不套用壓縮品質選項。' : '以無損 FLAC 輸出，不套用壓縮品質選項。' }} 不會還原來源已損失的資訊。</p>
        <label class="output-label">儲存位置</label><div class="output-path"><span :class="{ placeholder: !output }" :title="output?.displayPath">{{ output?.displayPath ?? '選擇檔名與儲存位置' }}</span><button class="secondary compact" :disabled="disabled || !media || !presets.length" @click="chooseOutput">選擇位置</button></div>
        <p class="field-note">影片保留第一條音軌；音訊轉換擷取第一條音軌。輸出移除中繼資料與章節。</p>
      </section>

      <section v-if="job" class="job-panel" aria-live="polite"><div class="job-heading"><strong>{{ labels[job.state] }}</strong><span>{{ job.progress !== undefined ? `${Math.floor(job.progress)}%` : active ? '處理中…' : '' }}</span></div><progress v-if="active || job.state === 'succeeded'" :value="job.progress" max="100" :aria-label="labels[job.state]"></progress><p class="job-name">{{ job.outputName }}</p><p v-if="job.error" class="job-error">{{ job.error.message }}</p><p v-if="job.error?.recoveryPath" class="recovery-path">保留位置：{{ job.error.recoveryPath }}</p><button v-if="job.state === 'succeeded'" class="text-button" @click="reveal">在 Finder 中顯示 ↗</button></section>

      <footer class="actions"><span>媒體不離開這台 Mac</span><button v-if="active" class="secondary" :disabled="working || job?.state === 'cancelling'" @click="cancel">{{ job?.state === 'cancelling' ? '正在取消…' : '取消轉檔' }}</button><button v-else class="primary" :disabled="disabled || !media || !output || !presets.length" @click="start">{{ working ? '處理中…' : '開始轉檔' }} <span aria-hidden="true">↗</span></button></footer>
    </main>
    <div class="bottom-bar"><span>MEDIAWEAVE</span><span :title="state?.engine.message">{{ state?.engine.ready ? '引擎就緒' : '引擎尚未就緒' }} <span class="status-dot" :class="{ ready: state?.engine.ready }">●</span></span></div>
  </div>
</template>
