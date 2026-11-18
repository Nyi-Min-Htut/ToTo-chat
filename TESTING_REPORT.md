# Gather validation report

Validated November 13, 2026.

## Changes in this pass

- Added short route fade/slide transitions, message entrance animation, button press feedback, feature hover feedback, and composer focus feedback.
- Preserved the reduced-motion CSS override and made programmatic chat scrolling respect the same OS/browser preference.
- Prevented stale username-search failures from replacing results for a newer search.
- Prevented an older-message request from setting errors/loading state in another conversation after navigation; reset pagination loading on conversation changes.
- Cleared typing timers and throttle state when changing conversations.
- Scoped updates to loaded older messages to the active conversation.

The earlier requested issue list is not present in the available conversation. These changes address issues identified during the current source review; they do not certify an unseen checklist.

## Executed checks

| Check | Result |
| --- | --- |
| `bun run check` | API and web TypeScript checks passed |
| `bun test` | 46 passed, 0 failed, 175 assertions |
| `bun run build` | Passed; guide regenerated and frontend bundled |
| Live `GET /` | 200 |
| Live `GET /app` | 200 |
| Live `GET /guide.html` | 200 |
| Live proxied `GET /api/v1/health` | 200, `{"ok":true}`; database reachable |
| Live empty `POST /api/auth/login` | 400, JSON validation error |
| Live anonymous `GET /api/auth/me` | 401, JSON sign-in error |

Build warnings: upstream Zod pure-comment annotations are removed by Rollup. They do not fail the build.

Browser interaction checks now run in an isolated headless Chrome profile with API fixtures and a synthetic microphone. This verifies UI behavior without using real accounts or writing to the application database. Physical iOS/Android devices have not been tested. The passing unit/regression suite covers contracts, API transport/response validation, refresh concurrency, input validation, presence, typing expiry, audience isolation, and rate limits. The unit suite does not execute Vue interactions; the separate browser smoke script does. The opt-in MongoDB integration suite was not run because `TEST_MONGODB_URI` is not configured. A successful database health check does not verify messaging transactions or every user flow.

## Where to view the app and flow

Start from the project root with `bun run dev` if the servers are no longer running.

- Landing and interactive illustrative preview: http://localhost:3000/
- Sign in and chat: http://localhost:3000/app
- Registration: http://localhost:3000/app?mode=register
- Full searchable flow guide: http://localhost:3000/guide.html
- Flow source: `flow.md`
- Database health: http://localhost:3001/health

The landing-page conversation is a demo. Real messages are sent inside `/app` after signing in.

## Browser acceptance checklist

Use a normal browser window for Alice and a private window or separate profile for Bob. Use unique test accounts and passwords of 12–128 characters.

1. Open the landing page. Try the demo send/reset control, navigation, guide, theme toggle, and registration link. Expect brief transitions and usable keyboard focus.
2. Register both accounts. Log out and sign in using username, then email. Try an incorrect password and invalid registration values. Expect clear errors and no false success.
3. Choose New conversation, search the other username (at least two characters), and select the account. Expect one direct conversation even when opened again.
4. Send from each account. Expect one saved message per send in both windows; check live typing and online status. Open another tab in the same profile and confirm incoming messages appear there too.
5. Reply, edit your own message, cancel editing, and delete a test message. Expect both windows to agree; deleted text should become a tombstone. Check Enter sends and Shift+Enter adds a line. With an IME, Enter during composition must not send prematurely.
6. Send more than 50 messages, load earlier history, and confirm the scroll position is retained. Switch conversations while history loads; expect no old error/loading state to appear in the new conversation.
7. Scroll up while the other account sends. Expect a new-message control without jumping to the bottom; activate it to scroll down.
8. In DevTools, select Offline and send a test message. Expect a visible failed state. Restore the connection and retry; expect one saved message. Reload both windows and confirm persisted history.
9. Change the username search while a request is pending. Expect results/errors to correspond only to the latest search.
10. Test mobile widths (375 px and 768 px), desktop, light/dark themes, keyboard-only navigation, dialog Escape/focus behavior, and browser zoom at 200%. Expect readable controls without horizontal page overflow.
11. Enable OS/browser reduced motion. Navigate between landing/chat and send messages. Expect no decorative animation or smooth programmatic chat scrolling.
12. Log out. Expect the sign-in screen and protected API requests to be rejected.

Record browser/version, viewport, steps, expected/actual behavior, and console/network errors for any failed check. These steps are a manual acceptance checklist. The fixture browser automation coverage is listed below; real two-account/device acceptance remains manual.

## Repeat automated validation

```sh
bun run check
bun test
bun run build
```

For isolated database/API/WebSocket integration tests, configure a dedicated MongoDB test credential as `TEST_MONGODB_URI` in your shell, then run:

```sh
cd apps/api
CHAT_INTEGRATION=1 bun test --timeout 20000 src/integration.test.ts
```

That suite creates and drops a random `chat_test_...` database. Use a credential authorized for disposable test databases. See README.md for the endpoints and integration coverage.


## Messaging UI upgrade: November 13, 2026

Implemented four persistent palettes (Sage/Ocean/Rose/Violet) with light/dark modes; chat background detail, bubble depth, responsive icon controls; a 24-emoji picker and local suggestions for recent words such as `hehe`, `love`, `wow`, and `thanks`; voice recording with preview, discard, send, retained failed-send retry, and native playback controls. Third-party GIF search is not connected.

The voice API authenticates uploads/downloads, checks conversation membership and blocked-contact sends, rejects forged reserved voice attachment keys, bounds streamed uploads at 2 MB, checks container signatures/MIME, and rate limits uploads. Production configuration requires an HTTPS frontend URL and enforces validated MongoDB TLS. API responses add referrer/frame/resource policy headers and production HSTS. Actual HTTPS/WSS hosting must still be configured; these changes do not add end-to-end encryption.

Executed browser smoke coverage (`bun scripts/ui-smoke.ts`):

- Chat fits a 375 px mobile viewport.
- `hehe` suggests emoji; selecting one inserts it; fixture sending produces one message.
- Emoji picker exposes 24 options.
- Synthetic microphone recording stops and creates a playable preview.
- Simulated failed voice upload preserves preview; retry reuses its message UUID and produces one saved fixture message.
- Received fixture audio loads into a playable control.
- All four palettes apply; color and light/dark preferences persist in browser storage.
- Reduced-motion preference disables transitions.
- Landing page fits 375, 768, and 1440 px viewports.
- No uncaught browser exceptions in the final run.

Live API checks: anonymous voice upload and playback both return JSON 401. API responses include `nosniff`, `no-store`, `no-referrer`, `DENY` framing, and same-origin resource policy.

The isolated MongoDB integration suite now includes voice upload validation, retry identity, participant playback, outsider rejection, forged-attachment rejection, and deleted-message playback denial. It remains unexecuted without a dedicated TEST_MONGODB_URI. Container validation is tested, but it is not a media decoder or malware scan. Browser recording stops at 60 seconds; the server enforces bytes, not audio duration. Abrupt upload termination may leave an unreferenced binary document. Message deletion denies future playback and attempts binary cleanup; already downloaded audio cannot be revoked.

To repeat browser automation, run Vite with `bun run dev` in one terminal. Start a separate Chrome profile in another terminal:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --remote-debugging-port=9223 \
  --user-data-dir=/tmp/gather-ui-validation \
  --no-first-run --no-default-browser-check \
  --use-fake-ui-for-media-stream --use-fake-device-for-media-stream about:blank
```

Then run `bun scripts/ui-smoke.ts` from the project root. Stop the temporary Chrome process with Ctrl+C afterward. This smoke script targets the frontend on port 3000 and intercepts its API calls with fixtures.

Manual additions:

1. In real two-account chat, record a note, preview it, send, then load/play it in the other profile. Reload and test playback again.
2. Deny microphone permission; expect a useful error. Record and switch conversations; confirm the microphone stops and the unsent clip is discarded.
3. Disconnect before sending a preview, then reconnect and retry; expect one message. A failed send is retained only while the conversation remains open.
4. Delete a voice message; expect a tombstone and future downloads to fail. A previously downloaded copy may remain with its recipient.
5. Test Safari/iPhone and Chrome/Android using HTTPS; test microphone permission, format selection, playback, keyboard resizing, theme contrast, and touch targets. Plain HTTP LAN access cannot record audio.
6. Type each suggestion trigger, choose emoji from both surfaces, and verify light/dark styles under all four palettes.


## Sticker suggestions, reactions, and 3D update

Built-in sticker suggestions now appear directly from typing mood words, emoji, and selected Burmese greetings. Twelve native SVG stickers render with depth, short CSS 3D animations, and caption labels. They send as structured, persisted sticker messages; text drafts remain intact. The sticker shelf includes categories and label filtering. Reactions support one choice per member, replacement/removal, authenticated atomic database updates, and live participant broadcasts.

The landing page includes a perspective scene, six-face CSS cube, and floating sticker characters. A persistent motion toggle and OS reduced-motion override stop decorative motion. Conversation rows are simpler, mobile action buttons run horizontally, and the sticker shelf is constrained for small/short screens. A separate catalog export keeps validation libraries out of the landing-page sticker component.

Executed checks:

- TypeScript validation, 39 unit/regression tests (137 assertions), and production build passed.
- Browser fixture tests passed: automatic sticker suggestions without opening search; structured sticker sending; draft preservation; twelve-sticker shelf; reaction add/remove; compact horizontal actions; composer visible at 375 × 420; normal mobile chat at 375 × 812; four themes; motion toggle; reduced motion; landing widths 375/768/1440; existing emoji and voice checks.
- Captured and visually inspected fixture screenshots for mobile chat and the 3D scene. Fixed a vertically stacked action toolbar found during inspection.
- Live API rejects anonymous reactions with JSON 401 and unknown local sticker IDs with JSON 400.

The first schema test run exposed that the test harness used Elysia's default field normalization; it now uses the same `normalize:false` setting as the actual app. The final tests verify rejection of injected fields.

Optional GIPHY integration is implemented but inactive without VITE_GIPHY_API_KEY. Provider request construction, G-rated filtering parameter, absent-key fallback, error handling, and media-host validation are unit tested with mocked transport. No real provider key was available, so live content/quotas/approval are unverified. Built-in stickers work without that key. GIPHY gets a recognized keyword only after the user enables Online suggestions; received provider stickers still require direct media/API loads. Content is kept separate from built-in results and attribution is shown.

MongoDB integration tests now include sticker persistence, idempotent retry, edit rejection, outsider reaction denial, concurrent member reactions, replacement/removal, and deleted-message behavior. These tests remain opt-in and were not executed without a dedicated test MongoDB URI. Browser checks use fixture persistence, not actual database assertions.

Try it: open `/app`, choose a conversation, type `hehe`, and tap the suggested sticker. Open the sticker icon for the shelf. Tap the smile beside a saved message for reactions. Visit `/` for the 3D scene. Use the sparkle button in the conversation list to pause/resume motion. README.md explains how to enable the optional provider.


## Work/device bridge, attachment transfers, and weather update

New features:

- Private **My devices** conversation for notes/files shared across signed-in devices on the same account; explicit download saves to the current device.
- Photos, videos and generic files up to 100 MB per file. File input, drag/drop and clipboard-image paste; five-file local queue, progress, pause/resume, and two parallel 1 MB chunk workers.
- Authenticated image/video previews and single-range downloads for seeking without buffering an entire video in application memory.
- Summer sun, full-screen rain and snow vibes, with per-browser persistence, mobile particle limits, no pointer interception, hidden-tab suspension and calm/reduced-motion shutdown.
- `bun run dev:lan` prints a same-Wi-Fi phone/laptop URL and configures the exact allowed origin automatically. Stop the existing dev server before using it.

Security implementation:

- Each upload/chunk/finalization checks session, owner or conversation membership as appropriate, plus blocked-contact send rules. Private vaults have one owner/member and cannot use group-member management.
- Transactional quota reservation and manifest creation, 100 MB file limit, 1 GB account reservation cap (minimum 64 KB per upload), bounded streamed chunk reads, idempotent chunk checks and final message IDs.
- AES-256-GCM per-chunk encryption with random nonces and upload/index-bound authenticated data. Dedicated 32-byte production key is mandatory; development falls back to a purpose-derived key from JWT_REFRESH_SECRET.
- Signature-based inline media allowlist; HTML/SVG/unknown formats are downloads, with safe filenames, no-store, nosniff and sandbox CSP. Incoming filenames are never filesystem paths.
- Message deletion blocks future downloads and attempts transactional removal of chunks, manifest and quota reservation. Started/already downloaded copies cannot be revoked. Expired temporary uploads are reclaimed on a later upload by the same owner.

Executed verification:

- 44 tests passed, zero failures, 163 assertions. Added encryption round-trip, nonce uniqueness, tamper/context/key mismatch rejection, byte-range cases, streamed bounds and filename/media-sniffing checks.
- TypeScript checks and frontend production build passed. Existing Zod annotation warnings remain non-fatal.
- Browser fixtures passed for an interrupted two-chunk file upload: retry sent only the missing chunk; the received photo decoded and offered a Save to device control.
- Browser fixtures passed for private-device-space navigation, summer/rain/snow switching and persistence, weather pointer transparency and calm-mode removal; previous chat/sticker/reaction/voice/mobile checks passed.
- Live API rejected anonymous vault creation, file upload initialization and file download with JSON 401.
- LAN helper correctly detected occupied port 3000 and exited without spawning duplicate servers. A real phone/LAN session was not executed here.

The opt-in database suite now includes concurrent vault creation/isolation, chunk ownership, ciphertext storage, chunk replay/resume, finalization idempotency, participant/outsider downloads, range bytes, forged attachment rejection and deletion cleanup. It is still unexecuted without a dedicated TEST_MONGODB_URI. Browser API fixtures do not prove database transactions or cross-device live delivery. No transfer-speed benchmark, physical-phone codec test, malware scan, penetration test or independent security audit was performed.

Everyday secure use still requires real HTTPS/WSS hosting. `dev:lan` is plain HTTP local development, so it does not encrypt LAN transfer and does not enable phone microphone recording. Server-side file encryption is not end-to-end encryption and does not retroactively encrypt existing voice clips/message text/metadata. Back up FILE_ENCRYPTION_KEY separately; losing/changing it makes stored file chunks unreadable. Files are not compressed or transcoded, and codec compatibility varies. Transfer speed depends on connection/storage latency; no zero-delay promise is made. Browser queues survive a pause/failure in the open conversation, not page closure/reload. Abrupt process interruption can require orphan-storage/quota reconciliation.

Manual end-to-end acceptance:

1. Stop the existing dev terminal with Ctrl+C. Run `bun run dev:lan`. Open the exact printed URL on the laptop and a phone on the same Wi-Fi.
2. Sign into the same account on both. Open My devices. Upload a photo, a short supported video, and a PDF/other test file from the phone; verify appearance on the laptop. Download and compare the saved bytes with the original.
3. Reverse the direction. Test two different accounts in a regular conversation; verify an unrelated account cannot access the attachment URL or upload session.
4. Upload a multi-MB file, pause midway, resume and verify earlier confirmed chunks are reused. Disable/restore networking and repeat. Test removal from queue, changing conversation, and reload behavior.
5. Play/seek a real MP4/WebM, preview JPEG/PNG/GIF/WebP, and download unknown/SVG/HTML as files. Codec failures should expose Reload preview/download controls.
6. Delete an attachment message, confirm future downloads fail, and check account storage is reclaimed. Exercise expired temporary-upload cleanup using an isolated test database.
7. Select each weather vibe, interact with buttons underneath, pause motion, switch tabs, and enable OS reduced motion. Check mobile keyboard/rotation and light/dark palettes.
8. Repeat over HTTPS for encrypted transfer and phone microphone testing; use a dedicated test MongoDB credential for the opt-in integration suite.

References consulted: [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), [Node authenticated encryption API](https://nodejs.org/api/crypto.html), and [browser upload progress](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload). These references informed individual controls, not a claim of complete compliance.


## Localhost WebSocket failure and response-time fixes

Reproduced against the running LAN development setup: requests with Origin `http://localhost:3000` received JSON 403 **Invalid origin**, while no-Origin liveness requests succeeded. This origin mismatch also rejected browser WebSocket upgrades. After the fix, localhost anonymous requests return the expected 401 sign-in response; an untrusted origin still receives 403.

Development now explicitly permits the configured frontend plus loopback aliases on the same protocol/port. Production remains restricted to its configured origin. CORS uses the same validated allowlist. No Origin rewriting or wildcard was introduced.

The WebSocket client now handles generic failed-upgrade closes through HTTP session validation/rotating refresh, signs out invalid sessions, stops retries on origin rejection, ignores stale socket callbacks, prevents duplicate connecting sockets, backs off, and resumes on online/visible events. Reconnection still reloads active history for consistency. Conversation-list refreshes are coalesced for bursts; initial redundant conversation invalidation is removed. Peer profiles are fetched in one batch, rather than per conversation. Short stale windows avoid duplicate focus loads.

UI changes: removed out-in navigation sequencing, shortened page/tray transitions, shortened sticker animation cycles, and seeded rain/snow particles across viewport heights so effects are visible on their first render. Motion and reduced-motion controls remain available.

Verification:

- 46 unit/regression tests, 175 assertions, API/web type checks and production build passed.
- Live API localhost origin acceptance and untrusted-origin rejection confirmed.
- `bun run test:realtime`: real Elysia/JWT/WebSocket and Vite proxy, with in-memory database fixtures; authenticated localhost upgrade with LAN-configured origin, ping/pong, hostile-origin rejection, expired access rejection and refresh/renewed upgrade passed. Fifty fixture conversations use one batched peer lookup.
- Browser smoke: simulated 1006 close with expired HTTP session refreshes once and reconnects; firing an old close callback does not create a second connection. Rain/snow particles are visible immediately. Existing file retry, previews, voice, themes, reactions, device bridge and mobile checks passed.

The proxy regression uses actual network upgrades and JWT verification but mocked database queries; the browser regression uses transport fixtures. Real MongoDB integration and physical-phone testing remain opt-in/unexecuted. No universal latency benchmark or claim that all features are optimally fast is made.

After refreshing the current page, localhost should work with the running LAN configuration. If cookies belong to a different hostname, sign in on the URL you are using. Browser cookie scopes remain host-specific. For configuration changes outside watch-mode, restart the dev command once.

Reference: [Vite proxy options](https://vite.dev/config/server-options). The API continues validating the original browser origin.

## Summer/rain visual refinement

Summer now uses a soft corner sun, thin halo and warm ambient glow. Rain uses a faint cool tint and slower window-like droplets restricted to the screen edges. Mobile reduces droplet count; snow remains unchanged.

API/web TypeScript checks and production build passed. Focused Chrome checks confirmed immediate rendering, no pointer interception, edge-only rain placement, mobile width fit, and reduced-motion shutdown. Light/dark mobile screenshots were captured and visually inspected. The full functional suite was not repeated for this isolated visual change.
