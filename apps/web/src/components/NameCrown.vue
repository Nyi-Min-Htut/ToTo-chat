<script setup lang="ts">
import { computed } from "vue";
import { Crown } from "lucide-vue-next";

const props = defineProps<{ username?: string }>();
const title = computed(() => {
  const username = props.username?.toLowerCase();
  if (username === "toto") return "King";
  if (username === "bby") return "Queen";
});
</script>

<template>
  <span v-if="title" class="name-crown" :class="title.toLowerCase()" role="img" :aria-label="title" :title="title">
    <Crown :size="13" :stroke-width="2.2" aria-hidden="true" />
  </span>
</template>

<style scoped>
.name-crown {
  display: inline-grid;
  place-items: center;
  vertical-align: middle;
  width: 1.2rem;
  height: 1.2rem;
  margin-inline-start: .25rem;
  border-radius: 50%;
}
.king { color: #754700; background: #ffdf8d; }
.queen { color: #82436a; background: #fbe0f1; }
</style>
