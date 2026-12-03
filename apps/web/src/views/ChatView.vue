<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, shallowRef, triggerRef, toRef, watch, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Check,
  CheckCheck,
  ImagePlus,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  X,
  LoaderCircle,
  Reply,
  Pencil,
  Trash2,
  RotateCcw,
  BookOpen,
  WifiOff,
  Eye,
  EyeOff,
  Smile,
  Ellipsis,
  Sticker as StickerIcon,
  Sparkles,
  Laptop,
  Bell,
  BellOff,
  Settings,
} from "lucide-vue-next";
import {
  serverEventSchema,
  registerSchema,
  loginSchema,
  userResponseSchema,
  browserAuthResponseSchema,
  userListResponseSchema,
  conversationResponseSchema,
  conversationListResponseSchema,
  messageResponseSchema,
  historyResponseSchema,
  MESSAGE_RETENTION_MS,
  type User,
  type Conversation,
  type Message,
  type Sticker,
  getSticker,
  reactionEmoji,
  profileAvatars,
} from "@chat/contracts";
import { currentUserOptions } from "../chat-startup";
import { api, ApiError } from "../api";
import { useMessageSound } from "../message-sound";
import { usePushNotifications } from "../push";
import { usePreferences } from "../state";
import { prepareProfilePhoto } from "../profile-photo";
import MoodPicker from "../components/MoodPicker.vue";
import NameCrown from "../components/NameCrown.vue";
import AttachmentUploader from "../components/AttachmentUploader.vue";
import MessageAttachment from "../components/MessageAttachment.vue";
import MessageSticker from "../components/MessageSticker.vue";
import ProfileAvatar from "../components/ProfileAvatar.vue";
import InstallButton from "../components/InstallButton.vue";
import ThemePicker from "../components/ThemePicker.vue";
import VoiceRecorder from "../components/VoiceRecorder.vue";
import VoicePlayer from "../components/VoicePlayer.vue";
import { emojiPalette, suggestExpressions } from "../expressions";
const AccountSettings = defineAsyncComponent(() => import("../components/AccountSettings.vue"));
const StickerTray = defineAsyncComponent(() => import("../components/StickerTray.vue"));
const attachmentUploader = ref<InstanceType<typeof AttachmentUploader>>();
const vaultBusy = ref(false);
async function openVault() {
  if (vaultBusy.value) return;
  vaultBusy.value = true;
  try {
    const thread = await api("/conversations/vault", { method: "POST" }, conversationResponseSchema);
    client.setQueryData<Thread[]>(["conversations"], current => [thread, ...(current ?? []).filter(t => t.id !== thread.id)]);
    await router.push({ path: "/app", query: { chat: thread.id } });
  } catch (cause) { error.value = (cause as Error).message; }
  finally { vaultBusy.value = false; }
}
function dropFiles(event: DragEvent) {
  if (event.dataTransfer?.files.length) attachmentUploader.value?.addFiles(Array.from(event.dataTransfer.files));
}
function pasteFiles(event: ClipboardEvent) {
  if (event.clipboardData?.files.length) { event.preventDefault(); attachmentUploader.value?.addFiles(Array.from(event.clipboardData.files)); }
}
const emojiOpen = ref(false);
const stickersOpen = ref(false);
const stickerSending = ref(false);
const reactionTarget = ref("");
const messageActionTarget = ref("");
const reacting = ref(new Map<string, string | null>());
async function toggleMessageActions(messageId: string, event: MouseEvent) {
  const trigger = event.currentTarget as HTMLButtonElement;
  messageActionTarget.value = messageActionTarget.value === messageId ? "" : messageId;
  if (messageActionTarget.value) {
    reactionTarget.value = "";
    await nextTick();
    trigger.closest(".message-stack")?.querySelector(".message-actions")?.scrollIntoView({ block: "nearest" });
  }
}

function reactionGroups(message: Message) {
  const userId = me.data.value?.id;
  const saved = message.reactions ?? [];
  const own = reacting.value.has(message.id)
    ? reacting.value.get(message.id)
    : saved.find(reaction => reaction.userId === userId)?.emoji;
  const counts = new Map<string, number>();
  for (const reaction of saved) {
    if (reaction.userId !== userId) counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1);
  }
  return reactionEmoji.map(emoji => ({
    emoji,
    count: (counts.get(emoji) ?? 0) + Number(own === emoji),
    mine: own === emoji,
  })).filter(item => item.count);
}
async function react(message: Message, emoji: string) {
  if (reacting.value.has(message.id)) return;
  const own = message.reactions?.find(reaction => reaction.userId === me.data.value?.id);
  const next = own?.emoji === emoji ? null : emoji;
  reacting.value.set(message.id, next);
  reactionTarget.value = "";
  messageActionTarget.value = "";
  try {
    const result = await api(
      `/messages/${message.id}/reaction`,
      { method: "POST", body: JSON.stringify({ emoji: next }) },
      messageResponseSchema,
    );
    mergeMessage(result, "reactions");
  } catch (cause) {
    if (activeId.value === message.conversationId) error.value = (cause as Error).message;
  } finally {
    reacting.value.delete(message.id);
  }
}
async function sendSticker(sticker: Sticker) {
  if (!me.data.value || !activeId.value || stickerSending.value || editing.value) return;
  stickerSending.value = true;
  error.value = "";
  const message: ChatMessage = {
    id: crypto.randomUUID(), clientMessageId: crypto.randomUUID(), conversationId: activeId.value,
    senderId: me.data.value.id, sticker,
    text: `Sticker · ${sticker.provider === "gather" ? getSticker(sticker.id)!.label : "GIPHY"}`,
    sequence: Number.MAX_SAFE_INTEGER, createdAt: new Date().toISOString(), replyTo: replying.value?.id,
  };
  pending.value.push(message);
  replying.value = undefined;
  stickersOpen.value = false;
  stopTyping();
  void bottom();
  try { await transmit(message); } finally { stickerSending.value = false; }
}
const suggestion = computed(() => suggestExpressions(draft.value));
function insertEmoji(emoji: string) {
  const start = composer.value?.selectionStart ?? draft.value.length;
  const end = composer.value?.selectionEnd ?? start;
  if (draft.value.length - (end - start) + emoji.length > 4000) return;
  draft.value = draft.value.slice(0, start) + emoji + draft.value.slice(end);
  onDraftInput();
  nextTick(() => { composer.value?.focus(); composer.value?.setSelectionRange(start + emoji.length, start + emoji.length); });
}
function voiceSent(message: Message) {
  mergeMessage(message);
  updateThreadPreview(message);
  if (message.conversationId === activeId.value) void bottom();
}
type ChatMessage = Message & { failed?: boolean };
type Thread = Conversation;
type Page = {
  items: ChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
};
const preferences = usePreferences();
const messageSound = useMessageSound(toRef(preferences, "messageSound"));
const soundFeedback = ref("");
async function previewMessageSound() {
  soundFeedback.value = "";
  try {
    await messageSound.preview();
  } catch {
    soundFeedback.value = "Could not play the message sound on this device.";
  }
}
const client = useQueryClient();
const route = useRoute();
const router = useRouter();
const me = useQuery(currentUserOptions(client));
const settingsOpen = ref(false);
const verificationToken = ref("");
watch(() => route.hash, hash => {
  if (!hash.startsWith("#verify=")) return;
  verificationToken.value = new URLSearchParams(hash.slice(1)).get("verify") ?? "";
  if (verificationToken.value) settingsOpen.value = true;
  void router.replace({ path: route.path, query: route.query, hash: "" });
}, { immediate: true });
function saveAccount(user: User) {
  client.setQueryData(["me"], user);
}
const avatarDialog = ref<HTMLDialogElement>();
const avatarInput = ref<HTMLInputElement>();
const avatarSaving = ref(false);
const avatarPreparing = ref(false);
const avatarPreview = shallowRef<{ image: Blob; url: string }>();
let avatarSelection = 0;
const avatarError = ref("");

function openAvatarPicker() {
  avatarError.value = "";
  avatarDialog.value?.showModal();
}

function clearAvatarPreview() {
  avatarSelection++;
  avatarPreparing.value = false;
  if (avatarPreview.value) URL.revokeObjectURL(avatarPreview.value.url);
  avatarPreview.value = undefined;
}

async function updateAvatar(update: () => Promise<User>) {
  if (avatarSaving.value || avatarPreparing.value) return;
  avatarSaving.value = true;
  avatarError.value = "";
  try {
    client.setQueryData(["me"], await update());
    avatarDialog.value?.close();
  } catch (cause) {
    avatarError.value = cause instanceof Error ? cause.message : "Could not save your profile picture.";
  } finally {
    avatarSaving.value = false;
  }
}

function saveAvatar(avatarUrl: string | null) {
  return updateAvatar(() => api("/users/me", {
    method: "PATCH",
    body: JSON.stringify({ avatarUrl }),
  }, userResponseSchema));
}

async function previewAvatar(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || avatarSaving.value || avatarPreparing.value) return;
  avatarError.value = "";
  avatarPreparing.value = true;
  const selection = ++avatarSelection;
  try {
    const image = await prepareProfilePhoto(file);
    if (selection !== avatarSelection || !avatarDialog.value?.open) return;
    if (avatarPreview.value) URL.revokeObjectURL(avatarPreview.value.url);
    avatarPreview.value = { image, url: URL.createObjectURL(image) };
  } catch (cause) {
    if (selection === avatarSelection)
      avatarError.value = cause instanceof Error ? cause.message : "Could not open this photo.";
  } finally {
    if (selection === avatarSelection) avatarPreparing.value = false;
  }
}

function saveProfilePhoto() {
  const photo = avatarPreview.value;
  if (!photo) return;
  return updateAvatar(() => api("/users/me/avatar", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: photo.image,
  }, userResponseSchema));
}

const signedIn = computed(() => !!me.data.value);
const {
  supported: pushSupported, configured: pushConfigured, needsInstall: pushNeedsInstall, ready: pushReady,
  enabled: pushEnabled, busy: pushBusy, feedback: pushFeedback, toggle: togglePush,
} = usePushNotifications(signedIn);
const threads = useQuery({
  queryKey: ["conversations"],
  queryFn: () =>
    api<Thread[]>("/conversations", {}, conversationListResponseSchema),
  enabled: signedIn,
  staleTime: 15000,
});
const activeId = computed(() =>
  typeof route.query.chat === "string" ? route.query.chat : "",
);
const active = computed(() =>
  threads.data.value?.find((t) => t.id === activeId.value),
);
const title = (thread: Thread) =>
  thread.type === "vault" ? "My devices" : thread.type === "group"
    ? thread.name || "Group conversation"
    : thread.peer.username;
const notification = ref<Message>();
const unreadMessages = ref(new Map<string, Pick<Message, "conversationId" | "createdAt">>());
const unreadCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const message of unreadMessages.value.values()) {
    counts.set(message.conversationId, (counts.get(message.conversationId) ?? 0) + 1);
  }
  return counts;
});
const desktopSupported = window.isSecureContext && "Notification" in window;
const desktopEnabled = computed(() => desktopSupported && preferences.desktopNotifications);
const desktopStatus = ref("");
const requestingPermission = ref(false);
const desktopAlerts = new Map<string, Notification>();

async function toggleDesktopNotifications() {
  desktopStatus.value = "";
  if (desktopEnabled.value) {
    preferences.desktopNotifications = false;
    closeDesktopAlerts();
    return;
  }
  requestingPermission.value = true;
  try {
    const permission = await Notification.requestPermission();
    preferences.desktopNotifications = permission === "granted";
    if (permission === "denied") desktopStatus.value = "Allow notifications for this site in your browser settings.";
  } catch {
    desktopStatus.value = "Desktop notifications are unavailable in this browser.";
  } finally {
    requestingPermission.value = false;
  }
}

function closeDesktopAlerts() {
  for (const alert of desktopAlerts.values()) alert.close();
  desktopAlerts.clear();
}

function showDesktopAlert(conversationId: string) {
  if (pushConfigured.value || !desktopEnabled.value || Notification.permission !== "granted") return;
  try {
    desktopAlerts.get(conversationId)?.close();
    const alert = new Notification("New message on TOTO", {
      icon: "/favicon.svg",
      tag: `gather-${conversationId}`,
    });
    desktopAlerts.set(conversationId, alert);
    alert.onclose = () => {
      if (desktopAlerts.get(conversationId) === alert) desktopAlerts.delete(conversationId);
    };
    alert.onclick = () => {
      window.focus();
      void router.push({ path: "/app", query: { chat: conversationId } });
      alert.close();
    };
  } catch {
    // Some browsers expose Notification but disallow page-created alerts.
    preferences.desktopNotifications = false;
    desktopStatus.value = "Desktop notifications are unavailable in this browser.";
  }
}
const notificationTitle = computed(() => {
  const thread = threads.data.value?.find(t => t.id === notification.value?.conversationId);
  return thread ? title(thread) : "New message";
});
const notificationPreview = computed(() => {
  const message = notification.value;
  if (!message) return "";
  if (message.sticker) return "Sent a sticker";
  if (!message.text.trim() && message.attachments?.length) return "Sent an attachment";
  return message.text;
});
const initialTabTitle = document.title;
let backgroundMessages = 0;
function clearBackgroundNotifications() {
  if (backgroundMessages === 0) return;
  backgroundMessages = 0;
  document.title = initialTabTitle;
}
function notifyMessage(message: Message) {
  if (!me.data.value || message.senderId === me.data.value.id) return;
  if (!isRetained(message)) return;
  if (!document.hidden) {
    messageSound.play();
    if (message.conversationId === activeId.value) return;
  }
  if (unreadMessages.value.has(message.id)) return;
  const { conversationId, createdAt } = message;
  unreadMessages.value.set(message.id, { conversationId, createdAt });
  if (document.hidden) {
    backgroundMessages++;
    document.title = `(${backgroundMessages}) ${initialTabTitle}`;
    showDesktopAlert(message.conversationId);
  }
  notification.value = message;
}

function clearActiveNotifications() {
  if (document.hidden) return;
  for (const [id, message] of unreadMessages.value) {
    if (message.conversationId === activeId.value) unreadMessages.value.delete(id);
  }
  if (notification.value?.conversationId === activeId.value) notification.value = undefined;
}
const history = useQuery({
  queryKey: computed(() => ["messages", activeId.value]),
  queryFn: ({ queryKey: [, id], signal }) =>
    api<Page>(
      `/conversations/${id}/messages?limit=30`,
      { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) },
      historyResponseSchema,
    ),
  enabled: computed(() => signedIn.value && !!activeId.value),
  staleTime: 10000,
  gcTime: 0,
});
const older = shallowRef<ChatMessage[]>([]);
const olderCursor = ref<string | null>();
const loadingOlder = ref(false);
const pending = ref<ChatMessage[]>([]);
const retentionCutoff = ref(Date.now() - MESSAGE_RETENTION_MS);
function isRetained(message: { createdAt: string }) {
  return Date.parse(message.createdAt) > retentionCutoff.value;
}
function updateRetentionCutoff() {
  retentionCutoff.value = Date.now() - MESSAGE_RETENTION_MS;
  if (older.value.some(message => !isRetained(message))) {
    older.value = older.value.filter(isRetained);
  }
  if (pending.value.some(message => !isRetained(message))) {
    pending.value = pending.value.filter(isRetained);
  }
  const queryKey = ["messages", activeId.value];
  const page = client.getQueryData<Page>(queryKey);
  if (page?.items.some(message => !isRetained(message))) {
    client.setQueryData<Page>(queryKey, {
      ...page,
      items: page.items.filter(isRetained),
    });
  }
  const list = client.getQueryData<Thread[]>(["conversations"]);
  const previewExpired = (thread: Thread) => thread.lastMessage &&
    !isRetained({ createdAt: thread.lastMessage.createdAt ?? thread.updatedAt });
  if (list?.some(previewExpired)) {
    client.setQueryData<Thread[]>(["conversations"], list.map(thread =>
      previewExpired(thread) ? { ...thread, lastMessage: null } : thread,
    ));
  }
  for (const [id, message] of unreadMessages.value) {
    if (!isRetained(message)) unreadMessages.value.delete(id);
  }
  if (notification.value && !isRetained(notification.value)) notification.value = undefined;
  if ((editing.value && !isRetained(editing.value)) || (replying.value && !isRetained(replying.value))) cancelContext();
  if (deleteTarget.value && !isRetained(deleteTarget.value)) {
    deleteTarget.value = undefined;
    deleteDialog.value?.close();
  }
}
const displayed = computed(() => {
  const messages = new Map<string, ChatMessage>();
  for (const message of older.value) messages.set(message.clientMessageId, message);
  for (const message of history.data.value?.items ?? []) messages.set(message.clientMessageId, message);
  for (const message of pending.value) {
    if (message.conversationId === activeId.value && !messages.has(message.clientMessageId)) {
      messages.set(message.clientMessageId, message);
    }
  }
  return Array.from(messages.values()).filter(isRetained).sort((a, b) => a.sequence - b.sequence);
});
const groups = computed(() => {
  const result: { date: string; messages: ChatMessage[] }[] = [];
  for (const message of displayed.value) {
    const date = new Date(message.createdAt).toDateString();
    if (result.at(-1)?.date !== date) result.push({ date, messages: [] });
    result.at(-1)!.messages.push(message);
  }
  return result;
});
const filter = ref("");
const filteredThreads = computed(
  () =>
    threads.data.value?.filter((t) =>
      title(t).toLowerCase().includes(filter.value.toLowerCase()),
    ) ?? [],
);
const register = ref(route.query.mode === "register");
const email = ref("");
const identifier = ref("");
const username = ref("");
const password = ref("");
const showPassword = ref(false);
const error = ref("");
const authError = ref("");
const busy = ref(false);
const draft = ref("");
const stickerTrayUsed = ref(false);
watch([draft, stickersOpen], ([text, open]) => {
  if (text || open) stickerTrayUsed.value = true;
});
const scroll = ref<HTMLElement>();
const composer = ref<HTMLTextAreaElement>();
const newMessages = ref(0);
const newChatDialog = ref<HTMLDialogElement>();
const deleteDialog = ref<HTMLDialogElement>();
const deleteTarget = ref<ChatMessage>();
const deleting = ref(false);
const search = ref("");
const searchResults = ref<User[]>([]);
const searching = ref(false);
const searched = ref(false);
const starting = ref("");
const searchError = ref("");
const searchInput = ref<HTMLInputElement>();
const editing = ref<ChatMessage>();
const replying = ref<ChatMessage>();
const online = ref(new Set<string>());
const typing = ref(new Set<string>());
let searchGeneration = 0;
const hasOlder = computed(() =>
  olderCursor.value === undefined
    ? history.data.value?.nextCursor
    : olderCursor.value,
);
const partnerOnline = computed(
  () =>
    active.value?.type === "direct" && online.value.has(active.value.peer.id),
);
const isTyping = computed(() => !!typing.value.size);
const dateLabel = (value: string) => {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString()
    ? "Today"
    : date.toDateString() === yesterday.toDateString()
      ? "Yesterday"
      : date.toLocaleDateString([], {
          month: "long",
          day: "numeric",
          ...(date.getFullYear() !== today.getFullYear()
            ? { year: "numeric" }
            : {}),
        });
};
const listDate = (value: string) =>
  new Date(value).toDateString() === new Date().toDateString()
    ? new Date(value).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : new Date(value).toLocaleDateString([], {
        month: "short",
        day: "numeric",
      });
const time = (value: string) =>
  new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
const hue = (value: string) =>
  ["sage", "peach", "lilac", "sand"][
    [...value].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  ];
const quoted = (id?: string | null) => displayed.value.find((m) => m.id === id);
async function submitAuth() {
  busy.value = true;
  authError.value = "";
  try {
    const candidate = register.value
      ? {
          email: email.value,
          username: username.value,
          password: password.value,
        }
      : { identifier: identifier.value, password: password.value };
    const validated = register.value
      ? registerSchema.safeParse(candidate)
      : loginSchema.safeParse(candidate);
    if (!validated.success) {
      authError.value = register.value
        ? "Use a valid email, a username of 3–30 letters/numbers/underscores, and a password of 12–128 characters."
        : "Enter your username or email and password.";
      return;
    }
    const result = await api(
      `/auth/${register.value ? "register" : "login"}`,
      {
        method: "POST",
        body: JSON.stringify(validated.data),
      },
      browserAuthResponseSchema,
    );
    const newAccount = register.value;
    password.value = "";
    client.setQueryData(["me"], result.user);
    await router.replace("/app");
    if (newAccount && result.user.accountEmailEnabled) settingsOpen.value = true;
  } catch (e) {
    authError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function switchAuth() {
  register.value = !register.value;
  authError.value = "";
}
async function logout() {
  try {
    await api("/auth/logout", { method: "POST" });
    await finishSignOut();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function finishSignOut() {
  disconnect();
  client.clear();
  await router.replace("/app");
  location.reload();
}
async function openNew() {
  searchError.value = "";
  newChatDialog.value?.showModal();
  await nextTick();
  searchInput.value?.focus();
}
async function findUsers() {
  const generation = ++searchGeneration;
  if (search.value.trim().length < 2) return;
  searching.value = true;
  searched.value = false;
  searchError.value = "";
  try {
    const result = await api<User[]>(
      `/users/search?q=${encodeURIComponent(search.value.trim())}`,
      {},
      userListResponseSchema,
    );
    if (generation === searchGeneration) {
      searchResults.value = result;
      searched.value = true;
    }
  } catch (e) {
    if (generation === searchGeneration) searchError.value = (e as Error).message;
  } finally {
    if (generation === searchGeneration) searching.value = false;
  }
}
watch(search, () => {
  ++searchGeneration;
  searchResults.value = [];
  searched.value = false;
  searching.value = false;
});
async function startChat(user: User) {
  if (starting.value) return;
  starting.value = user.id;
  searchError.value = "";
  try {
    const thread = await api<Thread>(
      "/conversations/direct",
      {
        method: "POST",
        body: JSON.stringify({ userId: user.id }),
      },
      conversationResponseSchema,
    );
    client.setQueryData<Thread[]>(["conversations"], (current) => [
      thread,
      ...(current ?? []).filter((t) => t.id !== thread.id),
    ]);
    newChatDialog.value?.close();
    await router.push({ path: "/app", query: { chat: thread.id } });
    await nextTick();
    composer.value?.focus();
  } catch (e) {
    searchError.value = (e as Error).message;
  } finally {
    starting.value = "";
  }
}
async function bottom(smooth = true) {
  await nextTick();
  scroll.value?.scrollTo({
    top: scroll.value.scrollHeight,
    behavior: smooth && preferences.motion && !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "smooth"
      : "instant",
  });
  newMessages.value = 0;
  markRead();
}
function onScroll() {
  if (!nearBottom()) return;
  newMessages.value = 0;
  markRead();
}
function nearBottom(distance = 130) {
  return (
    !scroll.value ||
    scroll.value.scrollHeight -
      scroll.value.scrollTop -
      scroll.value.clientHeight <
      distance
  );
}
function mergeMessage(message: ChatMessage, change: "created" | "updated" | "reactions" = "created") {
  function update(previous: ChatMessage) {
    if (change === "created" || previous.deletedAt) return previous;
    if (!message.deletedAt && previous.editedAt && (!message.editedAt || message.editedAt < previous.editedAt))
      return previous;
    return change === "reactions" ? { ...previous, reactions: message.reactions } : message;
  }
  client.setQueryData<Page>(["messages", message.conversationId], current => {
    if (!current) return current;
    const index = current.items.findIndex(item => item.id === message.id);
    if (index < 0) {
      if (change !== "created") return current;
      return { ...current, items: [...current.items, message].sort((a, b) => a.sequence - b.sequence) };
    }
    const previous = current.items[index]!;
    const next = update(previous);
    if (next === previous) return current;
    const items = current.items.slice();
    items[index] = next;
    return { ...current, items };
  });
  if (message.conversationId !== activeId.value || change === "created") return;
  const index = older.value.findIndex(item => item.id === message.id);
  const previous = older.value[index];
  if (previous) {
    older.value[index] = update(previous);
    triggerRef(older);
  }
}
function updateThreadPreview(message: Message, change: "created" | "updated" = "created") {
  if (!isRetained(message)) return;
  const list = client.getQueryData<Thread[]>(["conversations"]);
  const thread = list?.find(item => item.id === message.conversationId);
  if (!list || !thread) {
    refreshThreads();
    return;
  }

  if (change === "updated") {
    if (!thread.lastMessage?.messageId) {
      if (thread.lastMessage) refreshThreads();
      return;
    }
    if (thread.lastMessage.messageId !== message.id) return;
  } else if (
    thread.lastSequence !== undefined
      ? message.sequence <= thread.lastSequence
      : message.createdAt <= (thread.lastMessage?.createdAt ?? "")
  ) return;

  const timestamp = message.deletedAt ?? message.editedAt ?? message.createdAt;
  const content = (message.content ?? message.text).slice(0, 160);
  if (change === "updated" && (timestamp < thread.updatedAt ||
      (timestamp === thread.updatedAt && content === thread.lastMessage?.content))) return;
  const updated: Thread = {
    ...thread,
    lastSequence: message.sequence,
    updatedAt: timestamp > thread.updatedAt ? timestamp : thread.updatedAt,
    lastMessage: {
      messageId: message.id,
      senderId: message.senderId,
      createdAt: message.createdAt,
      content,
    },
  };
  client.setQueryData(["conversations"], list.map(item => item === thread ? updated : item)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
}

async function transmit(message: ChatMessage) {
  message.failed = false;
  try {
    const saved = await api<ChatMessage>(
      `/conversations/${message.conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          text: message.text,
          ...(message.sticker ? { sticker: message.sticker } : {}),
          clientMessageId: message.clientMessageId,
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        }),
      },
      messageResponseSchema,
    );
    mergeMessage(saved);
    pending.value = pending.value.filter(
      (m) => m.clientMessageId !== message.clientMessageId,
    );
    updateThreadPreview(saved);
  } catch (cause) {
    error.value =
      cause instanceof Error
        ? cause.message
        : "Could not send your message. Please try again.";
    const item = pending.value.find(
      (m) => m.clientMessageId === message.clientMessageId,
    );
    if (item) item.failed = true;
  }
}
async function send() {
  if (!draft.value.trim() || !activeId.value || !me.data.value || busy.value)
    return;
  error.value = "";
  if (editing.value) {
    busy.value = true;
    try {
      const saved = await api<ChatMessage>(
        `/messages/${editing.value.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ content: draft.value.trim() }),
        },
        messageResponseSchema,
      );
      mergeMessage(saved, "updated");
      updateThreadPreview(saved, "updated");
      editing.value = undefined;
      draft.value = "";
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      busy.value = false;
      resizeComposer();
    }
    return;
  }
  const message: ChatMessage = {
    id: crypto.randomUUID(),
    clientMessageId: crypto.randomUUID(),
    conversationId: activeId.value,
    senderId: me.data.value.id,
    text: draft.value.trim(),
    sequence: Number.MAX_SAFE_INTEGER,
    createdAt: new Date().toISOString(),
    replyTo: replying.value?.id,
  };
  pending.value.push(message);
  draft.value = "";
  replying.value = undefined;
  stopTyping();
  resizeComposer();
  void bottom();
  await transmit(message);
}
function preserveComposerFocus(event: PointerEvent) {
  if (event.button === 0 && document.activeElement === composer.value) event.preventDefault();
}
function onComposerEnter(event: KeyboardEvent) {
  if (!preferences.enterToSend || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void send();
}
function resizeComposer() {
  nextTick(() => {
    if (composer.value) {
      composer.value.style.height = "auto";
      composer.value.style.height =
        Math.min(composer.value.scrollHeight, 150) + "px";
    }
  });
}
function selectReply(message: ChatMessage) {
  editing.value = undefined;
  replying.value = message;
  nextTick(() => composer.value?.focus());
}
function selectEdit(message: ChatMessage) {
  replying.value = undefined;
  editing.value = message;
  draft.value = message.text;
  resizeComposer();
  nextTick(() => composer.value?.focus());
}
function cancelContext() {
  if (editing.value) draft.value = "";
  editing.value = undefined;
  replying.value = undefined;
  resizeComposer();
}
function requestDelete(message: ChatMessage) {
  deleteTarget.value = message;
  deleteDialog.value?.showModal();
}
async function confirmDelete() {
  if (!deleteTarget.value) return;
  deleting.value = true;
  error.value = "";
  try {
    const saved = await api<ChatMessage>(
      `/messages/${deleteTarget.value.id}`,
      {
        method: "DELETE",
      },
      messageResponseSchema,
    );
    mergeMessage(saved, "updated");
    updateThreadPreview(saved, "updated");
    if (editing.value?.id === saved.id) cancelContext();
    deleteDialog.value?.close();
  } catch (e) {
    error.value = (e as Error).message;
    deleteDialog.value?.close();
  } finally {
    deleting.value = false;
  }
}
async function loadOlder() {
  if (!hasOlder.value || loadingOlder.value) return;
  loadingOlder.value = true;
  error.value = "";
  const previousHeight = scroll.value?.scrollHeight ?? 0;
  const id = activeId.value;
  try {
    const page = await api<Page>(
      `/conversations/${id}/messages?cursor=${encodeURIComponent(hasOlder.value)}`,
      {},
      historyResponseSchema,
    );
    if (id !== activeId.value) return;
    older.value = [...page.items, ...older.value];
    olderCursor.value = page.nextCursor;
    await nextTick();
    if (scroll.value)
      scroll.value.scrollTop += scroll.value.scrollHeight - previousHeight;
  } catch (e) {
    if (id === activeId.value) error.value = (e as Error).message;
  } finally {
    if (id === activeId.value) loadingOlder.value = false;
  }
}
let socket: WebSocket | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let attempt = 0;
let connectionGeneration = 0;
let hasConnected = false;
let refreshThreadsTimer: ReturnType<typeof setTimeout> | undefined;
function refreshThreads() {
  if (refreshThreadsTimer) return;
  refreshThreadsTimer = setTimeout(() => { refreshThreadsTimer = undefined; void client.invalidateQueries({ queryKey: ["conversations"] }); }, 750);
}
let stopped = true;
let typingTimer: ReturnType<typeof setTimeout> | undefined;
let lastTyping = 0;
const savedReads = new Map<string, number>();
const savingReads = new Set<string>();
const liveReceipts = ref(new Map<string, Map<string, number>>());
function seenCount(message: Message) {
  if (active.value?.type === "vault") return 0;
  const receipts = liveReceipts.value.get(message.conversationId);
  return active.value?.participants?.filter(participant =>
    participant.userId !== message.senderId &&
    Math.max(participant.lastReadSequence ?? 0, receipts?.get(participant.userId) ?? 0) >= message.sequence
  ).length ?? 0;
}
const remoteTypingTimers = new Map<string, ReturnType<typeof setTimeout>>();
function socketSend(event: unknown) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
}
function stopTyping() {
  clearTimeout(typingTimer);
  if (activeId.value && lastTyping)
    socketSend({ type: "typing:stop", conversationId: activeId.value });
  lastTyping = 0;
}
function onDraftInput() {
  resizeComposer();
  if (editing.value) return;
  if (!draft.value.trim()) {
    stopTyping();
    return;
  }
  if (Date.now() - lastTyping > 2000) {
    socketSend({ type: "typing:start", conversationId: activeId.value });
    lastTyping = Date.now();
  }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 3000);
}
async function markRead() {
  const conversationId = activeId.value;
  const userId = me.data.value?.id;
  if (!userId || !active.value || active.value.type === "vault" || document.hidden ||
      !scroll.value || !nearBottom(24) || !navigator.onLine || savingReads.has(conversationId)) return;

  const lastRead = Math.max(
    savedReads.get(conversationId) ?? 0,
    active.value.participants?.find(participant => participant.userId === userId)?.lastReadSequence ?? 0,
  );
  const latest = displayed.value.filter(message =>
    message.conversationId === conversationId && message.senderId !== userId &&
    message.sequence !== Number.MAX_SAFE_INTEGER,
  ).at(-1);
  if (!latest || latest.sequence <= lastRead) return;

  savingReads.add(conversationId);
  try {
    await api(`/conversations/${conversationId}/read`, {
      method: "POST",
      body: JSON.stringify({ messageId: latest.id }),
    });
    savedReads.set(conversationId, latest.sequence);
  } catch {
    // Try again on the next scroll, reconnect, or return to this chat.
    return;
  } finally {
    savingReads.delete(conversationId);
  }
  if (!stopped && activeId.value === conversationId) void markRead();
}
function disconnect() {
  stopped = true;
  notification.value = undefined;
  unreadMessages.value.clear();
  closeDesktopAlerts();
  clearBackgroundNotifications();
  connectionGeneration++;
  clearTimeout(refreshThreadsTimer);
  refreshThreadsTimer = undefined;
  clearTimeout(reconnect);
  stopTyping();
  socket?.close();
  for (const timer of remoteTypingTimers.values()) clearTimeout(timer);
  remoteTypingTimers.clear();
}
function connect() {
  if (stopped || (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN))) return;
  if (!navigator.onLine) { preferences.connection = "Offline"; return; }
  const generation = ++connectionGeneration;
  preferences.connection = "Connecting";
  socket = new WebSocket(
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws?events=canonical`,
  );
  socket.onmessage = (event) => {
    if (stopped || generation !== connectionGeneration) return;
    let raw: unknown;
    try {
      raw = JSON.parse(event.data);
    } catch {
      return;
    }
    const eventResult = serverEventSchema.safeParse(raw);
    if (!eventResult.success) return;
    const data = eventResult.data;
    if (data.type === "ready") {
      attempt = 0;
      preferences.connection = "Connected";
      online.value = new Set(data.onlineUserIds ?? []);
      if (hasConnected) {
        refreshThreads();
      }
      void client.invalidateQueries({ queryKey: ["messages"], type: "active" });
      hasConnected = true;
      markRead();
    } else if (data.type === "message.created") {
      const message = data.message;
      const shouldScroll = nearBottom();
      mergeMessage(message);
      notifyMessage(message);
      pending.value = pending.value.filter(
        (m) => m.clientMessageId !== message.clientMessageId,
      );
      updateThreadPreview(message);
      if (message.conversationId === activeId.value) {
        if (shouldScroll) void bottom();
        else newMessages.value++;
      }
    } else if (data.type === "message:updated" || data.type === "message:deleted") {
      const message = data.message;
      mergeMessage(message, "updated");
      updateThreadPreview(message, "updated");
      if (data.type === "message:deleted") {
        unreadMessages.value.delete(message.id);
        if (notification.value?.id === message.id) notification.value = undefined;
      }
    } else if (data.type === "message:read" && data.sequence !== undefined) {
      const receipts = liveReceipts.value.get(data.conversationId) ?? new Map<string, number>();
      receipts.set(data.userId, Math.max(receipts.get(data.userId) ?? 0, data.sequence));
      liveReceipts.value.set(data.conversationId, receipts);
    } else if (data.type === "presence:online" && data.userId) {
      online.value = new Set([...online.value, data.userId]);
    } else if (data.type === "presence:offline" && data.userId) {
      online.value = new Set(
        [...online.value].filter((id) => id !== data.userId),
      );
      typing.value = new Set(
        [...typing.value].filter((id) => id !== data.userId),
      );
    } else if (
      (data.type === "typing:start" || data.type === "typing:stop") &&
      data.conversationId === activeId.value &&
      data.userId
    ) {
      const id = data.userId;
      clearTimeout(remoteTypingTimers.get(id));
      if (data.type === "typing:start") {
        typing.value = new Set([...typing.value, id]);
        remoteTypingTimers.set(
          id,
          setTimeout(() => {
            typing.value = new Set(
              [...typing.value].filter((value) => value !== id),
            );
            remoteTypingTimers.delete(id);
          }, 5500),
        );
      } else {
        typing.value = new Set(
          [...typing.value].filter((value) => value !== id),
        );
        remoteTypingTimers.delete(id);
      }
    }
  };
  socket.onclose = async () => {
    if (stopped || generation !== connectionGeneration) return;
    socket = undefined;
    preferences.connection = navigator.onLine ? "Reconnecting" : "Offline";
    online.value = new Set();
    typing.value = new Set();
    // Browsers hide failed-upgrade HTTP status codes. HTTP auth provides a reliable
    // refresh path for both 1008 closes and 1006 handshake failures.
    try {
      await api("/auth/me", {}, userResponseSchema);
    } catch (cause) {
      if (stopped || generation !== connectionGeneration) return;
      if (cause instanceof ApiError && cause.status === 401) {
        client.setQueryData(["me"], null);
        client.removeQueries({ predicate: q => q.queryKey[0] !== "me" });
        pending.value = []; older.value = []; draft.value = "";
        return;
      }
      if (cause instanceof ApiError && cause.status === 403) {
        preferences.connection = "Connection blocked";
        error.value = "This address is not allowed by the server. Open the URL printed by the development command, then reload.";
        return;
      }
    }
    if (stopped || generation !== connectionGeneration || !navigator.onLine) return;
    reconnect = setTimeout(connect, Math.min(30000, 750 * 2 ** attempt++) + Math.random() * 250);
  };
}
watch(
  signedIn,
  (value) => {
    if (value) {
      stopped = false;
      connect();
    } else disconnect();
  },
  { immediate: true },
);
watch(activeId, (_id, old) => {
  clearActiveNotifications();
  if (old && lastTyping) socketSend({ type: "typing:stop", conversationId: old });
  emojiOpen.value = false;
  stickersOpen.value = false;
  reactionTarget.value = "";
  messageActionTarget.value = "";
  older.value = [];
  olderCursor.value = undefined;
  loadingOlder.value = false;
  clearTimeout(typingTimer);
  lastTyping = 0;
  for (const timer of remoteTypingTimers.values()) clearTimeout(timer);
  remoteTypingTimers.clear();
  draft.value = "";
  error.value = "";
  typing.value = new Set();
  newMessages.value = 0;
  editing.value = undefined;
  replying.value = undefined;
  void bottom(false);
  resizeComposer();
});
watch([() => active.value?.id, () => history.data.value?.items.at(-1)?.id], () => {
  if (nearBottom()) void bottom(false);
}, { flush: "post" });
watch(
  () => history.isPending.value,
  (value) => {
    if (!value) void bottom(false);
  },
);
function resumeConnection() {
  updateRetentionCutoff();
  if (!document.hidden) {
    clearBackgroundNotifications();
    closeDesktopAlerts();
    clearActiveNotifications();
    void markRead();
  }
  if (stopped || document.hidden || !navigator.onLine || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
  clearTimeout(reconnect);
  connect();
}
function offlineConnection() { preferences.connection = "Offline"; clearTimeout(reconnect); socket?.close(); }
watchEffect((onCleanup) => {
  let next = Infinity;
  const cutoff = retentionCutoff.value;
  function consider(createdAt: string) {
    const timestamp = Date.parse(createdAt);
    if (timestamp > cutoff) next = Math.min(next, timestamp + MESSAGE_RETENTION_MS);
  }

  for (const message of displayed.value) consider(message.createdAt);
  for (const message of pending.value) consider(message.createdAt);
  for (const message of unreadMessages.value.values()) consider(message.createdAt);
  for (const thread of threads.data.value ?? []) {
    if (thread.lastMessage) consider(thread.lastMessage.createdAt ?? thread.updatedAt);
  }
  if (notification.value) consider(notification.value.createdAt);
  if (editing.value) consider(editing.value.createdAt);
  if (replying.value) consider(replying.value.createdAt);
  if (deleteTarget.value) consider(deleteTarget.value.createdAt);
  if (Number.isFinite(next)) {
    const timer = window.setTimeout(updateRetentionCutoff, Math.min(2_147_483_647, Math.max(0, next - Date.now())));
    onCleanup(() => window.clearTimeout(timer));
  }
});
window.addEventListener("online", resumeConnection);
window.addEventListener("offline", offlineConnection);
document.addEventListener("visibilitychange", resumeConnection);
onUnmounted(() => {
  clearAvatarPreview();
  disconnect();
  window.removeEventListener("online", resumeConnection);
  window.removeEventListener("offline", offlineConnection);
  document.removeEventListener("visibilitychange", resumeConnection);
});
</script>

<template>
  <main v-if="me.isPending.value" class="app-loading">
    <span class="brand-symbol"><MessageCircle :size="24" /></span
    ><LoaderCircle class="spin" :size="20" /><span>Making room for you…</span>
  </main>
  <main v-else-if="!signedIn" class="auth-page">
    <header class="auth-nav">
      <RouterLink to="/" class="wordmark"
        ><span class="brand-symbol"><MessageCircle :size="18" /></span
        >TOTO<span class="brand-period">.</span></RouterLink
      ><a href="/guide.html" class="quiet-link"
        >A little guidance <ArrowUpRight :size="15"
      /></a>
    </header>
    <div class="auth-layout">
      <section class="auth-story">
        <span class="eyebrow">YOUR PEOPLE. A LITTLE CLOSER.</span>
        <h1>Good things<br />begin with<br /><em>a little hello.</em></h1>
        <p>
          A considered space for your everyday conversations. Make yourself at
          home.
        </p>
        <div class="auth-illustration" aria-hidden="true">
          <span class="auth-line">hey, you.</span
          ><span class="auth-line mine">hey, you. ♡</span
          ><span class="auth-spark">✳</span>
        </div>
        <a href="/" class="quiet-link"
          ><ArrowLeft :size="15" /> Back to a quieter place</a
        >
      </section>
      <section class="auth-card">
        <div class="auth-card-top">
          <h2>{{ register ? "Create your account" : "Welcome back" }}</h2>
          <p v-if="verificationToken">Sign in to confirm your email address.</p>
          <p v-if="register">You’ll get a LEGO-style profile picture you can change anytime.</p>
        </div>
        <p
          v-if="
            me.error.value instanceof ApiError && me.error.value.status !== 401
          "
          class="error"
          role="status"
        >
          {{ me.error.value.message }}
        </p>
        <form @submit.prevent="submitAuth">
          <label v-if="register" for="username"
            >Username<span class="input-hint">How your people find you</span
            ><input
              id="username"
              aria-label="Username"
              v-model="username"
              required
              minlength="3"
              maxlength="30"
              pattern="[a-zA-Z0-9_]+"
              autocomplete="username"
              placeholder="e.g. alex_lee"
              :disabled="busy" /></label
          ><label v-if="register" for="email"
            >Email address<input
              id="email"
              v-model="email"
              required
              type="email"
              maxlength="254"
              autocomplete="email"
              placeholder="you@example.com"
              :disabled="busy" /></label
          ><label v-else for="identifier"
            >Username or email<input
              id="identifier"
              v-model="identifier"
              required
              type="text"
              minlength="3"
              maxlength="254"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              placeholder="Your username or you@example.com"
              :disabled="busy" /></label
          ><label for="password"
            >Password<span class="password-field"
              ><input
                id="password"
                v-model="password"
                required
                :type="showPassword ? 'text' : 'password'"
                :minlength="register ? 12 : 1"
                maxlength="128"
                :autocomplete="register ? 'new-password' : 'current-password'"
                :placeholder="
                  register ? 'At least 12 characters' : 'Your password'
                "
                :disabled="busy" /><button
                type="button"
                class="icon-button"
                @click="showPassword = !showPassword"
                :aria-label="showPassword ? 'Hide password' : 'Show password'"
              >
                <EyeOff v-if="showPassword" :size="17" /><Eye
                  v-else
                  :size="17"
                /></button></span
          ></label>
          <p v-if="register" class="field-note">
            Username: 3–30 letters, numbers, or underscores.
          </p>
          <p v-if="authError" role="alert" class="error">{{ authError }}</p>
          <button class="button button-dark auth-submit" :disabled="busy">
            <LoaderCircle v-if="busy" :size="17" class="spin" />{{
              busy
                ? "One moment…"
                : register
                  ? "Create your account"
                  : "Sign in"
            }}<ArrowUpRight v-if="!busy" :size="18" />
          </button>
        </form>
        <p v-if="!register" class="auth-switch"><RouterLink to="/account/recover">Forgot password?</RouterLink></p>
        <p class="auth-switch">
          {{
            register ? "Already part of the conversation?" : "New around here?"
          }}
          <button @click="switchAuth" :disabled="busy">
            {{ register ? "Sign in" : "Create an account" }}
          </button>
        </p>
      </section>
    </div>
    <footer class="auth-foot">LESS NOISE. MORE YOU.</footer>
  </main>
  <main v-else class="workspace">
    <div class="message-notification" aria-live="polite">
    <div v-if="notification && isRetained(notification)" class="message-notification-card">
        <RouterLink
          class="message-notification-link"
          :to="{ path: '/app', query: { chat: notification.conversationId } }"
          @click="notification = undefined"
        >
          <MessageCircle :size="18" aria-hidden="true" />
          <span><strong>{{ notificationTitle }}</strong><small>{{ notificationPreview }}</small></span>
        </RouterLink>
        <button type="button" class="icon-button" aria-label="Dismiss message notification" @click="notification = undefined">
          <X :size="16" />
        </button>
      </div>
    </div>
    <aside class="conversation-panel" :class="{ 'mobile-hidden': activeId }">
      <header class="sidebar-brand">
        <RouterLink to="/" class="wordmark"
          ><span class="brand-symbol"><MessageCircle :size="17" /></span
          >TOTO<span class="brand-period">.</span></RouterLink>
        <a
          href="/guide.html"
          class="icon-button"
          title="Read the guide"
          aria-label="Read the guide"
          ><BookOpen :size="17"
        /></a>
      </header>
      <div class="list-header">
        <div>
          <h1>
            Messages
            <span class="count">{{ threads.data.value?.length ?? 0 }}</span>
          </h1>
        </div>
        <button
          class="icon-button new-button"
          aria-label="New conversation"
          title="New conversation"
          @click="openNew"
        >
          <Plus :size="20" />
        </button>
      </div>
      <div v-if="pushConfigured && !pushEnabled && (pushSupported || pushNeedsInstall)" class="notification-prompt">
        <Bell :size="19" aria-hidden="true" />
        <div>
          <strong>Message notifications</strong>
          <p>{{ pushNeedsInstall ? "Install TOTO to get alerts on this device." : "Get alerts for new messages, even when TOTO is closed." }}</p>
          <InstallButton v-if="pushNeedsInstall" />
          <button
            v-else
            type="button"
            class="button button-dark button-small"
            :disabled="pushBusy || !pushReady"
            @click="togglePush"
          >
            {{ pushBusy ? "Turning on…" : "Allow notifications" }}
          </button>
        </div>
      </div>
      <p v-if="pushFeedback" class="notification-prompt-status" role="status">{{ pushFeedback }}</p>
      <div class="search-box">
        <Search :size="16" /><input
          v-model="filter"
          aria-label="Search conversations"
          placeholder="Find a conversation…"
        /><button
          v-if="filter"
          class="clear-button"
          aria-label="Clear conversation search"
          @click="filter = ''"
        >
          <X :size="14" />
        </button>
      </div>
      <div class="section-caption">
        <span>ALL CONVERSATIONS</span
        ><span
          class="connection"
          :class="{ connected: preferences.connection === 'Connected' }"
          role="status"
          ><i></i
          >{{
            preferences.connection === "Connected"
              ? "Live"
              : preferences.connection
          }}</span
        >
      </div>
      <div class="thread-list">
        <div
          v-if="threads.isPending.value"
          class="thread-skeleton"
          v-for="n in 4"
          :key="n"
        >
          <span></span>
          <div><i></i><i></i></div>
        </div>
        <div v-else-if="threads.isError.value" class="empty-small">
          <WifiOff :size="24" />
          <h3>A little trouble connecting.</h3>
          <p>We couldn’t load your conversations.</p>
          <button class="text-button" @click="threads.refetch()">
            <RotateCcw :size="13" /> Try again
          </button>
        </div>
        <template v-else
          ><button
            v-for="thread in filteredThreads"
            :key="thread.id"
            class="thread"
            :class="{ selected: activeId === thread.id }"
            :aria-current="activeId === thread.id ? 'true' : undefined"
            @click="router.push({ path: '/app', query: { chat: thread.id } })"
          >
            <ProfileAvatar :class="hue(title(thread))" :name="title(thread)" :url="thread.type === 'direct' ? thread.peer.avatarUrl : null">
              <i
                v-if="thread.type === 'direct' && online.has(thread.peer.id)"
                class="avatar-status"
                title="Online"
              ></i>
            </ProfileAvatar><span class="thread-info"
              ><strong>{{ title(thread) }}<NameCrown v-if="thread.type === 'direct'" :username="thread.peer.username" /></strong
              ><span>{{
                thread.lastMessage && isRetained({ createdAt: thread.lastMessage.createdAt ?? thread.updatedAt })
                  ? (thread.lastMessage.senderId === me.data.value?.id
                      ? "You: "
                      : "") + (thread.lastMessage.content || "Message deleted")
                  : "Say the first hello"
              }}</span></span
            ><span class="thread-time">
              {{ listDate(thread.updatedAt) }}
              <span
                v-if="unreadCounts.has(thread.id)"
                class="unread-badge"
                :aria-label="`${unreadCounts.get(thread.id)} unread messages`"
              >{{ unreadCounts.get(thread.id) }}</span>
            </span>
          </button>
          <div v-if="!filteredThreads.length" class="empty-small">
            <MessageCircle :size="26" :stroke-width="1.3" />
            <h3>
              {{
                filter
                  ? "No familiar names yet."
                  : "Your next hello starts here."
              }}
            </h3>
            <p>
              {{
                filter
                  ? "Try another name or clear your search."
                  : "Find someone by username and make a little room for conversation."
              }}
            </p>
            <button
              class="text-button"
              @click="filter ? (filter = '') : openNew()"
            >
              {{ filter ? "Clear search" : "Find your people"
              }}<ArrowUpRight :size="14" />
            </button></div
        ></template>
      </div>
      <button type="button" class="device-bridge-button" :disabled="vaultBusy" @click="openVault"><Laptop :size="18" /><span><strong>My devices</strong><small>Phone ↔ laptop · your private space</small></span><ArrowUpRight :size="16" /></button>
      <div v-if="!pushConfigured || !pushNeedsInstall" class="install-row"><InstallButton /></div>
      <div class="list-preferences">
        <ThemePicker />
        <button
          v-if="!pushConfigured && desktopSupported"
          type="button"
          class="icon-button"
          aria-label="Desktop notifications"
          :title="desktopEnabled ? 'Turn off desktop notifications' : 'Turn on desktop notifications'"
          :aria-pressed="desktopEnabled"
          :disabled="requestingPermission"
          @click="toggleDesktopNotifications"
        >
          <Bell v-if="desktopEnabled" :size="17" />
          <BellOff v-else :size="17" />
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="preferences.motion ? 'Pause 3D motion' : 'Enable 3D motion'"
          :aria-pressed="preferences.motion"
          @click="preferences.motion = !preferences.motion"
        >
          <Sparkles :size="17" />
        </button>
      </div>
      <p v-if="desktopStatus" class="desktop-notification-status" role="status">{{ desktopStatus }}</p>
      <footer class="list-footer">
        <button type="button" class="profile-avatar-button" aria-label="Change profile picture" @click="openAvatarPicker">
          <ProfileAvatar class="self-avatar" :name="me.data.value?.username ?? ''" :url="me.data.value?.avatarUrl" />
        </button>
        <div><strong>{{ me.data.value?.displayName ?? me.data.value?.username }}<NameCrown :username="me.data.value?.username" /></strong></div>
        <button class="icon-button" type="button" aria-label="Settings" title="Settings" @click="settingsOpen = true">
          <Settings :size="17" />
        </button>
        <button
          class="icon-button"
          aria-label="Sign out"
          title="Sign out"
          @click="logout"
        >
          <LogOut :size="17" />
        </button>
      </footer>
    </aside>
    <section class="chat-panel" :class="{ 'mobile-hidden': !activeId }" @dragover.prevent @drop.prevent="dropFiles">
      <template v-if="active"
        ><header class="chat-header">
          <button
            class="icon-button back-button"
            aria-label="Back to messages"
            @click="router.push('/app')"
          >
            <ArrowLeft :size="21" /></button
          ><ProfileAvatar class="small" :class="hue(title(active))" :name="title(active)" :url="active.type === 'direct' ? active.peer.avatarUrl : null" />
          <div>
            <h2>{{ title(active) }}<NameCrown v-if="active.type === 'direct'" :username="active.peer.username" /></h2>
            <span class="recipient-status"
              ><template v-if="isTyping">{{
                active.type === "group" ? "Someone is typing…" : "Typing…"
              }}</template
              ><template v-else-if="active.type === 'group'"
                >{{ active.participants?.length ?? 0 }} people in this
                conversation</template
              ><template v-else-if="partnerOnline"
                ><i class="status-dot"></i> Here now</template
              ><template v-else>A little hello goes a long way</template></span
            >
          </div>
          <MoodPicker v-if="active.type !== 'vault'" :key="active.id" />
        </header>
        <div
          v-if="preferences.connection !== 'Connected' && preferences.connection !== 'Connecting'"
          class="connection-banner"
          role="status"
        >
          <LoaderCircle :size="14" class="spin" /> Reconnecting. Your saved
          messages are right here.
        </div>
        <div class="history-wrap">
          <div
            ref="scroll"
            class="message-list"
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="Message history"
            @scroll="onScroll"
          >
            <p class="retention-note">Messages and attachments disappear after 24 hours.</p>
            <button
              v-if="hasOlder"
              class="load-older"
              :disabled="loadingOlder"
              @click="loadOlder"
            >
              <LoaderCircle
                v-if="loadingOlder"
                :size="13"
                class="spin"
              /><RotateCcw v-else :size="13" />{{
                loadingOlder
                  ? "Loading earlier messages…"
                  : "A little further back"
              }}
            </button>
            <div
              v-if="history.isPending.value"
              class="history-loading"
              role="status"
            >
              <LoaderCircle :size="20" class="spin" /> Finding your place…
            </div>
            <div v-else-if="history.isError.value" class="empty-small">
              <WifiOff :size="24" />
              <h3>Let’s try that again.</h3>
              <p>Your messages couldn’t load.</p>
              <button class="text-button" @click="history.refetch()">
                Retry <RotateCcw :size="13" />
              </button>
            </div>
            <div v-else-if="!displayed.length" class="conversation-start">
              <ProfileAvatar class="large" :class="hue(title(active))" :name="title(active)" :url="active.type === 'direct' ? active.peer.avatarUrl : null" /><span class="eyebrow">THE START OF SOMETHING</span>
              <h2>Just say hello.</h2>
              <p>
                This is your space with {{ title(active) }}.<br />A little
                message is all it takes.
              </p>
              <button
                class="starter-chip"
                @click="
                  draft = 'Hey! How’s your day going?';
                  resizeComposer();
                  composer?.focus();
                "
              >
                Hey! How’s your day going? <ArrowUpRight :size="13" />
              </button>
            </div>
            <div
              v-for="group in groups"
              :key="group.date"
              class="message-group"
            >
              <div class="message-date">
                <span>{{ dateLabel(group.date) }}</span>
              </div>
              <div
                v-for="(message, index) in group.messages"
                :key="message.clientMessageId"
                class="message-row"
                :class="{
                  consecutive: group.messages[index - 1]?.senderId === message.senderId,
                  own: message.senderId === me.data.value?.id,
                  deleted: message.deletedAt,
                  pending: message.sequence === Number.MAX_SAFE_INTEGER,
                }"
              >
                <div class="message-stack">
                  <div
                    v-if="
                      active.type === 'group' &&
                      group.messages[index - 1]?.senderId !== message.senderId &&
                      message.senderId !== me.data.value?.id
                    "
                    class="group-sender"
                  >
                    {{
                      message.senderId === active.peer.id
                        ? active.peer.username
                        : "Participant " + message.senderId.slice(-4)
                    }}
                  </div>
                  <div class="message-bubble" :class="{ 'sticker-bubble': message.sticker && !message.deletedAt }"
                    @dblclick="!message.deletedAt && message.sequence !== Number.MAX_SAFE_INTEGER && react(message, '❤️')">
                    <div
                      v-if="message.replyTo && !message.deletedAt"
                      class="quoted-message"
                    >
                      <Reply :size="12" /><span>{{
                        quoted(message.replyTo)?.deletedAt
                          ? "Deleted message"
                          : (quoted(message.replyTo)?.text ?? "Earlier message")
                      }}</span>
                    </div>
                    <p v-if="message.deletedAt" class="deleted-copy">
                      Message deleted
                    </p>
                    <MessageAttachment v-else-if="message.attachments?.[0]?.key.startsWith('media:')" :key="message.id" :message-id="message.id" :attachment="message.attachments[0]" />
                    <MessageSticker v-else-if="message.sticker" :key="message.id" :sticker="message.sticker" />
                    <VoicePlayer v-else-if="message.attachments?.some(a => a.key.startsWith('voice:'))" :key="message.id" :message-id="message.id" />
                    <p v-else>{{ message.text }}</p>
                    <div class="message-meta">
                      <span v-if="message.editedAt && !message.deletedAt"
                        >edited ·</span
                      ><time
                        :datetime="message.createdAt"
                        :title="new Date(message.createdAt).toLocaleString()"
                        >{{ time(message.createdAt) }}</time
                      ><template
                        v-if="message.sequence === Number.MAX_SAFE_INTEGER"
                        ><span v-if="message.failed" class="failed-label"
                          >Not sent</span
                        ><LoaderCircle
                          v-else
                          :size="11"
                          class="spin"
                          aria-label="Sending" /></template
                      ><span v-else-if="message.senderId === me.data.value?.id && !message.deletedAt && seenCount(message)" class="seen-receipt">
                        <CheckCheck :size="14" aria-hidden="true" />
                        {{ active.type === "group" ? `Seen by ${seenCount(message)}` : "Seen" }}
                      </span><Check
                        v-else-if="
                          message.senderId === me.data.value?.id &&
                          !message.deletedAt
                        "
                        :size="12"
                        aria-label="Sent"
                        title="Sent"
                      />
                      <button
                        v-if="!message.deletedAt && message.sequence !== Number.MAX_SAFE_INTEGER"
                        type="button"
                        class="message-action-toggle"
                        aria-label="Message actions"
                        :aria-expanded="messageActionTarget === message.id"
                        @click="toggleMessageActions(message.id, $event)"
                      >
                        <Ellipsis :size="15" />
                      </button>
                    </div>
                  </div>
                  <div v-if="!message.deletedAt && reactionGroups(message).length" class="reaction-pills" aria-label="Message reactions">
                    <button v-for="item in reactionGroups(message)" :key="item.emoji" type="button" :aria-pressed="item.mine" :aria-label="`${item.emoji}, ${item.count} reaction${item.count === 1 ? '' : 's'}${item.mine ? ', yours' : ''}`" :disabled="reacting.has(message.id)" @click="react(message, item.emoji)">{{ item.emoji }} <span>{{ item.count }}</span></button>
                  </div>
                  <Transition name="tray"><div v-if="reactionTarget === message.id && !message.deletedAt" class="reaction-picker" role="group" aria-label="Choose a reaction">
                    <button v-for="emoji in reactionEmoji" :key="emoji" type="button" :aria-label="`React ${emoji}`" :disabled="reacting.has(message.id)" @click="react(message, emoji)">{{ emoji }}</button>
                    <button type="button" aria-label="Close reactions" @click="reactionTarget = ''"><X :size="14" /></button>
                  </div></Transition>
                  <button
                    v-if="message.failed"
                    class="retry"
                    @click="transmit(message)"
                  >
                    <RotateCcw :size="12" /> Couldn’t send. Try again
                  </button>
                  <div
                    v-if="
                      messageActionTarget === message.id &&
                      !message.deletedAt &&
                      message.sequence !== Number.MAX_SAFE_INTEGER
                    "
                    class="message-actions"
                    role="group"
                    aria-label="Actions for this message"
                    @click="messageActionTarget = ''"
                  >
                    <button @click="reactionTarget = reactionTarget === message.id ? '' : message.id" aria-label="React to message" :aria-expanded="reactionTarget === message.id" title="React"><Smile :size="14" /></button>
                    <button
                      @click="selectReply(message)"
                      aria-label="Reply to message"
                      title="Reply"
                    >
                      <Reply :size="14" /></button
                    ><template v-if="message.senderId === me.data.value?.id"
                      ><button
                        v-if="!message.sticker && !message.attachments?.some(a => /^(voice|media):/.test(a.key))"
                        @click="selectEdit(message)"
                        aria-label="Edit message"
                        title="Edit"
                      >
                        <Pencil :size="13" /></button
                      ><button
                        @click="requestDelete(message)"
                        aria-label="Delete message"
                        title="Delete"
                      >
                        <Trash2 :size="13" /></button
                    ></template>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <button v-if="newMessages" class="jump-button" @click="bottom()">
            <ArrowDown :size="15" />{{ newMessages }} new
            {{ newMessages === 1 ? "message" : "messages" }}
          </button>
        </div>
        <div class="composer-area">
          <div class="typing-line" aria-live="polite">
            <template v-if="isTyping"
              ><span class="typing-dots"><i></i><i></i><i></i></span
              >{{
                active.type === "group" ? "Someone" : active.peer.username
              }}
              is typing</template
            >
          </div>
          <p v-if="error" class="error dismissible" role="alert">
            {{ error
            }}<button
              class="clear-button"
              aria-label="Dismiss error"
              @click="error = ''"
            >
              <X :size="15" />
            </button>
          </p>
          <div v-if="editing || replying" class="composer-context">
            <Pencil v-if="editing" :size="16" /><Reply v-else :size="16" />
            <div>
              <strong>{{
                editing
                  ? "Editing your message"
                  : "Replying to " +
                    (replying?.senderId === me.data.value?.id
                      ? "yourself"
                      : title(active))
              }}</strong><span>{{ (editing ?? replying)?.text }}</span>
            </div>
            <button
              class="icon-button"
              aria-label="Cancel reply or edit"
              @click="cancelContext"
            >
              <X :size="16" />
            </button>
          </div>
          <StickerTray v-if="stickerTrayUsed && !editing && !emojiOpen" :key="activeId" :text="draft" :open="stickersOpen" :disabled="stickerSending" @select="sendSticker" @close="stickersOpen = false" />
          <div v-if="suggestion && !emojiOpen && !editing && !stickersOpen" class="expression-suggestions" aria-label="Suggested emoji">
            <span>{{ suggestion.label }}</span>
            <button v-for="emoji in suggestion.emoji" :key="emoji" type="button" :aria-label="`Insert ${emoji}`" @click="insertEmoji(emoji)">{{ emoji }}</button>
          </div>
          <div v-if="emojiOpen" id="emoji-picker" class="emoji-picker" role="group" aria-label="Choose an emoji">
            <button v-for="emoji in emojiPalette" :key="emoji" type="button" :aria-label="`Insert ${emoji}`" @click="insertEmoji(emoji)">{{ emoji }}</button>
          </div>
          <div id="upload-queue"></div>
          <div v-if="active.type === 'vault'" class="bridge-note"><Laptop :size="14" />Sign in to this account on your other device. Files appear here; tap download to save them.</div>
          <div class="composer-tools">
            <button type="button" class="icon-button" aria-label="Choose emoji" :aria-expanded="emojiOpen" aria-controls="emoji-picker" @click="emojiOpen = !emojiOpen; stickersOpen = false"><Smile :size="20" /></button>
            <button type="button" class="icon-button" aria-label="Choose stickers" :aria-expanded="stickersOpen" :disabled="!!editing" @click="stickersOpen = !stickersOpen; emojiOpen = false"><StickerIcon :size="20" /></button>
            <AttachmentUploader ref="attachmentUploader" :key="activeId" :conversation-id="activeId" @sent="voiceSent" @error="error = $event" />
            <span>Say it your way</span>
            <VoiceRecorder :key="activeId" :conversation-id="activeId" @sent="voiceSent" @error="error = $event" />
          </div>
          <form class="composer" @submit.prevent="send">
            <textarea
              ref="composer"
              v-model="draft"
              aria-label="Message"
              :placeholder="
                editing ? 'Make a little change…' : 'A little message…'
              "
              maxlength="4000"
              rows="1"
              @input="onDraftInput"
              @paste="pasteFiles"
              :enterkeyhint="preferences.enterToSend ? 'send' : 'enter'"
              @keydown.enter.exact="onComposerEnter"
              @keydown.esc="cancelContext"
            /><button
              class="send-button"
              type="submit"
              @pointerdown="preserveComposerFocus"
              :aria-label="editing ? 'Save edit' : 'Send message'"
              :disabled="!draft.trim() || busy"
            >
              <LoaderCircle v-if="busy" :size="18" class="spin" /><Check
                v-else-if="editing"
                :size="18"
              /><ArrowUp v-else :size="20" />
            </button>
          </form>
          <div class="composer-caption">
            <span v-if="preferences.enterToSend"
              >Enter to {{ editing ? "save" : "send" }}
              <span class="caption-dot">·</span> Shift + Enter for a new
              line</span
            ><span>{{ draft.length.toLocaleString() }} / 4,000</span>
          </div>
        </div></template
      >
      <div v-else class="welcome">
        <div class="welcome-art">
          <span class="welcome-circle"></span
          ><span class="welcome-bubble first">hey, you.</span
          ><span class="welcome-bubble second">hey, you. ♡</span
          ><span class="welcome-spark">✳</span>
        </div>
        <span class="eyebrow">A QUIETER PLACE TO KEEP IN TOUCH</span>
        <h1>A little space.<br /><em>A lot of connection.</em></h1>
        <p>
          Choose a familiar name, or find someone new.<br />Good conversations
          start with a little hello.
        </p>
        <button class="button button-dark" @click="openNew">
          Start a conversation <Plus :size="17" /></button
        ><a href="/guide.html" class="welcome-guide"
          >Need a hand? Read the guide <ArrowUpRight :size="13" /></a
        ><span class="welcome-bottom">LESS NOISE. MORE YOU.</span
        ><button
          v-if="activeId"
          class="text-button back-button"
          @click="router.push('/app')"
        >
          <ArrowLeft :size="15" /> Back to messages
        </button>
      </div>
    </section>
    <AccountSettings
      v-if="me.data.value && settingsOpen"
      @closed="settingsOpen = false"
      :user="me.data.value"
      :verification-token="verificationToken"
      @saved="saveAccount"
      @verified="verificationToken = ''"
      @signed-out="finishSignOut"
      @avatar="openAvatarPicker"
    >
      <template #notifications>
        <section class="notification-settings">
          <h3>Notifications</h3>
          <p v-if="pushFeedback" role="status">{{ pushFeedback }}</p>
          <p v-else-if="pushConfigured && pushEnabled">Message notifications are on for this device.</p>
          <p v-else-if="pushConfigured">Get alerts for new messages, even when TOTO is closed.</p>
          <p v-else>Background alerts are unavailable on this server.</p>
          <InstallButton v-if="pushNeedsInstall" />
          <p v-if="pushConfigured && pushNeedsInstall">Open TOTO from your Home Screen to allow notifications.</p>
          <p v-else-if="pushConfigured && !pushSupported">Open the HTTPS site in a browser that supports push notifications.</p>
          <button
            v-else-if="pushConfigured"
            type="button"
            class="button button-dark"
            :disabled="pushBusy || !pushReady"
            @click="togglePush"
          >
            {{ pushEnabled ? "Turn off notifications" : "Allow notifications" }}
          </button>
          <label class="sound-toggle">
            <input v-model="preferences.messageSound" type="checkbox" />
            Play a sound while TOTO is open
          </label>
          <button v-if="preferences.messageSound" type="button" class="text-button" @click="previewMessageSound">
            Preview sound
          </button>
          <p v-if="soundFeedback" role="status">{{ soundFeedback }}</p>
        </section>
      </template>
    </AccountSettings>
    <dialog ref="avatarDialog" class="modal avatar-dialog" aria-labelledby="avatar-dialog-title"
      @close="clearAvatarPreview" @cancel="avatarSaving && $event.preventDefault()"
    >
      <header>
        <h2 id="avatar-dialog-title">Profile picture</h2>
        <button type="button" class="icon-button" aria-label="Close profile picture picker" :disabled="avatarSaving" @click="avatarDialog?.close()">
          <X :size="18" />
        </button>
      </header>
      <input ref="avatarInput" hidden type="file" accept="image/*" @change="previewAvatar" />
      <div v-if="avatarPreview" class="avatar-preview">
        <img :src="avatarPreview.url" alt="Profile picture preview" />
        <div class="avatar-preview-actions">
          <button type="button" class="button button-dark" :disabled="avatarSaving || avatarPreparing" @click="saveProfilePhoto">
            Save photo
          </button>
          <button type="button" class="button button-outline" :disabled="avatarSaving || avatarPreparing" @click="avatarInput?.click()">
            Choose another
          </button>
          <button type="button" class="text-button" :disabled="avatarSaving" @click="clearAvatarPreview(); avatarError = ''">
            Discard preview
          </button>
        </div>
      </div>
      <button v-else type="button" class="button button-dark upload-profile-photo" :disabled="avatarSaving || avatarPreparing" @click="avatarInput?.click()">
        <ImagePlus :size="18" aria-hidden="true" /> Upload photo
      </button>
      <div v-if="!avatarPreview" class="profile-avatar-options" role="group" aria-label="Profile pictures" :aria-busy="avatarSaving">
        <button v-for="avatar in profileAvatars" :key="avatar.url" type="button"
          :aria-pressed="me.data.value?.avatarUrl === avatar.url" :disabled="avatarSaving || avatarPreparing" @click="saveAvatar(avatar.url)">
          <ProfileAvatar :name="avatar.name" :url="avatar.url" />
          <span>{{ avatar.name }}</span>
          <Check v-if="me.data.value?.avatarUrl === avatar.url" class="profile-avatar-selected" :size="14" aria-hidden="true" />
        </button>
      </div>
      <p v-if="avatarError" class="error" role="alert">{{ avatarError }}</p>
      <p v-if="avatarPreparing" role="status">Preparing photo…</p>
      <p v-else-if="avatarSaving" role="status">Saving profile picture…</p>
      <button v-if="!avatarPreview && me.data.value?.avatarUrl" type="button" class="button button-outline"
        :disabled="avatarSaving || avatarPreparing" @click="saveAvatar(null)">Use initials</button>
    </dialog>
    <dialog
      ref="newChatDialog"
      class="modal"
      aria-labelledby="new-conversation-title"
      @click="$event.target === $event.currentTarget && newChatDialog?.close()"
    >
      <header>
        <span class="eyebrow">MAKE A LITTLE CONNECTION</span
        ><button
          class="icon-button"
          aria-label="Close new conversation"
          @click="newChatDialog?.close()"
        >
          <X :size="18" />
        </button>
      </header>
      <h2 id="new-conversation-title">
        A familiar name.<br />A fresh conversation.
      </h2>
      <p>Find someone by their username. They’ll need a TOTO account too.</p>
      <form class="search-box modal-search" @submit.prevent="findUsers">
        <Search :size="17" /><input
          ref="searchInput"
          v-model="search"
          aria-label="Username to search"
          placeholder="Type a username…"
          minlength="2"
          maxlength="30"
          required
        /><button
          class="search-submit"
          :disabled="searching || search.trim().length < 2"
        >
          <LoaderCircle v-if="searching" :size="16" class="spin" /><ArrowUpRight
            v-else
          /><span>Search</span>
        </button>
      </form>
      <span class="field-note"
        >At least 2 characters. Search by the start of a username.</span
      >
      <div class="search-results" aria-live="polite">
        <p v-if="searching" class="search-state">Finding your people…</p>
        <button
          v-for="user in searchResults"
          :key="user.id"
          class="thread result-thread"
          :disabled="!!starting"
          @click="startChat(user)"
        >
          <ProfileAvatar :class="hue(user.username)" :name="user.username" :url="user.avatarUrl" /><span class="thread-info"
            ><strong>{{ user.username }}<NameCrown :username="user.username" /></strong>
            ><span>Start your conversation</span></span
          ><LoaderCircle
            v-if="starting === user.id"
            :size="17"
            class="spin"
          /><Plus v-else :size="17" />
        </button>
        <p v-if="searched && !searchResults.length" class="search-state">
          No one by that name yet.<br /><span
            >Try a different username or invite them to register.</span
          >
        </p>
        <p v-if="searchError" role="alert" class="error">{{ searchError }}</p>
      </div>
      <div class="modal-note">
        <MessageCircle :size="14" /> An old friend. A new hello.
      </div>
    </dialog>
    <dialog
      ref="deleteDialog"
      class="modal confirm-modal"
      aria-labelledby="delete-message-title"
      @click="
        !deleting &&
        $event.target === $event.currentTarget &&
        deleteDialog?.close()
      "
    >
      <span class="delete-icon"><Trash2 :size="22" /></span>
      <h2 id="delete-message-title">Delete this message?</h2>
      <p>
        The message content will be removed for everyone. You can’t undo this.
      </p>
      <div class="confirm-actions">
        <button
          class="button button-outline"
          :disabled="deleting"
          @click="deleteDialog?.close()"
        >
          Keep message</button
        ><button
          class="button button-danger"
          :disabled="deleting"
          @click="confirmDelete"
        >
          <LoaderCircle v-if="deleting" class="spin" :size="15" />{{
            deleting ? "Deleting…" : "Delete message"
          }}
        </button>
      </div>
    </dialog>
  </main>
</template>

<style src="./chat-layout.css"></style>

<style scoped>
.upload-profile-photo { min-height: 44px; margin-bottom: 1rem; }
.avatar-preview { display: grid; justify-items: center; gap: 1rem; }
.avatar-preview img { width: 8rem; height: 8rem; border-radius: 50%; object-fit: cover; }
.avatar-preview-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: .5rem; }
.avatar-preview-actions button { min-height: 44px; }
.seen-receipt { display: inline-flex; align-items: center; gap: .2rem; font-weight: 650; }
.notification-prompt {
  display: flex;
  gap: 10px;
  margin: 0 18px 12px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--soft);
  color: var(--text);
}
.notification-prompt > svg { flex-shrink: 0; color: var(--accent); }
.notification-prompt strong { font-size: .875rem; }
.notification-prompt p { margin: 3px 0 8px; font-size: .8125rem; color: var(--muted); }
.notification-prompt .button { min-height: 44px; white-space: normal; }
.notification-prompt-status { margin: 0 18px 10px; color: var(--muted); font-size: .8125rem; }
.notification-settings {
  display: grid;
  gap: .7rem;
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--line);
}
.notification-settings h3, .notification-settings p { margin: 0; }
.notification-settings .sound-toggle { display: flex; align-items: center; gap: .5rem; }
.notification-settings button { justify-self: start; }
.unread-badge {
  display: table;
  margin: 4px 0 0 auto;
  min-width: 1.35rem;
  padding: 2px 5px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  text-align: center;
  font-weight: 700;
}
.install-row:has(button) {
  margin: 4px 18px 8px;
}
.install-row :deep(.install-button) {
  width: 100%;
}
.desktop-notification-status {
  margin: 0 16px 8px;
  color: var(--text);
  font-size: 0.8rem;
}
.message-notification {
  position: fixed;
  z-index: 40;
  inset-block-start: max(1rem, env(safe-area-inset-top));
  inset-inline-end: 1rem;
  width: min(22rem, calc(100% - 2rem));
  pointer-events: none;
}
.message-notification-card {
  display: flex;
  align-items: center;
  padding: 0.35rem;
  border: 1px solid var(--line);
  border-radius: 0.9rem;
  background: var(--surface);
  box-shadow: 0 6px 24px color-mix(in srgb, var(--text) 15%, transparent);
  pointer-events: auto;
}
.message-notification-link {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  padding: 0.5rem;
  color: var(--text);
  text-decoration: none;
}
.message-notification-link svg {
  flex: none;
  color: var(--accent);
}
.message-notification-link span {
  min-width: 0;
}
.message-notification-link strong,
.message-notification-link small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.message-notification-link small {
  color: var(--muted);
}
</style>
