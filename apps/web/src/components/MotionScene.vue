<script setup lang="ts">
import { ref } from 'vue';
import { Sparkles, Pause, Play } from 'lucide-vue-next';
import { usePreferences } from '../state';
import StickerArt from './StickerArt.vue';
const preferences = usePreferences();
const rotation = ref('rotateX(-8deg) rotateY(-12deg)');
function tilt(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || !preferences.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  rotation.value = `rotateX(${8 - (event.clientY - box.top) / box.height * 16}deg) rotateY(${(event.clientX - box.left) / box.width * 20 - 10}deg)`;
}
</script>
<template>
  <section class="motion-section page-width" aria-label="Express yourself with stickers">
    <div class="motion-copy"><span class="eyebrow"><Sparkles :size="14" /> LESS TYPING. MORE FEELING.</span><h2>Big mood.<br /><em>Little sticker.</em></h2><p>A “hehe,” a happy dance, a hug from afar. Type your mood and your sticker finds you.</p><RouterLink to="/app" class="quiet-link">Try it in a chat ↗</RouterLink><button type="button" class="motion-control" @click="preferences.motion = !preferences.motion" :aria-pressed="preferences.motion"><Pause v-if="preferences.motion" :size="14" /><Play v-else :size="14" />{{ preferences.motion ? 'Pause 3D motion' : 'Enable 3D motion' }}</button></div>
    <div class="motion-stage" @pointermove="tilt" @pointerleave="rotation = 'rotateX(-8deg) rotateY(-12deg)'">
      <div class="scene-rotator" :style="{ transform: rotation }">
        <div class="scene-ring" aria-hidden="true"></div>
        <div class="scene-cube" aria-hidden="true"><i v-for="face in 6" :key="face" :class="`cube-face face-${face}`"><span>✦</span></i></div>
        <div class="scene-sticker scene-one"><StickerArt id="hehe" /></div>
        <div class="scene-sticker scene-two"><StickerArt id="love" /></div>
        <div class="scene-sticker scene-three"><StickerArt id="cool" /></div>
        <span class="scene-tag" aria-hidden="true">a whole mood ✦</span>
      </div>
    </div>
  </section>
</template>
