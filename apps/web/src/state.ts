import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
export const colorThemes = ['sage', 'ocean', 'rose', 'violet'] as const;
export const vibeThemes = ['none', 'summer', 'rain', 'snow'] as const;
export type VibeTheme = typeof vibeThemes[number];
export type ColorTheme = typeof colorThemes[number];
function saved(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function persist(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* Preferences remain usable when storage is disabled. */ } }
export const usePreferences = defineStore('preferences', () => {
  const storedVibe = saved('vibe');
  const vibe = ref<VibeTheme>(vibeThemes.includes(storedVibe as VibeTheme) ? storedVibe as VibeTheme : 'none');
  watch(vibe, value => { document.documentElement.dataset.vibe = value; persist('vibe', value); }, { immediate: true });
  const motion = ref(saved("motion") !== "off");
  watch(motion, value => { document.documentElement.classList.toggle("calm", !value); persist("motion", value ? "on" : "off"); }, { immediate: true });
  const dark = ref(saved('theme') === 'dark');
  const stored = saved('color-theme');
  const color = ref<ColorTheme>(colorThemes.includes(stored as ColorTheme) ? stored as ColorTheme : 'sage');
  watch(dark, value => { document.documentElement.classList.toggle('dark', value); persist('theme', value ? 'dark' : 'light'); }, { immediate: true });
  watch(color, value => { document.documentElement.dataset.color = value; persist('color-theme', value); }, { immediate: true });
  const connection = ref('Connecting');
  return { dark, color, vibe, motion, connection };
});
