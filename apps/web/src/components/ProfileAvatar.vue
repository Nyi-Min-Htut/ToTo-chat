<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { profileAvatars } from "@chat/contracts/avatars";

const props = defineProps<{ name: string; url?: string | null }>();
const uploadPath = /^\/api\/users\/[a-f0-9]{24}\/avatar\/[a-f0-9-]{36}$/i;
const picture = computed(() => {
  const url = props.url;
  return url && uploadPath.test(url) ? url : profileAvatars.find(avatar => avatar.url === url)?.url;
});
const unavailable = ref(false);
watch(picture, () => { unavailable.value = false; });
</script>

<template>
  <span class="avatar" aria-hidden="true">
    <img v-if="picture && !unavailable" :src="picture" alt="" decoding="async" @error="unavailable = true" />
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
