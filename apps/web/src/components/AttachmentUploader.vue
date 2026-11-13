<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import { Paperclip, ImagePlus, Pause, RotateCcw, X, File } from 'lucide-vue-next';
import { api } from '../api';
import { fileSize, uploadFile, MAX_UPLOAD_SIZE } from '../uploads';
import type { Message } from '@chat/contracts';
const props = defineProps<{ conversationId: string }>();
const emit = defineEmits<{ sent: [message: Message]; error: [message: string] }>();
type Job = { id: string; file: globalThis.File; done: number; status: string; error: string; controller?: AbortController; uploadId?: string };
const jobs = ref<Job[]>([]), files = ref<HTMLInputElement>(), media = ref<HTMLInputElement>();
let running = false, disposed = false;
function addFiles(selected: globalThis.File[]) {
  if (jobs.value.length + selected.length > 5) { emit('error', 'Send up to five files at a time.'); return; }
  for (const file of selected) {
    if (!file.size || file.size > MAX_UPLOAD_SIZE) { emit('error', `${file.name}: choose a nonempty file up to 100 MB.`); continue; }
    jobs.value.push({ id: crypto.randomUUID(), file, done: 0, status: 'Queued', error: '' });
  }
  void run();
}
async function run() {
  if (running || disposed) return;
  running = true;
  try {
    for (const job of jobs.value) {
      if (job.status !== 'Queued' || disposed) continue;
      const controller = new AbortController(); job.controller = controller; job.error = ''; job.status = 'Uploading';
      try {
        const result = await uploadFile(props.conversationId, job.file, job.id, controller.signal, (done, stage) => { job.done = done; job.status = stage; }, id => { job.uploadId = id; });
        if (!disposed) { emit('sent', result); jobs.value = jobs.value.filter(item => item.id !== job.id); }
      } catch (error) {
        job.status = controller.signal.aborted ? 'Paused' : 'Retry';
        job.error = controller.signal.aborted ? '' : (error as Error).message;
      } finally { job.controller = undefined; }
    }
  } finally { running = false; if (!disposed && jobs.value.some(job => job.status === 'Queued')) void run(); }
}
function retry(job: Job) { job.status = 'Queued'; job.error = ''; void run(); }
function remove(job: Job) {
  job.controller?.abort(); jobs.value = jobs.value.filter(item => item.id !== job.id);
  if (job.uploadId) void api(`/uploads/${job.uploadId}`, { method: 'DELETE' }).catch(() => emit('error', 'Transfer removed locally. Temporary server chunks will be reclaimed after expiry.'));
}
function selected(event: Event) { const input = event.target as HTMLInputElement; addFiles(Array.from(input.files ?? [])); input.value = ''; }
defineExpose({ addFiles });
onUnmounted(() => { disposed = true; jobs.value.forEach(job => job.controller?.abort()); });
</script>
<template>
  <div class="attachment-tools">
    <input ref="files" type="file" multiple class="visually-hidden" aria-label="Select files" @change="selected" />
    <input ref="media" type="file" accept="image/*,video/*" multiple class="visually-hidden" aria-label="Select photos or videos" @change="selected" />
    <button type="button" class="icon-button" aria-label="Attach files" title="Files, up to 100 MB" @click="files?.click()"><Paperclip :size="19" /></button>
    <button type="button" class="icon-button" aria-label="Send photos or videos" title="Photos and videos" @click="media?.click()"><ImagePlus :size="19" /></button>
    <Teleport defer to="#upload-queue">
      <div v-if="jobs.length" class="upload-queue" aria-label="File transfers">
        <article v-for="job in jobs" :key="job.id" class="upload-job">
          <File :size="19" /><div><strong>{{ job.file.name }}</strong><span role="status">{{ job.status }} · {{ fileSize(job.done) }} / {{ fileSize(job.file.size) }}</span><progress :value="job.done" :max="job.file.size" :aria-label="`Upload progress for ${job.file.name}`"></progress><p v-if="job.error" role="alert">{{ job.error }}</p></div>
          <button v-if="job.status === 'Uploading'" type="button" class="icon-button" aria-label="Pause upload" @click="job.controller?.abort()"><Pause :size="17" /></button>
          <button v-if="job.status === 'Paused' || job.status === 'Retry'" type="button" class="icon-button" aria-label="Resume upload" @click="retry(job)"><RotateCcw :size="17" /></button>
          <button v-if="job.status !== 'Finishing'" type="button" class="icon-button" aria-label="Remove transfer from queue" @click="remove(job)"><X :size="17" /></button>
        </article>
      </div>
    </Teleport>
  </div>
</template>
