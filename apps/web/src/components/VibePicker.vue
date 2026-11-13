<script setup lang="ts">
import { Sun, CloudRain, Snowflake, CircleOff } from 'lucide-vue-next';
import { usePreferences, vibeThemes } from '../state';
const preferences = usePreferences();
const icons = { none: CircleOff, summer: Sun, rain: CloudRain, snow: Snowflake };
const labels = { none: 'Clear', summer: 'Summer', rain: 'Rainy', snow: 'Snow' };
</script>
<template>
  <div class="vibe-picker" role="group" aria-label="Weather vibe">
    <button v-for="vibe in vibeThemes" :key="vibe" type="button" :aria-label="`${labels[vibe]} vibe`" :aria-pressed="preferences.vibe === vibe" @click="preferences.vibe = vibe"><component :is="icons[vibe]" :size="15" /><span>{{ labels[vibe] }}</span></button>
  </div>
</template>
