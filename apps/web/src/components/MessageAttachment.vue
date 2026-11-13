<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, File, RotateCcw } from 'lucide-vue-next';
import { api, refreshSession } from '../api';
import { userResponseSchema } from '@chat/contracts';
import { fileSize } from '../uploads';
const props = defineProps<{ messageId: string; attachment: { name: string; mimeType: string; size: number } }>();
const generation = ref(0), failed = ref(false), saving = ref(false), error = ref('');
const preview = computed(() => `/api/messages/${props.messageId}/file?inline=1&v=${generation.value}`);
async function retry() { await refreshSession(); generation.value++; failed.value = false; }
async function save() {
  if (saving.value) return;
  saving.value = true; error.value = '';
  try {
    await api('/auth/me', {}, userResponseSchema);
    const link = document.createElement('a'); link.href = `/api/messages/${props.messageId}/file`; link.download = props.attachment.name;
    document.body.append(link); link.click(); link.remove();
  } catch (cause) { error.value = (cause as Error).message; }
  finally { saving.value = false; }
}
</script>
<template>
  <div class="message-attachment">
    <img v-if="attachment.mimeType.startsWith('image/') && !failed" :src="preview" :alt="attachment.name" loading="lazy" @error="failed = true" />
    <video v-else-if="attachment.mimeType.startsWith('video/') && !failed" :src="preview" controls playsinline preload="none" :aria-label="attachment.name" @error="failed = true"></video>
    <button v-if="failed" type="button" class="attachment-retry" @click="retry"><RotateCcw :size="15" /> Reload preview</button>
    <div class="attachment-details"><File :size="20" /><div><strong>{{ attachment.name }}</strong><span>{{ fileSize(attachment.size) }}</span></div><button type="button" class="icon-button" :disabled="saving" :aria-label="`Save ${attachment.name} to this device`" @click="save"><Download :size="19" /></button></div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
