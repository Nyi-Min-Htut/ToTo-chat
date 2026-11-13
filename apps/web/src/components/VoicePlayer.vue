<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import { Play, RotateCcw } from 'lucide-vue-next';
import { refreshSession } from '../api';
const props = defineProps<{ messageId: string }>();
const url = ref(''), loading = ref(false), error = ref('');
let disposed = false;
const controller = new AbortController();
async function load() {
  if (loading.value) return;
  loading.value = true; error.value = '';
  try {
    const request = () => fetch(`/api/messages/${props.messageId}/voice`, { credentials: 'include', signal: controller.signal, cache: 'no-store' });
    let response = await request();
    if (response.status === 401 && await refreshSession()) response = await request();
    if (!response.ok) throw new Error('Could not load recording. Try again.');
    const blob = await response.blob();
    if (!disposed) url.value = URL.createObjectURL(blob);
  } catch (cause) { if (!disposed) error.value = (cause as Error).message; }
  finally { loading.value = false; }
}
onUnmounted(() => { disposed = true; controller.abort(); if (url.value) URL.revokeObjectURL(url.value); });
</script>
<template>
  <div class="voice-player">
    <audio v-if="url" :src="url" controls preload="metadata" aria-label="Voice message" />
    <button v-else class="voice-load" :disabled="loading" @click="load"><RotateCcw v-if="loading" :size="18" class="spin" /><Play v-else :size="18" />{{ loading ? 'Loading voice…' : 'Load voice message' }}</button>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
