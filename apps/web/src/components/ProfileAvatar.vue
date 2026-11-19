<script setup lang="ts">
import { computed } from "vue";
import { profileAvatars } from "@chat/contracts/avatars";

const props = defineProps<{ name: string; url?: string | null }>();
const picture = computed(() => profileAvatars.find(avatar => avatar.url === props.url)?.url);
</script>

<template>
  <span class="avatar" aria-hidden="true">
    <img v-if="picture" :src="picture" alt="" decoding="async" />
    <template v-else>{{ name.slice(0, 1) }}</template>
    <slot />
  </span>
</template>

<style scoped>
.avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}
</style>
