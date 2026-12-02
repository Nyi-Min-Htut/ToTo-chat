<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import { emailSchema } from "@chat/contracts";
import { api } from "../api";

const route = useRoute();
const router = useRouter();
const client = useQueryClient();
const resetting = route.path === "/account/reset";
const token = new URLSearchParams(route.hash.slice(1)).get("reset") ?? "";
if (route.hash) void router.replace({ path: route.path, hash: "" });

const email = ref("");
const password = ref("");
const confirm = ref("");
const busy = ref(false);
const complete = ref(false);
const error = ref("");

async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (resetting) {
      if (password.value !== confirm.value) throw Error("Passwords must match.");
      await api("/auth/reset-password", {
        method: "POST", body: JSON.stringify({ token, password: password.value }),
      });
      password.value = "";
      confirm.value = "";
      client.clear();
    } else {
      const parsed = emailSchema.safeParse(email.value);
      if (!parsed.success) throw Error("Enter a valid email address.");
      await api("/auth/forgot-password", {
        method: "POST", body: JSON.stringify({ email: parsed.data }),
      });
    }
    complete.value = true;
  } catch (cause) {
    error.value = (cause as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="auth-page">
    <header class="auth-nav"><RouterLink class="wordmark" to="/">TOTO<span class="brand-period">.</span></RouterLink></header>
    <section class="auth-card recovery-card">
      <div class="auth-card-top">
        <h2>{{ resetting ? "Reset password" : "Recover your account" }}</h2>
      </div>
      <p v-if="complete" role="status">
        {{ resetting ? "Password updated. Sign in with your new password." : "If an account has that verified email address, a reset link will arrive shortly." }}
      </p>
      <p v-else-if="resetting && !token" role="alert">This reset link is missing or incomplete.</p>
      <form v-else @submit.prevent="submit">
        <template v-if="resetting">
          <label>New password <input v-model="password" required minlength="12" maxlength="128" type="password" autocomplete="new-password" /></label>
          <label>Confirm new password <input v-model="confirm" required minlength="12" maxlength="128" type="password" autocomplete="new-password" /></label>
        </template>
        <label v-else>Verified email address <input v-model="email" required type="email" maxlength="254" autocomplete="email" /></label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button class="button button-dark auth-submit" :disabled="busy">{{ resetting ? "Reset password" : "Send reset link" }}</button>
      </form>
      <p class="auth-switch">
        <RouterLink v-if="resetting && !complete" to="/account/recover">Request another link</RouterLink>
        <RouterLink v-else to="/app">Back to sign in</RouterLink>
      </p>
    </section>
  </main>
</template>

<style scoped>
.recovery-card { width: min(92%, 28rem); margin: 3rem auto; }
</style>
