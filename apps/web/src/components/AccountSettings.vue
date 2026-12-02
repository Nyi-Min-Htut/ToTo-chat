<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { Bell, ShieldCheck, SlidersHorizontal, UserRound, X } from "lucide-vue-next";
import { emailSchema, userResponseSchema, type User } from "@chat/contracts";
import { api } from "../api";
import { usePreferences } from "../state";
import ProfileAvatar from "./ProfileAvatar.vue";
import NameCrown from "./NameCrown.vue";
import ThemePicker from "./ThemePicker.vue";

const preferences = usePreferences();
const sections = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "notifications", label: "Alerts", icon: Bell },
  { id: "chat", label: "Chat", icon: SlidersHorizontal },
  { id: "account", label: "Account", icon: ShieldCheck },
] as const;
const section = ref<(typeof sections)[number]["id"]>("profile");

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
  if (props.verificationToken) section.value = "account";
  if (dialog.value?.open) return;
  if (!props.verificationToken) section.value = "profile";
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

    <nav class="settings-nav" aria-label="Settings sections">
      <button
        v-for="item in sections"
        :key="item.id"
        type="button"
        :aria-pressed="section === item.id"
        @click="section = item.id"
      >
        <component :is="item.icon" :size="17" aria-hidden="true" />
        {{ item.label }}
      </button>
    </nav>

    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <form v-if="section === 'account' && verificationToken" @submit.prevent="verify">
      <p>Confirm the email link for @{{ user.username }}.</p>
      <button class="button button-dark" :disabled="busy">Confirm email</button>
    </form>

    <form v-if="section === 'profile'" @submit.prevent="saveProfile">
      <div class="profile-picture-setting">
        <ProfileAvatar class="settings-avatar" :name="user.displayName ?? user.username" :url="user.avatarUrl" />
        <div>
          <h3>@{{ user.username }}<NameCrown :username="user.username" /></h3>
          <button type="button" class="text-button" @click="emit('avatar')">Change profile picture</button>
        </div>
      </div>
      <label>Display name <input v-model="displayName" required maxlength="80" autocomplete="nickname" /></label>
      <label>Bio <textarea v-model="bio" maxlength="500" rows="2" /></label>
      <button class="button button-dark" :disabled="busy">Save profile</button>
    </form>

    <slot v-if="section === 'notifications'" name="notifications" />

    <section v-if="section === 'chat'">
      <h3>Appearance</h3>
      <ThemePicker />
      <label class="setting-toggle">
        <input v-model="preferences.motion" type="checkbox" />
        Play interface animations
      </label>
      <h3>Composer</h3>
      <label class="setting-toggle">
        <input v-model="preferences.enterToSend" type="checkbox" />
        Enter sends messages
      </label>
      <p class="setting-hint">With this off, Enter adds a new line. Use the send arrow when your message is ready.</p>
    </section>

    <section v-if="section === 'account'">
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

    <section v-if="section === 'account'">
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
.settings-nav {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: .25rem;
  padding: .25rem;
  border-radius: 1rem;
  background: var(--soft);
}
.settings-nav button {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: .25rem;
  width: 100%;
  min-height: 48px;
  padding: .25rem;
  border: 1px solid transparent;
  border-radius: .75rem;
  color: var(--muted);
  font-size: .75rem;
  cursor: pointer;
}
.settings-nav button[aria-pressed="true"] {
  border-color: var(--line);
  background: var(--surface);
  color: var(--accent);
  font-weight: 650;
}
.settings-nav button:focus-visible { outline: 2px solid var(--accent); }
.account-settings .setting-toggle { display: flex; align-items: center; gap: .5rem; min-height: 44px; }
.setting-hint { font-size: .875rem; color: var(--muted); }
@media (max-width: 620px) {
  .account-settings input:not([type="checkbox"]), .account-settings textarea { font-size: 16px; }
}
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
.profile-picture-setting { display: flex; align-items: center; gap: .75rem; }
.settings-avatar { width: 3.75rem; height: 3.75rem; border-radius: 50%; background: var(--soft); }
.profile-picture-setting button { min-height: 44px; }
.account-settings > [role] { margin-top: .75rem; }
</style>
