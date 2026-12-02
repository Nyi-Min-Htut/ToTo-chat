import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { api } from "./api";
import { appleMobile, appInstalled } from "./install";

interface PushStatus {
  publicKey: string | null;
  enabled: boolean;
}

export function usePushNotifications(signedIn: Readonly<Ref<boolean>>) {
  const supported = window.isSecureContext && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
  const needsInstall = computed(() => appleMobile && !appInstalled.value);
  const registration = shallowRef<ServiceWorkerRegistration>();
  const status = ref<PushStatus>();
  const busy = ref(false);
  const feedback = ref("");
  const enabled = computed(() => status.value?.enabled ?? false);

  watch(signedIn, async (signedIn, _, onCleanup) => {
    let cancelled = false;
    onCleanup(() => { cancelled = true; });
    registration.value = undefined;
    status.value = undefined;
    feedback.value = "";
    if (!signedIn) return;
    try {
      const result = await api<PushStatus>("/push");
      if (cancelled) return;
      status.value = result;
      if (!result.publicKey || !supported || needsInstall.value) return;
      await navigator.serviceWorker.register("/push-worker.js");
      const worker = await navigator.serviceWorker.ready;
      const subscription = await worker.pushManager.getSubscription();
      if (cancelled) return;
      registration.value = worker;
      if (result.enabled && !subscription) {
        await api("/push", { method: "DELETE" });
        if (!cancelled) status.value = { ...result, enabled: false };
      }
    } catch {
      if (!cancelled && status.value?.publicKey) feedback.value = "Could not set up notifications on this device.";
    }
  }, { immediate: true });

  async function toggle() {
    const current = status.value;
    const worker = registration.value;
    if (needsInstall.value) {
      feedback.value = "Add TOTO to your Home Screen in Safari, then open it there and enable notifications.";
      return;
    }
    if (busy.value || !current?.publicKey || !worker) return;
    feedback.value = "";
    busy.value = true;
    try {
      if (current.enabled) {
        await api("/push", { method: "DELETE" });
        status.value = { ...current, enabled: false };
        const subscription = await worker.pushManager.getSubscription();
        await subscription?.unsubscribe();
        return;
      }
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") {
        feedback.value = permission === "denied"
          ? "Allow notifications for TOTO in your device or browser settings."
          : "Tap Allow notifications again and choose Allow.";
        return;
      }
      const applicationServerKey = Uint8Array.from(
        atob(current.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
        character => character.charCodeAt(0),
      );
      const subscription = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      const { endpoint, keys } = subscription.toJSON();
      await api("/push", { method: "POST", body: JSON.stringify({ endpoint, keys }) });
      status.value = { ...current, enabled: true };
      feedback.value = "Message notifications are on for this device.";
    } catch {
      feedback.value = Notification.permission === "denied"
        ? "Allow notifications for TOTO in your device or browser settings."
        : "Could not update notifications. Try again.";
    } finally {
      busy.value = false;
    }
  }

  return { supported, ready: computed(() => !!registration.value), configured: computed(() => !!status.value?.publicKey), needsInstall, enabled, busy, feedback, toggle };
}
