<script setup lang="ts">
import WeatherLayer from "./components/WeatherLayer.vue";
import { usePreferences } from "./state";
usePreferences();
</script>
<template>
  <WeatherLayer />
  <RouterView v-slot="{ Component }">
    <Transition name="page">
      <component :is="Component" />
    </Transition>
  </RouterView>
</template>
