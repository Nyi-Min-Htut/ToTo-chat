<script setup lang="ts">
import { colorThemes, usePreferences } from '../state';
const preferences = usePreferences();
</script>
<template>
  <div class="theme-picker" role="group" aria-label="Conversation color theme">
    <button v-for="color in colorThemes" :key="color" :class="['theme-swatch', color]"
      :aria-label="`${color} color theme`" :aria-pressed="preferences.color === color"
      :title="`${color[0]!.toUpperCase()}${color.slice(1)}`" @click="preferences.color = color">
      <span v-if="preferences.color === color">✓</span>
    </button>
  </div>
</template>
