<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { X } from "lucide-vue-next";
import { emailSchema, userResponseSchema, type User } from "@chat/contracts";
import { api } from "../api";

const props = defineProps<{ user: User; verificationToken: string }>();
const emit = defineEmits<{
  saved: [user: User];
  signedOut: [];
  verified: [];
  avatar: [];
}>();

const dialog = ref<HTMLDialogElement>();
const displayName = ref("");
const bio = ref("");
const email = ref("");
const emailPassword = ref("");
const currentPassword = ref("");
const password = ref("");
const confirmPassword = ref("");
const busy = ref(false);
const notice = ref("");
const error = ref("");

function open() {
  if (dialog.value?.open) return;
  displayName.value = props.user.displayName ?? props.user.username;
  bio.value = props.user.bio ?? "";
  notice.value = "";
  error.value = "";
  dialog.value?.showModal();
}
function clearSecrets() {
  email.value = "";
  emailPassword.value = "";
  currentPassword.value = "";
  password.value = "";
  confirmPassword.value = "";
}
defineExpose({ open });
watch(() => props.verificationToken, token => { if (token) open(); }, { immediate: true, flush: "post" });

async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  notice.value = "";
  error.value = "";
  try {
    await action();
  } catch (cause) {
    error.value = (cause as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { if (props.verificationToken) open(); });

const post = (path: string, body?: object) => api(path, {
  method: "POST", body: body && JSON.stringify(body),
});

const saveProfile = () => run(async () => {
  emit("saved", await api("/users/me", {
    method: "PATCH",
    body: JSON.stringify({ displayName: displayName.value.trim(), bio: bio.value.trim() || null }),
  }, userResponseSchema));
  notice.value = "Profile saved.";
});

const verify = () => run(async () => {
  const user = await api("/auth/email-verification/confirm", {
    method: "POST",
    body: JSON.stringify({ token: props.verificationToken }),
  }, userResponseSchema);
  emit("saved", user);
  emit("verified");
  notice.value = "Email verified.";
});

const sendVerification = () => run(async () => {
  await post("/auth/email-verification");
  notice.value = "Check your inbox for a verification link.";
});

const changeEmail = () => run(async () => {
  const parsed = emailSchema.safeParse(email.value);
  if (!parsed.success) throw Error("Enter a valid email address.");
  await post("/auth/change-email", { email: parsed.data, currentPassword: emailPassword.value });
  emailPassword.value = "";
  email.value = "";
  notice.value = "Check your new inbox for a link to confirm the change.";
});

const changePassword = () => run(async () => {
  if (password.value !== confirmPassword.value) throw Error("Passwords must match.");
  await post("/auth/change-password", { currentPassword: currentPassword.value, password: password.value });
  emit("signedOut");
});
</script>

<template>
  <dialog ref="dialog" class="modal account-settings" aria-labelledby="account-settings-title" @close="clearSecrets">
    <header>
      <h2 id="account-settings-title">Settings</h2>
      <button class="icon-button" type="button" aria-label="Close settings" @click="dialog?.close()"><X :size="18" /></button>
    </header>

    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <form v-if="verificationToken" @submit.prevent="verify">
      <p>Confirm the email link for @{{ user.username }}.</p>
      <button class="button button-dark" :disabled="busy">Confirm email</button>
    </form>

    <form @submit.prevent="saveProfile">
      <h3>Profile</h3>
      <label>Display name <input v-model="displayName" required maxlength="80" autocomplete="nickname" /></label>
      <label>Bio <textarea v-model="bio" maxlength="500" rows="2" /></label>
      <div class="account-actions">
        <button class="button button-dark" :disabled="busy">Save profile</button>
        <button type="button" class="text-button" @click="emit('avatar')">Change profile picture</button>
      </div>
    </form>

    <section>
      <h3>Email</h3>
      <p>{{ user.email }} · {{ user.emailVerified ? "Verified" : "Unverified" }}</p>
      <template v-if="user.accountEmailEnabled">
        <button v-if="!user.emailVerified" type="button" class="text-button" :disabled="busy" @click="sendVerification">Send verification link</button>
        <details>
          <summary>Change email address</summary>
          <form @submit.prevent="changeEmail">
            <label>New email <input v-model="email" required type="email" maxlength="254" autocomplete="email" /></label>
            <label>Current password <input v-model="emailPassword" required type="password" maxlength="128" autocomplete="current-password" /></label>
            <button class="button button-dark" :disabled="busy">Send confirmation link</button>
          </form>
        </details>
      </template>
      <p v-else>Email delivery is currently unavailable.</p>
    </section>

    <slot name="notifications" />

    <section>
      <h3>Security</h3>
      <details>
        <summary>Change password</summary>
        <form @submit.prevent="changePassword">
          <p>Changing your password signs you out on all devices.</p>
          <label>Current password <input v-model="currentPassword" required type="password" maxlength="128" autocomplete="current-password" /></label>
          <label>New password <input v-model="password" required type="password" minlength="12" maxlength="128" autocomplete="new-password" /></label>
          <label>Confirm new password <input v-model="confirmPassword" required type="password" minlength="12" maxlength="128" autocomplete="new-password" /></label>
          <button class="button button-dark" :disabled="busy">Change password</button>
        </form>
      </details>
    </section>
  </dialog>
</template>

<style scoped>
.account-settings { max-height: min(90dvh, 50rem); overflow-y: auto; }
.account-settings form, .account-settings section { display: grid; gap: .7rem; margin-top: 1rem; }
.account-settings label { display: grid; gap: .35rem; }
.account-settings input:not([type="checkbox"]), .account-settings textarea {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: .6rem;
  padding: .6rem .75rem;
  background: var(--surface);
  color: inherit;
  font: inherit;
}
.account-settings textarea { resize: vertical; }
.account-settings h3, .account-settings p { margin: 0; }
.account-settings section + section { border-top: 1px solid var(--line); padding-top: 1rem; }
.account-settings summary { cursor: pointer; }
.account-settings button { justify-self: start; }
.account-actions { display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; }
.account-settings > [role] { margin-top: .75rem; }
</style>
