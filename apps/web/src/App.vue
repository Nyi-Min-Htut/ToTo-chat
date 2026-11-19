<script setup lang="ts">
import { usePreferences } from "./state";
usePreferences();
</script>
<template>
  <RouterView v-slot="{ Component }">
    <Transition name="page">
      <component :is="Component" />
    </Transition>
  </RouterView>
</template>
