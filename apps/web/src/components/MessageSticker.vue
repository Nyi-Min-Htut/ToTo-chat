<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import type { Sticker } from '@chat/contracts';
import StickerArt from './StickerArt.vue';
import { giphyKey, loadGiphy, type GiphySticker } from '../giphy';
const props = defineProps<{ sticker: Sticker }>();
const image = ref<GiphySticker>();
const failed = ref(false), container = ref<HTMLElement>();
const controller = new AbortController();
let observer: IntersectionObserver | undefined;
async function load() {
  try { image.value = await loadGiphy(props.sticker.id, controller.signal); } catch { if (!controller.signal.aborted) failed.value = true; }
}
onMounted(() => {
  if (props.sticker.provider !== 'giphy' || !giphyKey) return;
  if (!container.value || typeof IntersectionObserver === 'undefined') { void load(); return; }
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); void load(); }
  }, { rootMargin: '100px' });
  observer.observe(container.value);
});
onUnmounted(() => { observer?.disconnect(); controller.abort(); });
</script>
<template>
  <StickerArt v-if="sticker.provider === 'gather'" :id="sticker.id" />
  <div v-else ref="container" class="sent-giphy">
    <picture v-if="image && !failed"><source media="(prefers-reduced-motion: reduce)" :srcset="image.still" /><img :src="image.url" :alt="image.title" loading="lazy" referrerpolicy="no-referrer" @error="failed = true" /></picture>
    <p v-else>{{ failed || !giphyKey ? 'Sticker preview unavailable' : 'Loading sticker…' }}</p>
    <a :href="`https://giphy.com/gifs/${sticker.id}`" target="_blank" rel="noopener noreferrer">Powered By GIPHY ↗</a>
  </div>
</template>
