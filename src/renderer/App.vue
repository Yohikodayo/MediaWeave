<script setup lang="ts">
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
function unwrap<T>(response: Result<T>): T {
  if (!response.ok) throw new Error(response.error.message);
  return response.value;
}
async function operation(action: () => Promise<void>) {
  working.value = true; error.value = '';
  try { await action(); } catch (cause) { error.value = cause instanceof Error ? cause.message : '無法完成操作。'; }
  finally { working.value = false; }
}
function acceptMedia(value: MediaInfo | null) {
  if (!value) return;
  media.value = value; output.value = undefined; job.value = undefined;
  if (!presets.value.some(p => p.id === presetId.value)) presetId.value = presets.value[0]?.id ?? '';
}
function chooseInput() { if (!disabled.value) void operation(async () => acceptMedia(unwrap(await api.selectInput()))); }
async function drop(event: DragEvent) {
  hovering.value = false;
  if (disabled.value) return;
  const files = event.dataTransfer?.files;
  if (!files || files.length !== 1) { error.value = '每次請拖入一個影音檔案。'; return; }
  await operation(async () => acceptMedia(unwrap(await api.importDroppedFile(files[0]))));
}
function chooseOutput() {
  if (!media.value || disabled.value) return;
  void operation(async () => { output.value = unwrap(await api.selectOutput(media.value!.id, presetId.value)) ?? output.value; });
}
async function start() {
  if (!media.value || !output.value || disabled.value) return;
  await operation(async () => {
    const started = unwrap(await api.startConversion({ inputId: media.value!.id, outputTargetId: output.value!.id, presetId: presetId.value, quality: quality.value }));
    // Updates may arrive before the invoke response. Do not regress an active or finished job to queued.
    if (job.value?.id !== started.id) job.value = started;
    output.value = undefined;
  });
}
function cancel() { if (job.value) void operation(async () => { unwrap(await api.cancelConversion(job.value!.id)); }); }
function reveal() { if (job.value) void operation(async () => { unwrap(await api.revealOutput(job.value!.id)); }); }
function duration(seconds?: number): string {
  if (seconds === undefined) return '未知時長';
  return `${Math.floor(seconds / 3600).toString().padStart(2, '0')}:${Math.floor(seconds / 60 % 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}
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
