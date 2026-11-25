# TOTO — exact user workflows and test guide

> Open the introduction at **http://localhost:3000**, the chat at **http://localhost:3000/app**, and this styled guide at **http://localhost:3000/guide.html**. The standalone file is `apps/web/public/guide.html`.

> This guide describes the current code. **Browser** means a user can click/type in the existing app. **API** means the backend works, but the app has no dedicated controls for it yet. API instructions below run in your browser's developer console while signed in.

**Quick start:** Sign in, choose **New conversation**, and search by username. Tap the smile on a message to react. Choose **Mood** at the top of the messages list or chat for a three-second effect on your screen.

**Privacy:** TOTO checks membership on every chat request. Only the two participants can access a direct chat through the app. HTTPS protects data in transit. New message text, previews, voice notes, and uploaded file contents are encrypted in storage. The server holds the decryption key. Browser tokens stay in HttpOnly cookies, and signing out closes the session’s live connections.

## Contents

1. [Feature map](#1-feature-map)
2. [Start the application](#2-start-the-application)
3. [Register and sign in](#3-register-and-sign-in)
4. [Find someone and create a direct conversation](#4-find-someone-and-create-a-direct-conversation)
5. [Send, receive, retry, and load messages](#5-send-receive-retry-and-load-messages)
6. [Tabs, reconnects, themes, mobile, and sign out](#6-tabs-reconnects-themes-mobile-and-sign-out)
7. [Prepare the API console](#7-prepare-the-api-console)
8. [View and update your profile](#8-view-and-update-your-profile)
9. [Contacts, blocking, and unblocking](#9-contacts-blocking-and-unblocking)
10. [Create and manage a group](#10-create-and-manage-a-group)
11. [Reply, edit, delete, and paginate through the API](#11-reply-edit-delete-and-paginate-through-the-api)
12. [WebSocket messaging, presence, typing, and read receipts](#12-websocket-messaging-presence-typing-and-read-receipts)
13. [Refresh and revoke sessions](#13-refresh-and-revoke-sessions)
14. [Permissions and limits](#14-permissions-and-limits)
15. [Complete acceptance checklist](#15-complete-acceptance-checklist)
16. [Troubleshooting and automated tests](#16-troubleshooting-and-automated-tests)

## 1. Feature map

| User action | Browser | API / WebSocket | Current behavior |
| --- | --- | --- | --- |
| Register | Yes | Yes | Creates an account and signs in immediately |
| Sign in | Yes | Yes | Username or email, plus password |
| View current account | Username in footer | Full profile | Full profile includes email, display name, avatar URL, bio, role, creation time |
| Edit own profile | No form | Yes | Change display name, avatar URL, and bio |
| Find users | New-conversation dialog | Yes | Username prefix search; excludes yourself |
| Create direct conversation | Yes | Yes | One conversation per user pair; repeat creation reopens it |
| List/open own conversations | Yes | Yes | Most recently updated 100 conversations |
| Filter existing conversations | Yes | — | Local filter of loaded conversation names |
| Send and receive text | Yes | Yes | Stored before live broadcast |
| Retry failed send | Yes | Yes | Same retry UUID avoids a duplicate original submission |
| Load older messages | Yes | Yes | Latest 50 initially; older pages on request |
| Reply to a message | Yes | Yes | Reply action and quoted message preview |
| Edit own message | Yes | Yes | Edit action, composer edit mode, live updated content |
| Delete own message | Yes | Yes | Confirmation dialog; live deletion label; content removed |
| Add/list/remove contacts | No controls | Yes | Personal directional contact list; no invitation/approval flow |
| Block/unblock | No controls | Yes | Restricts new messaging according to the rules in section 9 |
| Create groups | No controls | Yes | Named conversations with multiple participants |
| Rename group/change group avatar | No controls | Yes | Group creator only |
| Add group participants | No controls | Yes | Group creator only |
| Record read time | Automatic for active chat | Yes | Conversation-level timestamp; no visual per-message read receipts |
| Online/offline presence | Yes | WebSocket | Online avatar dot and Here now header; final disconnect marks offline |
| Typing indicators | Yes | WebSocket | Composer emits typing; header and animated dots show remote typing |
| Multiple tabs per account | Yes | Yes | Each socket receives events; tabs share browser cookies |
| Reconnect and restore saved history | Yes | Yes | Reconnect uses backoff and reloads history |
| Refresh authentication | Automatic on HTTP 401 / authenticated socket close | Yes | Rotating refresh token |
| Sign out current session | Yes | Yes | Revokes the current session |
| Sign out all sessions | No button | Yes | Revokes all sessions for the current user |
| Light/dark and four color themes | Yes | — | Sage, Ocean, Rose, Violet; stored locally in the browser |
| Automatic animated stickers | Yes | Persisted sticker IDs | Type a mood to see suggestions; tap to send, or open the twelve-sticker shelf |
| Message reactions | Yes | Authenticated update and live broadcast | One reaction per member; tap again to remove |
| Emoji picker and contextual suggestions | Yes | Plain text messages | Try typing `hehe`, `love`, `wow`, or `thanks` |
| Voice notes | Yes | Authenticated recording/playback endpoints | Record, preview, discard, send and retry; 60-second browser limit, 2 MB server limit |
| Photos, video and file uploads | Yes | Authenticated chunked upload and ranged download | 100 MB per file; progress, pause and retry |
| Phone/laptop bridge | Yes | Private single-member vault conversation | Same account on both devices; explicit save-to-device |
| Summer/rain/snow vibes | Yes | — | Browser preference; calm/reduced-motion support |

**UI boundaries:** groups created through the API now display their group name and participant count, but there are no group creation/member management controls in the app. Reply/edit/delete, presence, typing, message previews, day dividers, and deletion labels work in the UI. A saved checkmark still does not mean a message was read. Reply previews show “Earlier message” if the target is outside the loaded history. Group sender names are a known peer username when available, otherwise a short participant ID label. Group creation and profile/contact management still use the API.

### New browser message controls

1. Open a conversation at `/app` and hover a saved message (on touch screens the small actions remain visible).
2. **Reply:** click the reply arrow. The composer shows the selected message. Type and send; a quoted reference appears. Cancel using the X or Escape.
3. **Edit your message:** click the pencil beside a message you sent. Change the composer text and press Enter or the check button. The message updates live and shows “edited”. Cancel using X or Escape.
4. **Delete your message:** click the trash icon. Review the confirmation dialog. Choose **Keep message** to cancel or **Delete message** to remove its content for everyone. The bubble becomes “Message deleted”.
5. Actions are unavailable for pending or deleted messages. Only your own messages show edit/delete buttons.
6. A conversation list row now shows the latest saved content (or “Message deleted”), with “You:” for your outgoing preview.
7. An online peer shows an avatar dot and **Here now**. Remote typing shows **Typing…** in the header and animated dots above the composer.
8. If you scroll away from the bottom and new messages arrive, a new-message button lets you jump down without forcibly scrolling your reading position.
9. The sidebar guide icon opens `/guide.html`; the TOTO wordmark returns to the introduction. The app remains at `/app`.


**Not implemented:** password reset/change, email verification, username/email changes, account deletion, friend requests, removing members, leaving/deleting conversations, transferring group ownership, promoting admins, message forwarding/search, per-message delivery/read tracking, voice/video calls, end-to-end encryption, and persistent offline drafts/outgoing queue. Registration always creates a normal user; there is no admin management screen/API.

## 2. Start the application

### First-time prerequisites

- Bun installed.
- Atlas credentials in `apps/api/.env`, with access to `chat_application` and your IP allowed in Atlas.
- Both JWT secrets configured with distinct random values of at least 32 characters.
- `PORT=3001` and `FRONTEND_URL=http://localhost:3000`.
- Keep your configured `.env`; do not overwrite it with `.env.example`.

### Start

```sh
cd /Users/NMH/Desktop/backend/chat-testing
bun install
bun run dev
```

Keep that terminal running. Open **http://localhost:3000** for the introduction. Click **Get started** to register or **Sign in** to open the app. Direct app URL: **http://localhost:3000/app**. The API runs at **http://localhost:3001**.

```sh
curl http://localhost:3001/health
```

Expected: `{"ok":true}`. This checks the database connection too.

### Prepare independent users

| Window | Session | Suggested account |
| --- | --- | --- |
| A | Normal browser | `alice` / `alice@example.com` |
| B | Private window or different browser profile | `bob` / `bob@example.com` |
| C, optional | Another independent browser/profile | `charlie` / `charlie@example.com` |

Two normal tabs in the same profile share cookies and are the **same signed-in account**. Two private windows may also share one private session; use separate profiles/browsers for three independent accounts. Use unique test usernames if these accounts already exist.

## 3. Register and sign in

### Register — Browser

**Starting point:** landing page at `/`. Click **Get started** for registration, or **Sign in** for the returning-user form.

1. If you opened Sign in, click **Create an account** below the form.
2. Enter a username: 3–30 characters; letters, digits, underscore only.
3. Enter a valid email address.
4. Enter a password of 12–128 characters.
5. Click **Create your account**.
6. On success, the messages screen opens immediately. You do not need to sign in again.
7. The sidebar footer shows **alice** (or your chosen username).
8. Repeat in window B for Bob.

**Saved result:** an account and an authenticated session. Email and username are normalized to lowercase. A duplicate email or username is rejected; choose another or sign in to the existing account. The app does not send verification email.

### Sign in — Browser

1. Open the signed-out screen.
2. If the registration form is visible, click **Sign in** below the form.
3. Enter your username **or** email, and your password.
4. Click **Sign in**. Use the eye button to show/hide the password if needed.
5. Your conversation list loads and the app connects its WebSocket.

Wrong credentials return “Invalid username, email, or password”. The sign-in field is labeled **Username or email**. Registration requires a 12–128 character password; sign-in accepts a 1–128 character input and checks it against the saved password. Passwords are never trimmed or normalized.

### Returning later

Open `/app` again (or use Sign in from the introduction). If your browser still has usable authentication cookies, it restores your account, refreshing an expired access token when possible. Otherwise, sign in. Signing in creates another independent session; it does not log out other devices.

## 4. Find someone and create a direct conversation

### Find Bob — Browser, Alice's window

1. Click the **+** button beside **Messages** (accessible label: **New conversation**), the welcome screen's **Start a conversation** button, or **Find your people** in an empty list.
2. A dialog headed **A familiar name. A fresh conversation.** opens.
3. Enter `bo` or `bob` in the username field.
4. Click **Search** or press Enter. Search is submitted explicitly; results do not update on every keystroke.
5. Click Bob's result.
6. The dialog closes and Bob's conversation opens. If no messages exist, it says **Just say hello.** You can click the suggested greeting to fill the composer, then send it.
7. Send the first message using section 5.

**Rules:** search matches the beginning of a username, ignores case, excludes yourself and inactive users, and returns at most 20 users. It does not search email or display name. You do not need to add a contact before chatting. You cannot create a direct conversation with yourself.

**Duplicate check:** repeat these steps and select Bob again. The same conversation and history open; a second direct conversation is not created.

**Recipient behavior:** there is no separate conversation-created live event. If Alice creates an empty conversation, Bob may need to refresh his list. Alice's first message triggers list refresh for Bob while his socket is connected.

### Open/filter existing chats — Browser

1. Click a conversation in the left list to open it.
2. To narrow that list, type into **Find a conversation…** (accessible label: Search conversations).
3. This filter matches a substring of the loaded conversation name (peer username for direct chats, group name for groups). It does not discover new users or search message content.
4. Clear the field to see the full loaded list.

The list contains up to 100 recent conversations. It shows the conversation name, latest saved content preview, and update time/date. It does not show an unread count. The count beside Messages is the number of loaded conversations.

## 5. Send, receive, retry, and load messages

### Send a text message — Browser

1. Open Bob's conversation as Alice.
2. Click **A little message…**.
3. Type `Hello Bob`.
4. Press Enter or click the arrow button (**Send message**).
5. Your message appears immediately with a small spinner while the request is pending.
6. After persistence succeeds, the pending spinner changes to a check icon labeled **Saved to server**.
7. Bob receives the saved message live while connected. If his chat list is open, he can select Alice's conversation to read it.
8. Reply from Bob's window and check Alice's window.

**Enter** sends. **Shift+Enter** inserts a line break. Blank/whitespace-only messages cannot be sent. The maximum is 4,000 characters and the composer shows the count. Leading/trailing whitespace is removed when saved. Messages render as plain text.

**Saved means stored by the server. It does not mean delivered to another device or read by the recipient.** The sidebar’s **Live** status means this browser's server connection is ready; it does not mean the other user is online.

### Failed send and retry — Browser

1. Disconnect the network or stop the backend.
2. Try sending a message.
3. When the HTTP request fails, its bubble shows **Not sent** and **Couldn’t send. Try again**. A stalled network may take time to fail.
4. Restore the connection/backend.
5. Click **Couldn’t send. Try again** on the failed bubble.
6. The app reuses the same `clientMessageId`. If the original send was already saved but its response was lost, the retry retrieves that original saved message rather than creating another.

Pending/failed messages are kept only in the current page's memory. Refreshing, signing out, or closing the page discards unsaved pending messages. A saved message remains in MongoDB. There is no automatic background resend queue. Retrying an original payload after that message has been edited/deleted can return a conflict because its stored payload changed.

### Read previous messages — Browser

1. Open a conversation: it loads the newest 50 saved messages.
2. Scroll upward.
3. If more history exists, click **A little further back**.
4. The button shows **Loading earlier messages…** and the previous page is inserted above the existing messages.
5. Repeat until there is no earlier-page button.

History uses a stable cursor; the entire conversation is not downloaded at once. Message times use your browser's local time. To see the older-page button in a test, the conversation must contain more than 50 messages.

## 6. Tabs, reconnects, themes, mobile, and sign out

### Multiple tabs — Browser

1. While Alice is signed in, open another normal tab at http://localhost:3000/app.
2. Open Bob's conversation in both Alice tabs.
3. Send a message from Bob.
4. Both Alice tabs should receive it.
5. Close one Alice tab: the other remains connected. Backend presence marks Alice offline only after her last socket disconnects.

### Disconnect/reconnect — Browser

1. Keep Alice's browser open and close Bob's window.
2. Send a message from Alice.
3. Reopen Bob's independent browser session and sign in if needed.
4. Open Alice's conversation: the saved message appears in history.

For a temporary network/backend interruption while a page remains open, the status changes to **Reconnecting**. The app retries with increasing delay, up to roughly 30 seconds plus a small random delay. A ready connection changes the sidebar status to **Live** and refetches conversation/history queries. Live events are not replayed by the socket; persisted history recovers saved messages. Failed unsaved sends still require retry.

### Theme — Browser

Use the four color swatches for **Sage**, **Ocean**, **Rose**, or **Violet**. Click the moon/sun button to switch light/dark mode. The preference is stored in localStorage for that browser profile and restored on reload. It is not an account preference synchronized to other devices.

### Small-screen navigation — Browser

On a narrow window, the conversation list and active chat occupy separate views. Select a chat to open it. Use the left arrow (**Back to messages**) in the chat header to return to the list. Theme/sign-out buttons are in the list footer instead of the desktop rail.

### Sign out — Browser

1. Click the exit icon (**Sign out**) in the sidebar footer (on narrow screens, return to the list first).
2. The server revokes the current session, cookies are cleared in that browser, local pending state is cleared, and the page reloads to sign-in.
3. Saved conversations/messages remain.
4. Other independently logged-in sessions remain signed in. The server closes live connections that share the revoked session.

### My devices and attachments

Messages and attachments expire **24 hours after sending**, including in My devices. The server removes expired content during its next cleanup pass. People can keep downloads or screenshots.

Choose **My devices**, then sign into the same account at the same server URL on a second device. Send a file on the phone and find it in that private conversation on the laptop. Tap the download icon to save it; the app does not silently write to disk. The laptop hosting the server must remain awake/reachable.

For trusted same-Wi-Fi development, stop the current dev command and run `bun run dev:lan`; open its printed URL on both devices. It configures the exact browser origin automatically. This local HTTP flow is not encrypted and does not support phone microphone recording. Everyday secure access requires HTTPS/WSS hosting. README.md explains setup and encryption-key handling.

Use the paperclip or photos/video icon, drag files into the conversation, or paste an image into the composer. Each file is at most 100 MB; the queue shows progress and supports Pause/Resume. Retries reuse received chunks in the current open conversation. Switching conversations/reloading drops the local queue. A temporary server upload expires after 24 hours and is cleaned when the owner starts another upload. Supported photos and MP4/WebM containers preview in chat; other files download explicitly. Device codec support still determines whether a video plays.

### Themes, stickers, reactions, and motion

Use the **Theme** dropdown on the landing page or in the conversation list to choose a light or dark palette. The browser remembers your selection.

Use the smile action on a saved message to choose a reaction. Tap your selected reaction to remove it. Double-click a message bubble for a heart. Reactions persist and sync to conversation participants; each member has one reaction per message. Sticker messages can be replied to or deleted, but cannot be edited.

The sparkle control in the conversation list toggles calm mode. The landing page also has a Pause 3D motion control. Reduced-motion OS settings disable decorative motion. The sticker shelf scrolls inside its own limited height on mobile, with smaller suggestions on short screens.

### Emoji suggestions and voice notes

Open a conversation and type **hehe**, **love**, **wow**, or **thanks**. Tap a suggested emoji to insert it; use the smile icon for the full picker. Built-in suggestions stay local. Animated stickers appear automatically for matching moods; tap one to send it separately without losing the draft. Open the sticker icon for categories and the complete shelf. An optional GIPHY library can be enabled with a provider key and the Online suggestions switch; it shares a matching keyword, not the full draft. See README.md for provider setup.

Tap the microphone and allow access. Record up to 60 seconds, tap stop, listen to the preview, then send or discard it. Failed sends keep the clip for retry while you remain in that conversation. Switching conversations or leaving the page discards an unsent recording and releases the microphone. Voice recording requires localhost or HTTPS; a phone accessing a plain HTTP LAN address cannot record.

Received voice notes load when you choose **Load voice message**, then expose native playback controls. Playback does not autoplay. The server checks session and conversation membership on each load; deleting the message blocks future downloads and attempts to remove the stored clip. A recipient who already downloaded audio can retain it.

Voice routes: `POST /api/conversations/:conversationId/voice?clientMessageId=UUID` takes raw audio bytes with a supported audio Content-Type. `GET /api/messages/:messageId/voice` returns private audio. `/api/v1` aliases work too. WebM, Ogg and MP4 container signatures are checked with a 2 MB streamed limit and a per-user upload rate limit. Container checks do not decode/scan the media or enforce its duration; the 60-second limit is in the browser. Bounded clips are stored as binary documents in the private MongoDB `voice_clips` collection. General file uploads use the separate encrypted chunk store described above.

## 7. Prepare the API console

Use this section for features without browser buttons. These instructions use your existing browser cookies; no token copying or extra software is required.

1. Sign in as Alice at **http://localhost:3000/app**.
2. Open browser developer tools → **Console**. On macOS Chrome: **Option+Command+J**.
3. Run the helper below. Read code before pasting it; it sends requests only to this app and does not print credentials/tokens.
4. Keep the console open. Variables below last only until the page reloads. After reload, rerun this helper and the setup lookups.

```js
window.chatRequest = async (path, method = 'GET', body) => {
  const options = {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  };
  let response = await fetch('/api/v1' + path, options);
  if (response.status === 401 && !path.startsWith('/auth/')) {
    const refresh = await fetch('/api/v1/auth/refresh', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    if (refresh.ok) response = await fetch('/api/v1' + path, options);
  }
  const data = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${data.error}`);
  return data;
};
```

### Get the working IDs

Run in Alice's console, after Bob has registered:

```js
window.me = await chatRequest('/users/me');
window.matches = await chatRequest('/users/search?q=bob');
window.bob = matches.find(user => user.username === 'bob');
if (!bob) throw new Error('Register Bob first or use his actual username');
window.direct = await chatRequest('/conversations/direct', 'POST', { userId: bob.id });
console.table({ aliceId: me.id, bobId: bob.id, conversationId: direct.id });
```

`id` values are real MongoDB IDs returned by the app. Do not paste literal placeholders such as `OBJECT_ID` into requests. Each console is authenticated as the account signed into that browser. Rerun setup with the appropriate peer username when testing from another user's window.

## 8. View and update your profile

**Availability:** API. There is no profile-edit form.

```js
await chatRequest('/users/me');
await chatRequest('/users/me', 'PATCH', {
  displayName: 'Alice Example',
  bio: 'Testing my chat application',
  avatarUrl: 'https://example.com/avatar.png'
});
await chatRequest('/users/me');
```

**Expected:** the final response contains the saved fields. Display name is 1–80 characters with nonwhitespace content; bio is at most 500 characters; avatar URL must use HTTP/HTTPS and is at most 2,048 characters. Set `bio` or `avatarUrl` to `null` to clear them. You supply an already hosted avatar URL; this does not upload or verify an image.

The UI continues to show username initials and usernames, not a full profile/avatar view. You cannot change email, username, password, role, or active status through this endpoint.

## 9. Contacts, blocking, and unblocking

**Availability:** API. Contacts are personal directional relationships, not mutual friendships.

### Add/list/remove a contact

```js
await chatRequest('/contacts', 'POST', { userId: bob.id });
await chatRequest('/contacts');
await chatRequest('/contacts/' + bob.id, 'DELETE');
```

**Expected:** add returns `{userId, status:'accepted'}`. Listing returns your relationships, including blocked ones, with relationship ID, target user ID, and status. Adding the same user updates the existing relationship rather than creating another. Bob does not have to approve and does not automatically receive Alice as a contact. Removing a relationship does not delete the user, conversation, or messages. You cannot add/block yourself.

### Block Bob

```js
await chatRequest('/contacts/' + bob.id + '/block', 'POST');
```

**Exact effect:**

- Creates/updates Alice's relationship with Bob to `blocked`.
- New sends from Alice to conversations containing Bob are rejected.
- New sends from Bob to conversations containing Alice are rejected.
- Creating/reopening a direct conversation through the creation endpoint is rejected while either side blocks the other.
- Creating a group is rejected if its creator has a block relationship in either direction with an included participant.
- In an existing group containing Alice and Bob, their sends are rejected while both are members. A third participant's sends are not automatically blocked by the Alice/Bob relationship.
- History and membership remain accessible; blocking does not hide old messages, remove users, filter search, stop presence events, or revoke existing sockets.
- Editing/deleting existing messages and sending typing/read events do not perform this new-message block check.
- Adding participants to an existing group currently does not check block relationships.

### Unblock Bob

```js
await chatRequest('/contacts/' + bob.id + '/unblock', 'POST');
```

This removes Alice's whole relationship with Bob. It does not restore an accepted contact automatically. Add him again if desired. If Bob separately blocked Alice, his block still applies. `DELETE /contacts/:userId` also removes your block because it deletes that same relationship. Posting an accepted contact replaces your own blocked status as well.

## 10. Create and manage a group

**Availability:** API. Use API/history and the WebSocket console for testing; the current UI is designed around direct chats.

### Create a group as Alice

```js
window.group = await chatRequest('/conversations/group', 'POST', {
  name: 'Weekend plans',
  userIds: [bob.id]
});
console.log(group.id, group.participants);
```

Alice is included automatically and becomes the creator. The request allows 1–99 unique user IDs; use IDs of other accounts. A group can therefore start with Alice and Bob. No invitation acceptance occurs. Repeating group creation creates a new group; group names/participant sets are not unique like direct conversations.

### Inspect/list and rename

```js
await chatRequest('/conversations');
await chatRequest('/conversations/' + group.id);
await chatRequest('/conversations/' + group.id, 'PATCH', {
  name: 'Updated weekend plans',
  avatarUrl: 'https://example.com/group.png'
});
```

Group name: 1–100 characters with nonwhitespace content. Group avatar uses the same HTTP/HTTPS URL constraints as profile avatars and can be cleared with `null`. Only the creator can update it. Direct conversations cannot be renamed by this endpoint.

### Add Charlie

Register Charlie in a third independent session first. In Alice's console:

```js
window.charlie = (await chatRequest('/users/search?q=charlie'))
  .find(user => user.username === 'charlie');
if (!charlie) throw new Error('Register Charlie first');
await chatRequest('/conversations/' + group.id + '/participants', 'POST', {
  userIds: [charlie.id]
});
```

Only the group creator can add participants. Existing members are skipped in ordinary sequential requests; total membership is limited to 100. All requested users must exist and be active. Added users can retrieve the entire conversation history, including messages before they joined. There is no separate group-created/member-added live notification; refetch the list to discover membership changes.

### Send to the group

```js
await chatRequest('/conversations/' + group.id + '/messages', 'POST', {
  content: 'Welcome everyone!', clientMessageId: crypto.randomUUID()
});
```

All connected participant sockets receive the message. Nonmembers cannot view details/history or send into the group. Other members cannot rename it or add people. There is no leave/remove-member/delete-group/transfer-owner action.

## 11. Reply, edit, delete, and paginate through the API

### Create a message and keep its result

```js
window.original = await chatRequest('/conversations/' + direct.id + '/messages', 'POST', {
  content: 'Original message', clientMessageId: crypto.randomUUID()
});
console.log(original.id);
```

### Reply

```js
window.reply = await chatRequest('/conversations/' + direct.id + '/messages', 'POST', {
  content: 'Reply to the original',
  clientMessageId: crypto.randomUUID(),
  replyTo: original.id
});
```

`replyTo` must identify a nondeleted message in the same conversation. The backend saves the reference. The UI shows a quoted preview if the original is in loaded history, or “Earlier message” otherwise.

### Edit

```js
await chatRequest('/messages/' + original.id, 'PATCH', {
  content: 'Edited original message'
});
```

Only the sender can edit or delete their message. Content follows the 1–4,000 character rule. Response has `editedAt`, and peers' sockets receive `message:updated`. The UI consumes that event and updates the bubble live, including an edited label. There is no edit-history API or edit time window.

### Delete

```js
await chatRequest('/messages/' + original.id, 'DELETE');
```

Same ownership rule. Response contains `deletedAt`; content becomes empty and attachments are cleared. Sockets receive `message:deleted`. History keeps the tombstone and existing replies keep their reference. There is no undo. Editing/deleting an already deleted message returns 409. The UI displays “Message deleted” and removes message actions.

### Verify duplicate safety

```js
window.retryPayload = { content: 'Send once', clientMessageId: crypto.randomUUID() };
window.firstSend = await chatRequest('/conversations/' + direct.id + '/messages', 'POST', retryPayload);
window.secondSend = await chatRequest('/conversations/' + direct.id + '/messages', 'POST', retryPayload);
console.log(firstSend.id === secondSend.id); // true
```

Changing content, type, attachments, reply target, or conversation while reusing that sender's clientMessageId returns 409. Use a fresh UUID for a genuinely new message. An idempotent HTTP retry returns the existing result without another broadcast.

### Load pages

```js
window.page = await chatRequest('/conversations/' + direct.id + '/messages?limit=2');
console.log(page.items, page.hasMore, page.nextCursor);
if (page.hasMore) {
  window.olderPage = await chatRequest('/conversations/' + direct.id + '/messages?limit=2&cursor=' + encodeURIComponent(page.nextCursor));
  console.log(olderPage);
}
```

Default page size is 50, allowed range 1–100. Items within each returned page are oldest-to-newest for display. Each next cursor loads messages older than the previous page. Stop when `hasMore` is false / `nextCursor` is null. Do not treat cursors as sequence numbers or modify them. `before` is an alias for the string cursor, used by the existing frontend.

### Image/file metadata boundary

HTTP messages accept `type:'image'` or `'file'`, plus up to 10 metadata objects `{key,name,mimeType,size}`. Nonempty content is still required. Key ≤512 characters, name ≤255, MIME type ≤100, size 0–100,000,000. These are metadata validation limits; legacy arbitrary metadata does not create a file. Real uploads now use the separate encrypted chunk endpoints, with authenticated image/video rendering and downloads. Malware scanning and signed public URLs are not implemented. Voice notes use a separate authenticated endpoint and reserved `voice:` attachment keys; uploaded files reserve `media:` keys. These keys cannot be submitted through ordinary HTTP/WebSocket sends. Arbitrary legacy metadata alone does not make a downloadable file. Clients cannot submit `system` messages through the public message schema.

## 12. WebSocket messaging, presence, typing, and read receipts

**Availability:** backend events and browser integration. The app opens its own socket for messages, presence, typing, and read markers. The additional socket below is for inspecting/testing events.

### Connect — run in each signed-in user's console

```js
window.testSocket = new WebSocket('ws://localhost:3000/api/ws');
testSocket.addEventListener('open', () => console.log('Socket open'));
testSocket.addEventListener('message', event => console.log('EVENT', JSON.parse(event.data)));
testSocket.addEventListener('close', event => console.log('Socket closed', event.code, event.reason));
```

Wait for `ready` before sending events. Browser authentication uses the access cookie. Direct backend path is `ws://localhost:3001/ws`; API clients may use a Bearer header at upgrade. No token should be put into the URL. The ready event includes IDs of connected users in your current conversation audience.

A newly opened extra socket can fail if its access cookie expired: use the app/refresh flow in section 13 and reconnect. This manual test socket does not implement the app's automatic refresh/reconnect behavior.

### Ping and send

```js
testSocket.send(JSON.stringify({ type: 'ping' }));
// Expect: {type:'pong'}

testSocket.send(JSON.stringify({
  type: 'message:send', conversationId: direct.id,
  content: 'Sent through WebSocket', clientMessageId: crypto.randomUUID()
}));
```

Expect `message:new` after MongoDB persistence. `message.created` is also sent as a compatibility alias for the existing UI. Listen to one spelling, or deduplicate by message ID. WebSocket send uses optional `messageType` for text/image/file; HTTP uses `type`. Membership, payload, active session, and block rules still apply. An idempotent socket retry may not produce another event; retrieve HTTP history to reconcile it.

### Typing

Run as Alice while Bob watches his console:

```js
testSocket.send(JSON.stringify({ type: 'typing:start', conversationId: direct.id }));
// Bob receives typing:start. After 5 seconds without another start, typing:stop.
testSocket.send(JSON.stringify({ type: 'typing:stop', conversationId: direct.id }));
```

The sender's user ID is included. Events go to other conversation participants, not the typing user's sockets. Repeated start refreshes the timeout. Final disconnection also clears that user's typing state. Typing is not saved. The message composer emits these events automatically while you type, then stops them after inactivity or send.

### Mark conversation read

```js
await chatRequest('/conversations/' + direct.id + '/read', 'POST');
// Or:
testSocket.send(JSON.stringify({ type: 'message:read', conversationId: direct.id }));
```

Saves your participant `lastReadAt` to server time and broadcasts `{type:'message:read',conversationId,userId,readAt}`. Inspect conversation details to see the timestamp. This is a conversation-level marker; no per-message delivered/read calculation or visual read check is implemented. Opening an active chat or receiving a new message in that chat sends the socket read event (throttled). It records active-chat time; it does not prove every message was visually read.

### Edit/delete over WebSocket

```js
// Use an existing, nondeleted message you own, such as reply from section 11.
testSocket.send(JSON.stringify({ type: 'message:edit', messageId: reply.id, content: 'Updated over socket' }));
// After observing message:updated:
testSocket.send(JSON.stringify({ type: 'message:delete', messageId: reply.id }));
```

Observe `message:updated` / `message:deleted`. The same ownership and membership rules apply as HTTP. Invalid payloads and handler failures produce `error` events; an unauthenticated upgrade is rejected.

### Online/offline

1. Establish Alice and Bob's conversation first.
2. Keep Alice's event console open.
3. Close **all** Bob tabs/windows and test sockets.
4. Alice receives `presence:offline` after the server detects Bob's final disconnect.
5. Reopen Bob and sign in if needed: Alice receives `presence:online` for his first connection.
6. Opening/closing just one additional Bob socket does not toggle him offline if another remains.

Calling `testSocket.close()` closes only that extra socket; the app's own socket is still open. Presence is sent to users sharing conversations; it is not a public global user directory. Ready snapshots/event delivery are best effort. Network loss may take time to detect. All presence/typing resets on backend restart and works with one instance only.

## 13. Refresh and revoke sessions

### Automatic app behavior

The default access lifetime is 15 minutes. When an app HTTP request returns 401, it tries refresh and retries once. An authenticated socket close also triggers refresh/reconnect. The server checks socket session validity every 15 seconds and on every event. Default refresh lifetime is seven days; successful rotation extends it. Revoked/expired refresh tokens require signing in again.

### Manual refresh without printing tokens

```js
window.refreshResponse = await fetch('/api/v1/auth/refresh', {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json' }, body: '{}'
});
console.log(refreshResponse.status); // 200 if valid
```

Cookies are updated automatically. Each refresh token is single-use and only its hash is stored. Independent simultaneous refresh attempts using the same old token can cause one to fail; serialize refresh requests. Browser refresh returns only an acknowledgment and updates HttpOnly cookies.

### Sign out every device

```js
await chatRequest('/auth/logout-all', 'POST');
location.reload();
```

All your sessions are revoked. Other devices lose authorization on their next protected action; sockets close when revalidated (normally within 15 seconds). Everyone must sign in again. Saved data remains. This action signs out the current browser too. There is no session-list/device-management UI or individual-session selector; logout affects current session, logout-all affects every session.

## 14. Permissions and limits

| Situation | Result |
| --- | --- |
| Unauthenticated private request | 401 |
| Someone else's conversation ID | 404 to avoid disclosing membership/details |
| Malformed ID/body/cursor | 400 |
| Edit/delete another user's message | 403 |
| Rename/add participants as a noncreator | 403 |
| Send while block applies | 403 |
| Duplicate email/username or conflicting retry UUID | 409 |
| Edit/delete an already deleted message | 409 |
| Excessive requests | 429 |
| Unexpected server failure | Generic 500 without stack trace |

Current limits: HTTP 300 requests/minute per actual connection IP; auth login/register/refresh share an additional 30/minute per IP; WebSocket events 120/minute per user. These counters and presence are in memory and reset with the server. Users behind the same IP share HTTP/auth limits. History ≤100/page; conversation/contact listings ≤100; user search ≤20; groups ≤100 participants. Repeated quick testing can hit these limits: wait about a minute.

History is available for 24 hours. Refresh chat to recover messages missed while offline. Keep MongoDB credentials and the storage key on the server. Browser cookies are HttpOnly and SameSite=Lax. Production also requires HTTPS and restricts browser writes to the configured origin.

## 15. Complete acceptance checklist

Use these in order; API steps depend on the console setup and actual IDs.

| # | Action | Pass condition |
| --- | --- | --- |
| 1 | Start app and check health | Landing page opens; Get started/Sign in reach app; health is ok |
| 2 | Register Alice/Bob independently | Different usernames shown in each sidebar footer |
| 3 | Try duplicate email, then duplicate username | Registration rejected |
| 4 | Try wrong password, then sign in with username and with email | Rejected, then both identity methods work |
| 5 | Alice searches bo and selects Bob | Direct chat opens |
| 6 | Create direct again | Same conversation ID/history |
| 7 | Both send text | Messages appear in both windows |
| 8 | Open another Alice tab | Bob's message appears in both Alice tabs |
| 9 | Refresh browsers | Saved messages remain |
| 10 | Bob offline; Alice sends; Bob returns | Bob retrieves saved message |
| 11 | Stop backend; send; restart; retry | Failed bubble can retry; no duplicate saved message |
| 12 | Send >50 messages gradually | Earlier-page control loads older messages |
| 13 | Search existing chats; clear filter | List narrows and restores |
| 14 | Toggle theme and reload | Preference remains in that profile |
| 15 | Narrow viewport | Select-chat/back navigation works |
| 16 | Update profile via API | GET returns saved profile |
| 17 | Add/list/remove contact | One directional relationship, then absent |
| 18 | Block Bob; try sends both ways | Both rejected; old history still accessible |
| 19 | Unblock | Sends work if neither user retains a block |
| 20 | Create/rename group; add Charlie | Creator succeeds; ordinary member denied management |
| 21 | Send group message | Members receive; nonmember cannot read/send |
| 22 | Create reply | Saved replyTo equals original ID |
| 23 | Edit/delete own message | Updated timestamp/content, then tombstone |
| 24 | Try editing Alice's message as Bob | 403 |
| 25 | Retry identical UUID and payload | Same saved message ID |
| 26 | Reuse UUID with changed content | 409 |
| 27 | Socket ping/typing/read | pong, typing expiry, read event/timestamp |
| 28 | Close all Bob sockets, then reconnect | Alice observes offline, then online |
| 29 | Request another conversation as outsider | 404 |
| 30 | Sign out current session | Current session rejected; independent sessions remain |
| 31 | Sign out all sessions | Every session requires a new login |

## 16. Troubleshooting and automated tests

| Symptom | Check/action |
| --- | --- |
| UI not reachable | Keep `bun run dev` running; use http://localhost:3000 |
| Port already in use | Stop the other local process or align frontend/API configuration; Vite uses strict port 3000 |
| Startup fails | Check required environment variables, Atlas username/password, IP allowlist, DNS/network, database permission |
| Origin rejected | Open localhost:3000, not 127.0.0.1 or a different port, unless FRONTEND_URL is changed to match |
| Cannot find Bob | Register him first; search username prefix ≥2 characters; click Search |
| Both windows show Alice | They share cookies; use a genuinely independent profile/private session |
| New empty chat absent for Bob | Refresh Bob's list or send the first message |
| No group/contact/profile buttons | Backend API feature; use console instructions above; message actions are beside saved bubbles |
| API edit not visible in bubble | Check Live connection; reload history to reconcile after an interruption |
| Check icon mistaken for read receipt | It means Saved only |
| Presence stays online | Another tab or manual test socket remains connected |
| 401 from console | Sign in/refresh, then rerun helpers after reload |
| Empty JSON or server-unavailable message | Check API port 3001 and Atlas; client now handles empty/HTML responses and proxy returns JSON 503 when backend is down |
| 429 during testing | Wait for the rate-limit window; avoid rapid bursts |
| Need to create/manage a group | Use the API; group names/counts display in chat, but management controls are not available |

Run local checks from the repository root:

```sh
bun run check
bun test
bun run build
```

The default test command runs tests without connecting to Atlas. For the database/WebSocket integration suite, set `TEST_MONGODB_URI` in your shell to a test Atlas connection string, then:

```sh
cd /Users/NMH/Desktop/backend/chat-testing/apps/api
CHAT_INTEGRATION=1 bun test --timeout 20000 src/integration.test.ts
```

The suite creates an isolated random `chat_test_...` database and drops only that database on cleanup. Its database user needs permission to create/drop test databases. Never use production credentials for tests. Detailed setup and API reference are also in [README.md](README.md).


### Sign-in request shape and error handling

Use `POST /api/v1/auth/login` with `{ "identifier": "alice", "password": "your-password" }`; identifier also accepts email. Legacy `{email,password}` and `{username,password}` requests remain supported. Supply exactly one identity field. The UI validates before sending and checks the returned user/token structure. Invalid input returns JSON 400, incorrect credentials JSON 401, a database outage JSON 503 when the server is running, and an unavailable development API a proxy JSON 503. Empty/non-JSON failures show readable errors without calling `Response.json()` blindly. Login failures do not refresh/retry credentials automatically. The app serializes refresh within a tab and uses browser Web Locks where available to serialize rotating cookies across tabs.
