<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { usePreferences } from '../state';
const preferences = usePreferences();
const visible = ref(true);
const particles = Array.from({ length: 32 }, (_, index) => ({ left: `${(index * 37 + 3) % 100}%`, delay: `${-((index * 1.7) % 12)}s`, duration: `${5 + index % 4}s`, start: `${(index * 29 + 7) % 100}dvh`, drift: `${index % 2 ? 60 : -60}px` }));
function visibility() { visible.value = !document.hidden; }
onMounted(() => { visibility(); document.addEventListener('visibilitychange', visibility); });
onUnmounted(() => document.removeEventListener('visibilitychange', visibility));
</script>
<template>
  <div v-if="preferences.vibe !== 'none' && preferences.motion && visible" :class="['weather-layer', `weather-${preferences.vibe}`]" aria-hidden="true">
    <div v-if="preferences.vibe === 'summer'" class="weather-sun"><span></span><i v-for="index in 12" :key="index" :style="{ '--ray': index }"></i></div>
    <template v-else><i v-for="(particle, index) in particles" :key="index" class="weather-particle" :style="{ left: particle.left, '--delay': particle.delay, '--duration': particle.duration, '--drift': particle.drift, '--start': particle.start }"></i></template>
  </div>
</template>
