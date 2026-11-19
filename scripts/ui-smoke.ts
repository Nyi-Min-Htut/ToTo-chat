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
let plazaRequests = 0;
let plazaChatRecipient = '';
let plazaGuest = false;
const plazaVisitors = [peer, ...Array.from({ length: 4 }, (_, index) => ({
  id: String(index + 11).padStart(24, '0'), username: 'builder_' + index, avatarUrl: null,
}))];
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
    if (plazaGuest && ['/api/auth/me', '/api/auth/refresh', '/api/plaza/visitors'].includes(url.pathname)) {
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: 401, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ error: 'Please sign in', code: 401 })).toString('base64') }); return;
    }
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
    if (url.pathname === '/api/auth/login') {
      plazaGuest = false;
      body = { ...user, user, accessToken: 'fixture-access', refreshToken: 'fixture-refresh' };
    }
    else if (url.pathname === '/api/auth/me') body = user;
    else if (url.pathname === '/api/users/me' && request.method === 'PATCH') {
      user.avatarUrl = JSON.parse(request.postData).avatarUrl;
      body = user;
    }
    else if (url.pathname === '/api/plaza/visitors') { plazaRequests++; body = plazaVisitors; }
    else if (url.pathname === '/api/conversations/direct') {
      plazaChatRecipient = JSON.parse(request.postData).userId;
      body = { id: threadId, type: 'direct', peer, updatedAt: now };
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
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp('Page.navigate', { url: `${webOrigin}/app?chat=${threadId}` });
  await waitFor(`!!document.querySelector('textarea')`);
  await evaluate(`document.fonts.load('400 16px "Google Sans Flex"')`);
  assert(await evaluate(`getComputedStyle(document.querySelector('textarea')).fontFamily.includes('Google Sans Flex') && [...document.fonts].some(font => font.family.includes('Google Sans Flex') && font.status === 'loaded')`), 'chat loads and uses the self-hosted Google Sans Flex font');
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), 'mobile chat fits 375px');
  assert(await evaluate(`(() => {
    const input = document.querySelector('textarea');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    return !input.dispatchEvent(enter) ? false : getComputedStyle(input).fontSize === '16px' &&
      document.querySelector('.send-button').getBoundingClientRect().width >= 48;
  })()`), 'mobile typing keeps Enter for line breaks and provides a 48px send button');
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
  assert(await evaluate(`getComputedStyle(document.querySelector('.message-actions')).flexDirection === 'row'`), 'mobile message actions use a compact horizontal row');
  const chatCapture = await cdp('Page.captureScreenshot', { format: 'png' });
  await Bun.write('/tmp/gather-sticker-chat.png', Buffer.from(chatCapture.data, 'base64'));
  assert(await evaluate(`document.querySelector('textarea').value === 'hehe'`), 'sending a sticker preserves the text draft');
  await evaluate(`document.querySelector('textarea').value = ''; document.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[aria-label="Choose stickers"]').click()`);
  await waitFor(`document.querySelectorAll('.sticker-grid button').length === 12`);
  assert(true, 'sticker shelf contains twelve built-in designs');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 420, deviceScaleFactor: 1, mobile: true });
  assert(await evaluate(`document.querySelector('.composer').getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth`), 'composer remains visible in short mobile viewport');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('[aria-label="Close stickers"]').click(); document.querySelector('[aria-label="React to message"]').click()`);
  await waitFor(`!!document.querySelector('[aria-label="React ❤️"]')`);
  await evaluate(`document.querySelector('[aria-label="React ❤️"]').click()`);
  await waitFor(`!!document.querySelector('.reaction-pills button[aria-pressed="true"]')`);
  assert(true, 'message reaction appears after save');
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
  await waitFor(`!!document.querySelector('.launch-hero')`);
  assert(await evaluate(`document.querySelector('.appearance-picker select').value === 'Dark:violet'`), 'landing dropdown restores the saved theme');
  for (const width of [320, 375, 768, 1440]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 769 });
    assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), `landing fits ${width}px`);
  }
  await waitFor(`document.querySelector('.portal-portrait').naturalWidth > 0`);
  assert(await evaluate(`getComputedStyle(document.querySelector('.portal-world')).animationName === 'none'`), '3D entrance respects reduced motion');
  await Bun.sleep(350);
  const landingCapture = await cdp('Page.captureScreenshot', { format: 'png' });
  await Bun.write('/tmp/gather-landing.png', Buffer.from(landingCapture.data, 'base64'));
  await evaluate(`document.querySelector('[aria-label="Send preview message"]').click()`);
  await waitFor(`document.querySelector('.portal-message-sent')?.textContent.includes('On my way!')`);
  assert(true, 'landing chat preview responds to send');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  assert(await evaluate(`getComputedStyle(document.querySelector('.portal-world')).animationName === 'portal-arrival'`), '3D entrance animates when motion is enabled');
  await evaluate(`document.querySelector('#crew').scrollIntoView()`);
  await waitFor(`[...document.querySelectorAll('.crew-portraits img')].every(img => img.complete && img.naturalWidth > 0)`);
  await evaluate(`document.querySelector('.crew-portraits button:nth-child(2)').click(); document.querySelector('.plaza-stage').scrollIntoView({ block: 'center', behavior: 'instant' });`);
  await waitFor(`(() => {
    const canvas = document.querySelector('.plaza-stage canvas');
    const bounds = canvas.getBoundingClientRect();
    return canvas.width > 300 && bounds.top >= 0 && bounds.bottom <= innerHeight;
  })()`);
  const plazaCapture = await cdp('Page.captureScreenshot', { format: 'png' });
  await Bun.write('/tmp/gather-brick-plaza.png', Buffer.from(plazaCapture.data, 'base64'));
  await waitFor(`document.querySelector('.plaza-sign').textContent.includes('5 of 5 Gather visitors')`);
  assert(plazaRequests === 1, 'landing automatically loads the signed-in user’s five Gather visitors');
  await evaluate(`(() => {
    const canvas = document.querySelector('.plaza-stage canvas');
    canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    window.__plazaStill = canvas.toDataURL();
  })()`);
  await waitFor(`document.querySelector('.plaza-stage canvas').toDataURL() !== window.__plazaStill`);
  assert(true, 'visitors roam without local player input');
  await evaluate(`document.querySelector('.plaza-live-actions button:last-child').click()`);
  await waitFor(`document.querySelector('.plaza-visitor-list').textContent.includes('jamie')`);
  await evaluate(`document.querySelector('.plaza-visitor-list button').click()`);
  await waitFor(`location.pathname === '/app' && location.search.includes('chat=') && !!document.querySelector('textarea')`);
  assert(plazaChatRecipient === peer.id, 'messaging a plaza visitor opens the direct conversation for that account');
  plazaGuest = true;
  await cdp('Page.navigate', { url: `${webOrigin}/#plaza` });
  await waitFor(`!!document.querySelector('.plaza-live-actions a')`);
  await evaluate(`(() => {
    const stage = document.querySelector('.plaza-stage');
    stage.focus();
    stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
  })()`);
  await waitFor(`document.querySelector('.plaza-prompt').textContent.includes('Milo')`);
  await evaluate(`(() => {
    const stage = document.querySelector('.plaza-stage');
    stage.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }));
    stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }));
  })()`);
  await waitFor(`document.querySelector('.plaza-dialog[open] h3').textContent === 'Milo'`);
  await evaluate(`document.querySelector('.plaza-dialog-actions button').click()`);
  await waitFor(`document.querySelector('.plaza-line').textContent.includes('Remy')`);
  await evaluate(`document.querySelector('.plaza-close').click()`);
  await waitFor(`!document.querySelector('.plaza-dialog').open`);
  assert(true, 'signed-out visitors can still talk to the scripted plaza guides');
  await evaluate(`document.querySelector('.plaza-live-actions a').click()`);
  await waitFor(`!!document.querySelector('.auth-card form')`);
  await evaluate(`(() => {
    for (const [id, value] of [['identifier', 'alice'], ['password', 'fixture-password']]) {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('.auth-card form').requestSubmit();
  })()`);
  await waitFor(`location.pathname === '/' && location.hash === '#plaza' && document.querySelector('.plaza-sign')?.textContent.includes('5 of 5 Gather visitors')`);
  assert(true, 'signing in from the plaza returns to the roaming account sample');
  await cdp('Page.navigate', { url: `${webOrigin}/guide.html` });
  await waitFor(`document.querySelector('pre .copy') && !!document.querySelector('#theme')?.onclick`);
  assert(true, 'guide loads and runs its external script');
  assert(failures.length === 0, 'no uncaught browser exceptions');
} finally {
  await fetch(`${endpoint}/json/close/${target.id}`);
  socket.close();
}
