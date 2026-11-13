<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import { Mic, Square, Trash2, Send, RotateCcw } from 'lucide-vue-next';
import { api } from '../api';
import { messageResponseSchema, type Message } from '@chat/contracts';
const props = defineProps<{ conversationId: string }>();
const emit = defineEmits<{ sent: [message: Message]; error: [message: string] }>();
const recording = ref(false), requesting = ref(false), sending = ref(false), seconds = ref(0);
const preview = ref(''), clip = ref<Blob>();
let recorder: MediaRecorder | undefined, stream: MediaStream | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false, cancelled = false;
let clientMessageId = '';
function release() { clearInterval(timer); stream?.getTracks().forEach(track => track.stop()); stream = undefined; recording.value = false; }
function discard() {
  cancelled = true;
  if (recorder?.state === 'recording') recorder.stop();
  release();
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = ''; clip.value = undefined;
}
async function start() {
  if (requesting.value || sending.value) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    emit('error', 'Voice recording needs a supported browser on localhost or HTTPS.'); return;
  }
  requesting.value = true;
  try {
    const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (disposed) { acquired.getTracks().forEach(track => track.stop()); return; }
    stream = acquired;
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('This browser does not support a compatible recording format.');
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
    const chunks: Blob[] = [];
    cancelled = false; seconds.value = 0;
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      release();
      if (cancelled || disposed) return;
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || blob.size > 2 * 1024 * 1024) { emit('error', 'Recording is empty or larger than 2 MB. Please record again.'); return; }
      clip.value = blob; preview.value = URL.createObjectURL(blob); clientMessageId = crypto.randomUUID();
    };
    recorder.onerror = () => { discard(); emit('error', 'Recording failed. Please try again.'); };
    recorder.start(); recording.value = true;
    timer = setInterval(() => { seconds.value++; if (seconds.value >= 60) recorder?.stop(); }, 1000);
  } catch (error) {
    release();
    emit('error', error instanceof DOMException && error.name === 'NotAllowedError' ? 'Microphone access was denied. Allow it in your browser settings to record.' : error instanceof Error ? error.message : 'Could not access the microphone.');
  } finally { requesting.value = false; }
}
async function send() {
  if (!clip.value || sending.value) return;
  sending.value = true;
  try {
    const message = await api(`/conversations/${props.conversationId}/voice?clientMessageId=${clientMessageId}`, {
      method: 'POST', body: clip.value, headers: { 'Content-Type': clip.value.type },
    }, messageResponseSchema);
    if (!disposed) { emit('sent', message); discard(); }
  } catch (error) { if (!disposed) emit('error', `${(error as Error).message} Your recording is kept here so you can retry.`); }
  finally { sending.value = false; }
}
onUnmounted(() => { disposed = true; discard(); });
</script>
<template>
  <div class="voice-tools" :class="{ expanded: recording || preview }">
    <template v-if="recording">
      <span class="recording-status" role="status"><i></i> Recording {{ seconds }}s / 60s</span>
      <button type="button" class="icon-button" aria-label="Cancel recording" @click="discard"><Trash2 :size="18" /></button>
      <button type="button" class="icon-button" aria-label="Stop recording and preview" @click="recorder?.stop()"><Square :size="18" /></button>
    </template>
    <template v-else-if="preview">
      <audio :src="preview" controls preload="metadata" aria-label="Preview your voice message" />
      <button type="button" class="icon-button" :disabled="sending" aria-label="Discard recording" @click="discard"><Trash2 :size="18" /></button>
      <button type="button" class="icon-button" :disabled="sending" aria-label="Send voice message" @click="send"><RotateCcw v-if="sending" :size="18" class="spin" /><Send v-else :size="18" /></button>
    </template>
    <button v-else type="button" class="icon-button" :disabled="requesting" aria-label="Record a voice message" title="Record a voice message" @click="start"><Mic :size="19" /></button>
  </div>
</template>
