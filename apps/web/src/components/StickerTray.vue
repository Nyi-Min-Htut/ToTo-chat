<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import { stickerCatalog, suggestStickers, type Sticker } from '@chat/contracts';
import { Search, X, Sparkles } from 'lucide-vue-next';
import StickerArt from './StickerArt.vue';
import { giphyKey, searchGiphy, type GiphySticker } from '../giphy';
const props = defineProps<{ text: string; open: boolean; disabled?: boolean }>();
const emit = defineEmits<{ select: [sticker: Sticker]; close: [] }>();
const category = ref('all'), filter = ref(''), online = ref(false);
const results = ref<GiphySticker[]>([]), loading = ref(false), error = ref('');
const suggested = computed(() => suggestStickers(props.text));
const keyword = computed(() => {
  const words = props.text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(-5) ?? [];
  return [...words].reverse().find(word => stickerCatalog.some(item => item.words.includes(word))) ?? '';
});
const visible = computed(() => props.open ? stickerCatalog.filter(item => (category.value === 'all' || item.category === category.value) && item.label.toLowerCase().includes(filter.value.toLowerCase())) : suggested.value);
let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | undefined;
watch([keyword, online], ([word, enabled]) => {
  clearTimeout(timer); controller?.abort(); results.value = []; error.value = ''; loading.value = false;
  if (!enabled || !word || !giphyKey) return;
  const current = new AbortController(); controller = current;
  timer = setTimeout(async () => {
    loading.value = true;
    try { const items = await searchGiphy(word, current.signal); if (!current.signal.aborted) results.value = items; }
    catch (cause) { if (!current.signal.aborted) error.value = (cause as Error).message; }
    finally { if (!current.signal.aborted) loading.value = false; }
  }, 700);
});
onUnmounted(() => { clearTimeout(timer); controller?.abort(); });
</script>
<template>
  <Transition name="tray">
    <section v-if="open || suggested.length" class="sticker-tray" :class="{ expanded: open }" aria-label="Sticker suggestions">
      <header><span><Sparkles :size="14" />{{ open ? 'Your sticker shelf' : 'Say it with a sticker' }}</span><button v-if="open" type="button" class="icon-button" aria-label="Close stickers" @click="emit('close')"><X :size="17" /></button></header>
      <div v-if="open" class="sticker-filter"><Search :size="15" /><input v-model="filter" aria-label="Filter built-in stickers" placeholder="Find your mood" /></div>
      <div v-if="open" class="sticker-tabs" role="group" aria-label="Sticker category"><button v-for="tab in ['all', 'moods', 'love', 'daily']" :key="tab" type="button" :aria-pressed="category === tab" @click="category = tab">{{ tab }}</button></div>
      <div class="sticker-grid" :class="{ strip: !open }">
        <button v-for="item in visible" :key="item.id" type="button" :aria-label="`Send ${item.label} sticker`" :disabled="disabled" @click="emit('select', { provider: 'gather', id: item.id })"><StickerArt :id="item.id" compact /></button>
        <p v-if="!visible.length" class="sticker-empty">No matches. Try another mood.</p>
      </div>
      <template v-if="giphyKey">
        <label class="online-sticker-toggle"><input v-model="online" type="checkbox" />Online suggestions</label>
        <p v-if="online" class="sticker-privacy">Matching mood keywords are shared with GIPHY as you type.</p>
        <div v-if="online" class="giphy-tray" aria-label="GIPHY stickers">
          <p v-if="loading" role="status">Finding stickers…</p><p v-else-if="error" role="status">{{ error }}</p>
          <p v-else-if="!keyword">Type a mood, like hehe or love.</p><p v-else-if="!results.length">No online matches for this mood.</p>
          <div class="giphy-grid"><button v-for="item in results" :key="item.id" type="button" :aria-label="`Send ${item.title}`" :disabled="disabled" @click="emit('select', { provider: 'giphy', id: item.id })"><picture><source media="(prefers-reduced-motion: reduce)" :srcset="item.still" /><img :src="item.url" :alt="item.title" loading="lazy" referrerpolicy="no-referrer" /></picture></button></div>
          <a href="https://giphy.com" target="_blank" rel="noopener noreferrer" class="giphy-attribution">Powered By GIPHY</a>
        </div>
      </template>
    </section>
  </Transition>
</template>
