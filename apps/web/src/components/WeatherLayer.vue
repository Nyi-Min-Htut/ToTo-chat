<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { usePreferences } from '../state';
const preferences = usePreferences();
const visible = ref(true);
const particles = Array.from({ length: 12 }, (_, index) => ({ left: `${(index * 37 + 3) % 100}%`, delay: `${-((index * 1.7) % 12)}s`, duration: `${9 + index % 4}s`, start: `${(index * 29 + 7) % 100}dvh`, drift: `${index % 2 ? 25 : -25}px` }));
const rain = Array.from({ length: 6 }, (_, index) => ({
  left: `${index % 2 ? 99 - (index % 7) * 1.1 : 1 + (index % 7) * 1.1}%`,
  start: `${(index * 23 + 11) % 95}dvh`,
  delay: `${-(index * 1.3)}s`,
  duration: `${10 + index % 4}s`,
  size: `${8 + index % 3 * 3}px`,
}));
function visibility() { visible.value = !document.hidden; }
onMounted(() => { visibility(); document.addEventListener('visibilitychange', visibility); });
onUnmounted(() => document.removeEventListener('visibilitychange', visibility));
</script>
<template>
  <div v-if="preferences.vibe !== 'none' && preferences.motion && visible" :class="['weather-layer', `weather-${preferences.vibe}`]" aria-hidden="true">
    <template v-if="preferences.vibe === 'summer'">
      <div class="summer-light"></div>
      <div class="weather-sun"><span></span><i></i></div>
    </template>
    <template v-else-if="preferences.vibe === 'rain'">
      <div class="rain-haze"></div>
      <i v-for="(drop, index) in rain" :key="index" class="weather-particle rain-drop" :style="{ left: drop.left, '--start': drop.start, '--delay': drop.delay, '--duration': drop.duration, '--drop-size': drop.size }"></i>
    </template>
    <template v-else><i v-for="(particle, index) in particles" :key="index" class="weather-particle" :style="{ left: particle.left, '--delay': particle.delay, '--duration': particle.duration, '--drift': particle.drift, '--start': particle.start }"></i></template>
  </div>
</template>
