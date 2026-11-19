<script setup lang="ts">
import { computed } from "vue";
import { ChevronDown, Moon, Sun } from "lucide-vue-next";
import { colorThemes, usePreferences } from "../state";

const preferences = usePreferences();
const modes = ["Light", "Dark"] as const;
const palettes = colorThemes.map(value => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));
const selection = computed({
  get: () => `${preferences.dark ? "Dark" : "Light"}:${preferences.color}`,
  set(value: string) {
    const palette = palettes.find(palette => modes.some(mode => value === `${mode}:${palette.value}`));
    if (!palette) return;
    preferences.color = palette.value;
    preferences.dark = value.startsWith("Dark:");
  },
});
</script>

<template>
  <label class="appearance-picker">
    <component :is="preferences.dark ? Moon : Sun" :size="17" aria-hidden="true" />
    <select v-model="selection" aria-label="Theme">
      <optgroup v-for="mode in modes" :key="mode" :label="mode">
        <option v-for="palette in palettes" :key="palette.value" :value="`${mode}:${palette.value}`">
          {{ palette.label }} · {{ mode }}
        </option>
      </optgroup>
    </select>
    <ChevronDown :size="15" aria-hidden="true" />
  </label>
</template>

<style scoped>
.appearance-picker {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
  color: var(--text);
}

.appearance-picker select {
  appearance: none;
  width: 100%;
  min-height: 44px;
  padding: 0 34px 0 37px;
  border: 1px solid var(--line);
  border-radius: 24px;
  background: var(--surface);
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: 14px;
}

.appearance-picker select:hover {
  background: var(--soft);
}

.appearance-picker select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.appearance-picker svg {
  position: absolute;
  inset-inline-start: 12px;
  pointer-events: none;
}

.appearance-picker svg:last-child {
  inset-inline: auto 12px;
}

:global(.dark) .appearance-picker select {
  color-scheme: dark;
}

@media (max-width: 620px) {
  .appearance-picker select {
    font-size: 16px;
  }
}
</style>
