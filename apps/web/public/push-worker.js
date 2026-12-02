self.addEventListener("push", event => {
  let conversationId;
  try {
    conversationId = event.data?.json()?.conversationId;
  } catch {
    // A malformed payload can still open the inbox.
  }
  if (!/^[a-f0-9]{24}$/.test(conversationId ?? "")) conversationId = undefined;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const chatOpen = windows.some(client =>
      client.visibilityState === "visible" && new URL(client.url).pathname === "/app",
    );
    await self.registration.showNotification("TOTO", {
      body: "You have a new message.",
      icon: "/gather-192.png",
      tag: conversationId ? `toto-${conversationId}` : "toto-inbox",
      data: { conversationId },
      ...(chatOpen ? { silent: true } : {}),
    });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const conversationId = event.notification.data?.conversationId;
  const path = /^[a-f0-9]{24}$/.test(conversationId ?? "")
    ? `/app?chat=${conversationId}`
    : "/app";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).pathname === "/app");
    if (existing) {
      const target = new URL(path, self.location.origin).href;
      const client = existing.url === target ? existing : await existing.navigate(target);
      if (client) return client.focus();
    }
    return self.clients.openWindow(path);
  })());
});
