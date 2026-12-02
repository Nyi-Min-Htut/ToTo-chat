<script setup lang="ts">
import { usePreferences } from "./state";
usePreferences();
</script>
<template>
  <RouterView v-slot="{ Component, route }">
    <Transition name="page">
      <component :is="Component" :key="route.path" />
    </Transition>
  </RouterView>
</template>
