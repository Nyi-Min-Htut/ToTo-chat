// Browser interaction smoke test with API fixtures; this does not exercise MongoDB.
// Start Vite on :3000 and a separate Chrome with --remote-debugging-port=9223.
const endpoint = process.env.CHROME_DEBUG_URL ?? 'http://127.0.0.1:9223';
const webOrigin = process.env.UI_TEST_ORIGIN ?? 'http://localhost:3000';
const target = await (await fetch(`${endpoint}/json/new?about:blank`, { method: 'PUT' })).json() as { webSocketDebuggerUrl: string; id: string };
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = reject; });
let sequence = 0;
const pending = new Map<number, { resolve: (value: any) => void; reject: (reason: unknown) => void }>();
const failures: string[] = [];
function cdp(method: string, params: object = {}): Promise<any> {
  const id = ++sequence;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
}
const user = { id: '111111111111111111111111', username: 'alice', avatarUrl: null as string | null };
const peer = { id: '222222222222222222222222', username: 'jamie', avatarUrl: '/avatars/astronaut.jpg' };
const threadId = '333333333333333333333333';
const now = new Date().toISOString();
const messages: any[] = [];
const expiredMessage = {
  id: 'aaaaaaaaaaaaaaaaaaaaaaaa', conversationId: threadId, senderId: peer.id,
  text: 'Expired history fixture', sequence: 1, clientMessageId: crypto.randomUUID(),
  createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
};
let forceExpiredSession = false;
let refreshCalls = 0;
let vaultCreated = false;
const vaultId = '777777777777777777777777';
const fileSessionId = '888888888888888888888888';
let fileInfo: any;
const receivedChunks = new Set<number>();
const chunkRequests = new Map<number, number>();
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPp0AAAAASUVORK5CYII=';
let uploads = 0;
let recordedBase64 = "";
const voiceIds: string[] = [];
socket.onmessage = async event => {
  const message = JSON.parse(String(event.data));
  if (message.id) {
    const task = pending.get(message.id); pending.delete(message.id);
    if (message.error) task?.reject(message.error); else task?.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.text);
  else if (message.method === 'Fetch.requestPaused') {
    const { requestId, request } = message.params;
    const url = new URL(request.url);
    let body: unknown = {};
    if (url.pathname === '/api/auth/me' && forceExpiredSession) {
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: 401, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ error: 'Session expired', code: 401 })).toString('base64') }); return;
    }
    if (url.pathname === '/api/auth/refresh') {
      refreshCalls++; forceExpiredSession = false;
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ accessToken: 'fixture-access' })).toString('base64') }); return;
    }
    if (url.pathname.endsWith('/file')) {
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: pngBase64 });
      return;
    }
    if (url.pathname.endsWith('/voice') && request.method === 'GET') {
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'audio/webm' }], body: recordedBase64 });
      return;
    }
    if (url.pathname === '/api/auth/me') body = user;
    else if (url.pathname === '/api/users/me' && request.method === 'PATCH') {
      user.avatarUrl = JSON.parse(request.postData).avatarUrl;
      body = user;
    }
    else if (url.pathname === '/api/conversations') body = [{ id: threadId, type: 'direct', peer, updatedAt: now }, ...(vaultCreated ? [{ id: vaultId, type: 'vault', name: 'My devices', peer: user, updatedAt: now }] : [])];
    else if (url.pathname === '/api/conversations/vault') { vaultCreated = true; body = { id: vaultId, type: 'vault', name: 'My devices', peer: user, updatedAt: now }; }
    else if (url.pathname.endsWith('/uploads')) {
      fileInfo = JSON.parse(request.postData);
      body = { id: fileSessionId, chunkSize: 1048576, status: 'uploading', received: [...receivedChunks] };
    } else if (url.pathname.includes('/chunks/')) {
      const index = Number(url.pathname.split('/').at(-1));
      chunkRequests.set(index, (chunkRequests.get(index) ?? 0) + 1);
      if (index === 1 && chunkRequests.get(index) === 1) {
        await cdp('Fetch.fulfillRequest', { requestId, responseCode: 503, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ error: 'Simulated file network failure' })).toString('base64') }); return;
      }
      receivedChunks.add(index); body = { ok: true };
    } else if (url.pathname.endsWith('/complete')) {
      const saved = { id: '999999999999999999999999', conversationId: threadId, senderId: user.id, text: fileInfo.name, clientMessageId: fileInfo.clientMessageId, createdAt: now, sequence: messages.length + 1, attachments: [{ key: `media:${fileSessionId}`, name: fileInfo.name, size: fileInfo.size, mimeType: 'image/png' }] };
      messages.push(saved); body = saved;
    }
    else if (url.pathname.endsWith('/voice') && request.method === 'POST') {
      uploads++;
      voiceIds.push(url.searchParams.get('clientMessageId')!);
      if (uploads === 1) {
        await cdp('Fetch.fulfillRequest', { requestId, responseCode: 503, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ error: 'Temporary test failure' })).toString('base64') });
        return;
      }
      const saved = { id: '444444444444444444444444', conversationId: threadId, senderId: user.id, text: 'Voice message', sequence: messages.length + 1, clientMessageId: url.searchParams.get('clientMessageId'), createdAt: now, attachments: [{ key: 'voice:555555555555555555555555', name: 'Voice message', mimeType: 'audio/webm', size: 100 }] };
      messages.push(saved); body = saved;
    } else if (url.pathname.endsWith('/reaction')) {
      const id = url.pathname.split('/').at(-2);
      const saved = messages.find(item => item.id === id);
      const { emoji } = JSON.parse(request.postData);
      await Bun.sleep(700);
      saved.reactions = emoji ? [{ userId: user.id, emoji }] : [];
      body = saved;
    } else if (url.pathname.endsWith('/messages')) {
      if (request.method === 'POST') {
        const input = JSON.parse(request.postData);
        const saved = { ...input, id: String(messages.length + 6).padStart(24, '6'), conversationId: threadId, senderId: user.id, sequence: messages.length + 1, createdAt: now };
        messages.push(saved); body = saved;
      } else body = { items: [expiredMessage, ...messages], nextCursor: null, hasMore: false };
    }
    await cdp('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
  }
};
async function evaluate(expression: string) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function waitFor(expression: string) {
  for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await Bun.sleep(100); }
  throw new Error(`Timed out: ${expression}`);
}
function assert(value: unknown, label: string) { if (!value) throw new Error(label); console.log(`PASS ${label}`); }
try {
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Fetch.enable', { patterns: [{ urlPattern: `${webOrigin}/api/*` }] });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `const createObjectURL = URL.createObjectURL.bind(URL); window.__recordedBlobs = new Map(); URL.createObjectURL = blob => { const url = createObjectURL(blob); if (blob.type.startsWith('audio/')) window.__recordedBlobs.set(url, blob); return url; }; window.WebSocket = class { static OPEN = 1; static CONNECTING = 0; static CLOSED = 3; readyState = 1; constructor(url) { if (url.includes('/api/ws')) { window.__gatherSocket = this; window.__socketCount = (window.__socketCount || 0) + 1; } setTimeout(() => this.onmessage?.({ data: JSON.stringify({type:'ready',onlineUserIds:['${peer.id}']}) }), 100); } send() {} close() { this.readyState = 3; } };` });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.navigate', { url: `${webOrigin}/app?chat=${threadId}` });
  await waitFor(`!!document.querySelector('textarea')`);
  await evaluate(`document.fonts.load('400 16px "Google Sans Flex"')`);
  assert(await evaluate(`getComputedStyle(document.querySelector('textarea')).fontFamily.includes('Google Sans Flex') && [...document.fonts].some(font => font.family.includes('Google Sans Flex') && font.status === 'loaded')`), 'chat loads and uses the self-hosted Google Sans Flex font');
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), 'mobile chat fits 375px');
  assert(await evaluate(`(() => {
    const picker = document.querySelector('.chat-header .mood-picker summary');
    return picker?.textContent.trim() === 'Mood' &&
      getComputedStyle(picker).opacity === '1' && picker.getBoundingClientRect().height >= 44;
  })()`), 'chat header shows a visible Mood menu with a mobile touch target');
  for (const mood of ['Angry', 'Sad', 'Calm', 'Happy']) {
    assert(await evaluate(`(() => {
      document.querySelector('.mood-picker summary').click();
      [...document.querySelectorAll('.mood-options button')]
        .find(button => button.textContent.trim().endsWith('${mood}')).click();
      return Promise.resolve().then(() => {
        const effect = document.querySelector('.mood-effect');
        return effect?.dataset.mood === '${mood}' &&
          effect.getBoundingClientRect().height === innerHeight &&
          effect.getBoundingClientRect().width === innerWidth &&
          getComputedStyle(effect).pointerEvents === 'none';
      });
    })()`), `${mood} fills the screen without blocking chat controls`);
    if (mood === 'Angry') {
      assert(await evaluate(`(() => {
        const effect = document.querySelector('.mood-effect[data-mood="Angry"]');
        const flame = effect?.querySelector('.anger-flame');
        return flame?.children.length === 2 &&
          getComputedStyle(flame).animationName.includes('flame-pulse') &&
          getComputedStyle(effect).backgroundImage.includes('linear-gradient') &&
          !effect.querySelector('i');
      })()`), 'angry shows a pulsing cartoon flame and a fire-colored screen');
    }
  }
  assert(await evaluate(`(() => {
    const effect = document.querySelector('.mood-effect[data-mood="Happy"]');
    const left = effect?.querySelector('[data-side="left"]');
    const right = effect?.querySelector('[data-side="right"]');
    return left && right && getComputedStyle(left).left === '0px' &&
      getComputedStyle(right).right === '0px' && getComputedStyle(left).animationName.includes('side-burst');
  })()`), 'happy confetti launches from both screen edges');
  await Bun.sleep(3100);
  assert(await evaluate(`!document.querySelector('.mood-effect')`), 'mood effect clears after three seconds');
  await waitFor(`window.__gatherSocket && !document.querySelector('.connection-banner')`);
  forceExpiredSession = true;
  await evaluate(`window.__oldSocket = window.__gatherSocket; window.__oldSocket.readyState = 3; window.__oldSocket.onclose({ code: 1006 })`);
  await waitFor(`window.__gatherSocket !== window.__oldSocket && !document.querySelector('.connection-banner')`);
  assert(refreshCalls === 1, 'abnormal WebSocket close refreshes an expired session and reconnects');
  const socketsBeforeStaleClose = await evaluate(`window.__socketCount`);
  await evaluate(`window.__oldSocket.onclose({ code: 1006 })`);
  await Bun.sleep(1000);
  assert(await evaluate(`window.__socketCount`) === socketsBeforeStaleClose, 'stale socket callbacks do not create duplicate connections');
  await evaluate(`document.querySelector('textarea').value = 'hehe'; document.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true }))`);
  await waitFor(`!!document.querySelector('.expression-suggestions button')`);
  await evaluate(`document.querySelector('.expression-suggestions button').click()`);
  assert(await evaluate(`document.querySelector('textarea').value.includes('😂')`), 'hehe suggests an emoji and inserts it');
  await evaluate(`document.querySelector('[aria-label="Choose emoji"]').click()`);
  await waitFor(`document.querySelectorAll('.emoji-picker button').length === 24`);
  assert(true, 'emoji picker opens with 24 choices');
  await evaluate(`document.querySelector('[aria-label="Choose emoji"]').click()`);
  await evaluate(`document.querySelector('.composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))`);
  await waitFor(`document.querySelector('.message-bubble')?.textContent.includes('hehe')`);
  assert(await evaluate(`!document.querySelector('.message-list').textContent.includes('Expired history fixture')`), 'chat hides cached messages older than 24 hours');
  assert(messages.length === 1, 'emoji message sends once through fixture transport');
  await evaluate(`document.querySelector('textarea').value = 'hehe'; document.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true }))`);
  await waitFor(`!!document.querySelector('[aria-label="Send Hehe! sticker"]')`);
  assert(await evaluate(`!document.querySelector('[aria-label="Filter built-in stickers"]')`), 'typing automatically suggests stickers without opening search');
  await evaluate(`document.querySelector('[aria-label="Send Hehe! sticker"]').click()`);
  await waitFor(`!!document.querySelector('.sticker-bubble')`);
  assert(messages.length === 2 && messages[1].sticker.id === 'hehe', 'suggested sticker sends structured metadata');
  await Bun.sleep(350);
  assert(await evaluate(`!document.querySelector('.message-actions') && !!document.querySelector('.message-action-toggle')`), 'mobile messages keep actions collapsed by default');
  const chatCapture = await cdp('Page.captureScreenshot', { format: 'png' });
  await Bun.write('/tmp/gather-sticker-chat.png', Buffer.from(chatCapture.data, 'base64'));
  assert(await evaluate(`document.querySelector('textarea').value === 'hehe'`), 'sending a sticker preserves the text draft');
  await evaluate(`document.querySelector('textarea').value = ''; document.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[aria-label="Choose stickers"]').click()`);
  await waitFor(`document.querySelectorAll('.sticker-grid button').length === 12`);
  assert(true, 'sticker shelf contains twelve built-in designs');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 420, deviceScaleFactor: 1, mobile: true });
  assert(await evaluate(`document.querySelector('.composer').getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth`), 'composer remains visible in short mobile viewport');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('[aria-label="Close stickers"]').click(); document.querySelector('.message-action-toggle').click()`);
  await waitFor(`!!document.querySelector('[aria-label="React to message"]')`);
  await evaluate(`document.querySelector('[aria-label="React to message"]').click()`);
  await waitFor(`!!document.querySelector('[aria-label="React ❤️"]')`);
  await evaluate(`document.querySelector('[aria-label="React ❤️"]').click()`);
  await waitFor(`!!document.querySelector('.reaction-pills button[aria-pressed="true"]:disabled')`);
  assert(true, 'message reaction appears before the server response');
  await waitFor(`!!document.querySelector('.reaction-pills button[aria-pressed="true"]:enabled')`);
  await evaluate(`document.querySelector('.reaction-pills button').click()`);
  await waitFor(`!document.querySelector('.reaction-pills button')`);
  assert(true, 'tapping your reaction removes it');
  await evaluate(`document.querySelector('[aria-label="Record a voice message"]').click()`);
  await waitFor(`!!document.querySelector('.recording-status')`);
  await Bun.sleep(1100);
  await evaluate(`document.querySelector('[aria-label="Stop recording and preview"]').click()`);
  await waitFor(`!!document.querySelector('audio[aria-label="Preview your voice message"]')`);
  await waitFor(`document.querySelector('audio[aria-label="Preview your voice message"]').readyState >= 1`);
  recordedBase64 = await evaluate(`(async () => { const bytes = new Uint8Array(await window.__recordedBlobs.get(document.querySelector('audio[aria-label="Preview your voice message"]').src).arrayBuffer()); return btoa(String.fromCharCode(...bytes)); })()`);
  assert(true, 'microphone capture stops and creates a playable preview');
  await evaluate(`document.querySelector('[aria-label="Send voice message"]').click()`);
  await waitFor(`document.body.textContent.includes('Temporary test failure')`);
  assert(await evaluate(`!!document.querySelector('audio[aria-label="Preview your voice message"]')`), 'failed voice upload preserves preview for retry');
  await evaluate(`document.querySelector('[aria-label="Send voice message"]').click()`);
  await waitFor(`!!document.querySelector('.voice-player')`);
  assert(uploads === 2 && voiceIds[0] === voiceIds[1], 'voice retry reuses identifier and produces one voice message');
  await evaluate(`document.querySelector('.voice-load').click()`);
  await waitFor(`document.querySelector('.voice-player audio')?.readyState >= 1`);
  assert(true, 'received recording loads into a playable audio control');
  await evaluate(`(() => {
    const bytes = new Uint8Array(1048576 + 128);
    const png = atob('${pngBase64}'); for (let i = 0; i < png.length; i++) bytes[i] = png.charCodeAt(i);
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'bridge-test.png', { type: 'image/png' }));
    const input = document.querySelector('input[aria-label="Select files"]'); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(`document.body.textContent.includes('Simulated file network failure')`);
  await waitFor(`!!document.querySelector('[aria-label="Resume upload"]')`);
  await evaluate(`document.querySelector('[aria-label="Resume upload"]').click()`);
  await waitFor(`!!document.querySelector('.message-attachment')`);
  assert(chunkRequests.get(0) === 1 && chunkRequests.get(1) === 2, 'failed file transfer resumes without resending a completed chunk');
  await waitFor(`document.querySelector('.message-attachment img')?.naturalWidth > 0`);
  assert(await evaluate(`!!document.querySelector('.message-attachment [aria-label="Save bridge-test.png to this device"]')`), 'attachment exposes an explicit save-to-device control');
  await evaluate(`document.querySelector('[aria-label="Back to messages"]').click()`);
  await waitFor(`!document.querySelector('.conversation-panel').classList.contains('mobile-hidden')`);
  assert(await evaluate(`document.querySelector('.thread .avatar img')?.getAttribute('src') === '/avatars/astronaut.jpg'`), 'conversation list shows the peer’s LEGO-style picture');
  await evaluate(`document.querySelector('.profile-avatar-button').click()`);
  await waitFor(`document.querySelector('.avatar-dialog[open] .profile-avatar-options img')?.naturalWidth > 0`);
  await evaluate(`document.querySelector('.profile-avatar-options button').click()`);
  await waitFor(`!document.querySelector('.avatar-dialog').open && !!document.querySelector('.profile-avatar-button img[src="/avatars/explorer.jpg"]')`);
  assert(user.avatarUrl === '/avatars/explorer.jpg', 'profile picker saves and displays the selected avatar');
  await evaluate(`document.querySelector('.profile-avatar-button').click(); document.querySelector('.avatar-dialog .button-outline').click()`);
  await waitFor(`!document.querySelector('.avatar-dialog').open && !document.querySelector('.profile-avatar-button img')`);
  assert(user.avatarUrl === null, 'profile picker restores initials');
  for (const color of ['sage', 'ocean', 'rose', 'violet']) {
    await evaluate(`{ const picker = document.querySelector('.appearance-picker select'); picker.value = 'Light:${color}'; picker.dispatchEvent(new Event('change', { bubbles: true })); }`);
    await waitFor(`document.documentElement.dataset.color === '${color}'`);
  }
  assert(true, 'all four palettes in the theme dropdown update the page');
  await evaluate(`document.querySelector('.device-bridge-button').click()`);
  await waitFor(`!!document.querySelector('.bridge-note')`);
  assert(await evaluate(`document.querySelector('.chat-header').textContent.includes('My devices')`), 'private My devices space opens from the conversation list');
  await evaluate(`document.querySelector('[aria-label="Back to messages"]').click()`);
  await waitFor(`!document.querySelector('.conversation-panel').classList.contains('mobile-hidden')`);
  await evaluate(`document.querySelector('[aria-label="Enable 3D motion"]')?.click()`);
  await evaluate(`const theme = document.querySelector('.appearance-picker select'); theme.value = 'Dark:violet'; theme.dispatchEvent(new Event('change', { bubbles: true }))`);
  await waitFor(`document.documentElement.classList.contains('dark')`);
  assert(await evaluate(`localStorage.getItem('color-theme') === 'violet' && localStorage.getItem('theme') === 'dark'`), 'color and dark mode preferences persist');
  await evaluate(`document.querySelector('[aria-label="Pause 3D motion"]')?.click()`);
  await waitFor(`document.documentElement.classList.contains('calm')`);
  assert(true, 'motion toggle enables calm mode');
  await evaluate(`document.querySelector('[aria-label="Enable 3D motion"]').click()`);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert(await evaluate(`getComputedStyle(document.querySelector('.thread')).transitionDuration === '0s'`), 'reduced motion disables transitions');
  await cdp('Page.navigate', { url: webOrigin });
  await waitFor(`!!document.querySelector('.hero')`);
  assert(await evaluate(`document.querySelector('.appearance-picker select').value === 'Dark:violet'`), 'landing dropdown restores the saved theme');
  for (const width of [320, 375, 768, 1440]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 769 });
    assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), `landing fits ${width}px`);
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('.motion-stage').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  const sceneCapture = await cdp('Page.captureScreenshot', { format: 'png' });
  await Bun.write('/tmp/gather-sticker-scene.png', Buffer.from(sceneCapture.data, 'base64'));
  await cdp('Page.navigate', { url: `${webOrigin}/guide.html` });
  await waitFor(`document.querySelector('pre .copy') && !!document.querySelector('#theme')?.onclick`);
  assert(true, 'guide loads and runs its external script');
  assert(failures.length === 0, 'no uncaught browser exceptions');
} finally {
  await fetch(`${endpoint}/json/close/${target.id}`);
  socket.close();
}
