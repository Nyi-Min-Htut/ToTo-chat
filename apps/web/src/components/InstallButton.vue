<script setup lang="ts">
import { ref } from "vue";
import { Download } from "lucide-vue-next";
import { appleMobile, appInstalled, installPrompt } from "../install";

const instructions = ref<HTMLDialogElement>();

async function install() {
  const prompt = installPrompt.value;
  if (!prompt) {
    instructions.value?.showModal();
    return;
  }

  installPrompt.value = undefined;
  try {
    const choice = await prompt.prompt();
    if (choice.outcome === "accepted") appInstalled.value = true;
  } catch {
    instructions.value?.showModal();
  }
}
</script>

<template>
  <button
    v-if="!appInstalled && (installPrompt || appleMobile)"
    type="button"
    class="button button-small install-button"
    @click="install"
  >
    <Download :size="16" aria-hidden="true" />
    Install Gather
  </button>
  <Teleport to="body">
    <dialog ref="instructions" class="install-dialog" aria-label="Install Gather">
      <h2>Install Gather</h2>
      <p v-if="appleMobile">Open Gather in Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</p>
      <p v-else>Open your browser menu and look for Install Gather or Add to Home Screen.</p>
      <form method="dialog">
        <button class="button button-dark button-small" autofocus>Done</button>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.install-button {
  min-height: 44px;
  padding-inline: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  white-space: nowrap;
}
.install-dialog {
  width: min(24rem, calc(100% - 2rem));
  margin: auto;
  padding: 1.25rem;
  border: 1px solid var(--line);
  border-radius: 1rem;
  background: var(--surface);
  color: var(--text);
}
.install-dialog::backdrop {
  background: rgb(0 0 0 / 45%);
}
.install-dialog p {
  margin: 0.75rem 0 1rem;
}
</style>
