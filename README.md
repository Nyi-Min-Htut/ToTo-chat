# TOTO chat

Local real-time chat using Bun, Elysia, TypeScript, MongoDB Atlas's official driver, jose JWTs, and WebSockets. The existing Vue frontend remains available. MongoDB is the only database; no Docker or Redis is required.

## Requirements and local setup

Install Bun 1.4.4 or later using the instructions at https://bun.sh/docs/installation (on macOS: `brew install oven-sh/bun/bun`). An Atlas cluster, database user, and permitted client IP are required. Atlas supplies the replica set needed for message transactions.

1. Create an Atlas cluster. Under Database Access, create an application user with read/write access to `chat_application`. Under Network Access, allow your current public IP.
2. Copy Atlas's Drivers connection string into `MONGODB_URI` in `apps/api/.env`. URL-encode special characters in the username/password. Keep credentials server-side.
3. For a fresh checkout, run `cp apps/api/.env.example apps/api/.env` and replace both JWT secrets with distinct random values of at least 32 characters (for example, generate each with `openssl rand -base64 48`). Do not overwrite an existing configured `.env`.
4. Run from the repository root:

```sh
bun install
bun run dev
```

Open http://localhost:3000 for the landing page. Chat is at http://localhost:3000/app and the full styled HTML guide is at http://localhost:3000/guide.html. The API listens on http://localhost:3001. Vite proxies `/api` and `/api/ws` to the backend. For the backend alone:

```sh
cd apps/api
bun run dev
```

Bun loads `apps/api/.env` when running from that package. Startup validates configuration and initializes indexes; database failures stop startup without printing credentials. No service is deployed by these commands.

| Variable | Purpose/default |
| --- | --- |
| NODE_ENV | development, test, or production |
| PORT / HOST | 3001 / 0.0.0.0 |
| MONGODB_URI | Atlas driver URI including database user credentials |
| MONGODB_DATABASE | chat_application |
| JWT_ACCESS_SECRET | Distinct random secret, at least 32 characters |
| JWT_REFRESH_SECRET | Distinct random secret, at least 32 characters |
| JWT_ACCESS_EXPIRES_IN | 15m |
| JWT_REFRESH_EXPIRES_IN | 7d |
| FILE_ENCRYPTION_KEY | Required in production: 64 hex characters (32 bytes); back up separately from the database |
| FRONTEND_URL | http://localhost:3000; exact allowed browser origin |

## Deploy to Railway from GitHub

### One service for lower RAM usage

The API can serve the built website and browser WebSockets directly with `SERVE_WEB=true`. This runs one Bun process and removes the HTTP and WebSocket proxy hop. The Docker build bundles the API ahead of time and starts it with Bun's `--smol` mode. For an existing Railway deployment, configure the service that already owns your web domain:

1. Keep Root Directory `/` and leave Custom Build Command blank so Railway uses the root Dockerfile. Clear the Start Command override to use the Dockerfile command, or set it to `bun --smol apps/api/dist/index.js`. For a local production-style build, run `bun run build` to create the API bundle and web assets.
2. Copy the API service's database, JWT, file encryption, and Web Push variables to this service. Keep the same database name and keys so existing sessions, encrypted uploads, and push subscriptions carry over. Set `NODE_ENV=production`, `SERVE_WEB=true`, and `FRONTEND_URL` to the existing public HTTPS origin.
3. Set `HOST=0.0.0.0` and `PORT` to the domain's existing target port (for example, `8080`). Set Healthcheck Path to `/health/ready` and replicas to one. Remove `API_PROXY_TARGET` from this service.
4. Confirm Atlas allows the web service's outbound IPs. Deploy the service. Check `/health/ready` and `/api/v1/health` on the web domain, then sign in at `/app` and send a message. Stop the separate API service after verifying the combined deployment so Railway runs only one process.

The production MongoDB pool retains at most two application connections per server and closes idle connections after 30 seconds. MongoDB topology monitoring uses separate connections. Password operations run one at a time, and browser file uploads send one chunk at a time. New passwords use Argon2id with 19 MiB and three iterations. The previous 64 MiB hashes are replaced after a successful sign-in. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

### Two services

Connect the same GitHub repository and branch to two services in the same Railway project and environment. The examples below use `chat-api` for the backend and `web` for the frontend. Set each service's Root Directory to `/` and clear old custom Build Commands and Dockerfile overrides so Railway detects the root `Dockerfile`. The image builds the Bun workspace, including the production website and shared packages.

| Railway setting | `chat-api` service | `web` service |
| --- | --- | --- |
| Start Command | Clear the override to use the Dockerfile default | Clear the override to select `gather-web` via `API_PROXY_TARGET` |
| Healthcheck Path | `/health/ready` | `/health/ready` |
| Public Networking | Optional | Generate a Railway domain or attach your custom domain |

1. In `chat-api` variables set `PORT=3001`, `HOST=::` for Railway private networking, and `FRONTEND_URL=https://<your-web-domain>`. Set `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `FILE_ENCRYPTION_KEY`. Generate a new encryption key with `openssl rand -hex 32` for a fresh deployment. Retain the existing key when reusing a database that already contains encrypted uploads.
2. In `web` variables set `API_PROXY_TARGET=http://${{chat-api.RAILWAY_PRIVATE_DOMAIN}}:3001`. If the API has a different service name, use its name in the reference. Set `PORT=3000` for `web` and set its public domain target port to `3000`. The browser uses the frontend domain for HTTP, media, and WebSocket requests.
3. Make sure MongoDB Atlas allows the API deployment's outbound IP under Network Access and the database user can initialize indexes. Deploy the API and then the web service. Open `/app` on the web domain to verify sign-in and chat. Use one API replica because presence and rate limits are in memory.

The default container command selects the compiled Go web proxy when `API_PROXY_TARGET` is set and `SERVE_WEB` is disabled. Existing Railway start overrides using `bun run --filter=@chat/web start` also launch the compiled Go proxy from the production image. If using the combined setup, that same command respects `SERVE_WEB=true`. Keep the service's existing domain and target port. The production image ships the built app and proxy. For local use without Docker, run `bun --smol apps/web/serve.mjs` after building the site.

Set Railway's **Healthcheck Path** before deploying. Railway uses it to keep the previous deployment active until the replacement is ready. In either layout, `GET /health/ready` verifies database access. In split mode it also verifies that the web proxy can reach the API over the private network. A `503` means the deployment is still unready. [Railway healthchecks](https://docs.railway.com/deployments/healthchecks)

If the web domain displays a Railway 502 page, check the Start Command, make sure the domain target port matches `PORT`, and look for the listening message in Deploy Logs. If `/health/live` returns 200 but `/health/ready` returns 503 in split mode, check the API's own `/health/ready`, private domain, listening port, and `HOST`.

In Railway, open the service's deployment and check **Build Logs** for image build failures and **Deploy Logs** for runtime errors. Structured runtime entries include `module` and `event` for API startup, HTTP, WebSocket, media, and frontend proxy failures. Filter by a module with a query such as `@module:web.proxy`. Browser-only failures can be inspected in the browser developer tools.

The earlier implementation updated the local configuration to use `chat_application` and generated missing JWT secrets without printing them. Existing legacy database records are preserved in their original database. The new document/session schema is not a migration of the previous Redis-based application's data. Do not point it at old collections without a separate data/index migration.

## Measure chat latency and Railway memory

1. In Railway, open **Metrics** for both the web and API services and record their typical memory and CPU over a few idle minutes.
2. Sign up 10 dedicated test accounts. Save their login credentials in a JSON file outside the repo. Use an array containing one `{"identifier":"test-user","password":"test-password"}` object per account.
3. Run the load test from the repo root against your web origin. It creates a test group and saves real text messages. You can pass the printed group ID as a fourth argument to reuse the same group with the same accounts.

   ```sh
   bun run test:chat-load https://YOUR-WEB-DOMAIN /path/to/test-accounts.json 180
   ```

4. Compare the memory and CPU graphs across the printed traffic interval and the subsequent idle period. Look at both services. For each service, subtract its typical idle RAM from its peak during the test to estimate the additional RAM used for the workload. Compare the same user count, duration, and deployment settings when testing another revision.

The runner connects 2–30 accounts and rotates through them at one text message per second total. It prints p50, p95, and maximum latency for saves and WebSocket deliveries, along with HTTP errors, missed deliveries, and unexpected disconnects. A 180-second run with 10 clients attempts 180 sends and expects 1,800 WebSocket deliveries, including each sender's acknowledgment event. The test exercises a shared text conversation. Voice, file transfers, and browser rendering use different resources.

## Architecture and database

`apps/api/src/config.ts` validates startup configuration; `database.ts` owns the reusable MongoClient, document interfaces, typed collections, and repeatable indexes. `repositories.ts`, `auth.ts`, and `messaging.ts` encapsulate queries and application rules. `schemas.ts` defines TypeBox input boundaries; `routes.ts` maps HTTP requests; `app.ts` builds the app independently of startup. `realtime.ts` provides memory presence/typing and rate limiting. `storage.ts` defines the future optional file storage interface; `files.ts` implements encrypted chunk storage and private ranged downloads. `packages/contracts` retains the existing frontend DTOs/input contracts.

Collections:

- `users`: normalized unique email/username, Argon2id password hash, profile, role, active flag, timestamps.
- `conversations`: direct/group type, profile, participant membership/read timestamps, creator, canonical direct participant key, last-message preview, timestamps. A unique partial index for direct conversations prevents duplicate pairs, including concurrent requests.
- `messages`: conversation/sender ObjectIds, text/image/file/system type, content, attachment metadata, optional reply, edit/delete timestamps, creation time, client retry ID, sequence for the existing frontend. Uploaded files use encrypted binary chunks in `file_chunks` and manifests in `file_uploads`. Legacy non-upload attachment metadata remains metadata. Voice notes use a separate bounded upload endpoint and store up to 2 MB per recording in `voice_clips`.
- `contacts`: directional accepted/blocked relationships, uniquely indexed by owner and target. A block in either direction prevents new messages and conversation creation involving the blocked pair. Blocking does not revoke existing conversation membership or historical access.
- `sessions`: ObjectId, user, hashed refresh token, nullable device name, expiry/revocation/creation timestamps. Refresh tokens are never stored in plaintext.

Indexes include unique users.email/username; conversation participant membership and unique direct participantKey; messages `(conversationId, createdAt, _id)`, senderId, and unique `(senderId, clientMessageId)`; unique contact owner/target; session userId and expiresAt TTL. Expiry is also checked at request time because TTL deletion is asynchronous.

Message sends use an Atlas transaction: check membership, persist the message, increment sequence, and update the preview before committing and broadcasting. Reusing a sender/clientMessageId with the same original payload returns the saved message; conflicting payloads return 409. Only the sender can edit or delete their message. Deletion preserves a tombstone with empty content and attachments. Messages expire 24 hours after they were sent, including existing messages and messages in My devices. Expired messages and their previews are excluded from API responses immediately. A cleanup pass starts with the API and runs every minute to permanently remove expired messages, their previews, and their stored attachments. Files downloaded to a device stay on that device.

History sorts by `(createdAt, _id)` descending and returns a bounded page in ascending display order. `nextCursor` is an opaque string for the oldest item; request it to load older messages. Default limit is 50, maximum 100. Conversation and contact listings are capped at 100; user search returns at most 20 prefix matches.

## HTTP API

Canonical prefix: `/api/v1`. `/api` aliases support the existing frontend. Success responses are DTO objects or arrays. Errors use `{ "error": "message", "code": 400 }`, with 400 invalid input, 401 authentication, 403 forbidden, 404 absent/inaccessible, 409 duplicate/conflict, 429 rate limit, or 500 generic server failure. No password hashes, refresh hashes, or stack traces are returned.

| Method | Path | Body/query |
| --- | --- | --- |
| POST | /auth/register | email, username, password (12–128 chars), optional displayName |
| POST | /auth/login | identifier (username or email), password; legacy email/password or username/password also accepted |
| POST | /auth/refresh | optional refreshToken; otherwise refresh cookie |
| POST | /auth/logout | revoke current authenticated session |
| POST | /auth/logout-all | revoke all authenticated user's sessions |
| GET | /auth/me, /users/me | current user |
| PATCH | /users/me | optional displayName, avatarUrl, bio |
| GET | /users/search?q= | username prefix (2–30 chars) |
| GET / POST | /contacts | list / add `{userId}` |
| DELETE | /contacts/:userId | remove relationship |
| POST | /contacts/:userId/block | block user |
| POST | /contacts/:userId/unblock | remove block/relationship |
| POST | /conversations/direct | `{userId}` |
| POST | /conversations/group | `{name,userIds:[]}` |
| GET | /conversations | recent conversations |
| GET / PATCH | /conversations/:conversationId | view / group name, avatarUrl (creator only) |
| POST | /conversations/:conversationId/read | advance current user's read time |
| POST | /conversations/:conversationId/participants | `{userIds:[]}` (group creator only) |
| GET | /conversations/:conversationId/messages | optional cursor, limit |
| POST | /conversations/:conversationId/messages | content, clientMessageId UUID; optional type, attachments, replyTo |
| PATCH | /messages/:messageId | `{content}` |
| DELETE | /messages/:messageId | soft delete |

`GET /health` and `GET /api/v1/health` check MongoDB. `/health/live` checks process liveness; `/health/ready` checks MongoDB.

Examples (replace IDs/tokens with actual returned values):

```sh
curl -c /tmp/gather-cookies -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","username":"alice","password":"a-long-unique-password"}' \
  http://localhost:3001/api/v1/auth/register

curl -b /tmp/gather-cookies http://localhost:3001/api/v1/users/me

curl -b /tmp/gather-cookies -H 'Content-Type: application/json' \
  -d '{"userId":"OTHER_USER_OBJECT_ID"}' \
  http://localhost:3001/api/v1/conversations/direct

curl -b /tmp/gather-cookies -H 'Content-Type: application/json' \
  -d '{"content":"Hello!","clientMessageId":"27ac9e52-b7fb-4d47-82a6-872fe20b934c"}' \
  http://localhost:3001/api/v1/conversations/CONVERSATION_OBJECT_ID/messages
```

Registration/login return `{id,username,...profile,user,accessToken,refreshToken}` and set HttpOnly cookies. Message responses contain `{id,conversationId,senderId,type,content,text,attachments,replyTo,editedAt,deletedAt,clientMessageId,sequence,createdAt}`. `text` and `sequence` preserve the existing frontend contract. History returns `{items,nextCursor,hasMore}`.

## Authentication and browser requirements

Sign in with your username or email and password. Registration still requires both a unique username and email. The UI labels the sign-in field **Username or email**. Identity fields are trimmed and normalized; passwords are preserved exactly.

Use `Authorization: Bearer ACCESS_TOKEN` for API clients or credentialed cookies for the local frontend. Access JWTs expire after 15 minutes by default. Every protected request also checks the session's revocation/expiry and the user's active flag. Refresh atomically replaces the stored token hash, making each refresh token single-use. Logout revokes the session and closes its live sockets on the API instance. Sockets also revalidate on every event and every 15 seconds.

The frontend uses HttpOnly SameSite=Lax cookies, automatically refreshes once on 401, and retries requests. Production cookies have Secure and __Host- prefixes, requiring HTTPS. Do not store tokens in localStorage or put JWTs in WebSocket URLs. Browser WebSocket uses the existing access cookie; non-browser clients can send an Authorization header during upgrade. Use an exact FRONTEND_URL and credentialed fetch; a same-origin reverse proxy is recommended. Browser login and refresh deliver tokens only through HttpOnly cookies. Non-browser clients can refresh using a token in the request body. Concurrent refresh callers must share a single in-flight request because refresh tokens rotate.

CORS is restricted to FRONTEND_URL. Browser requests with other origins are rejected; CLI requests may omit Origin. In-memory rate limiting uses the actual connection IP (not untrusted forwarded headers), plus an authenticated per-user WebSocket limit. Configure proxy trust deliberately before production. Render user text through escaped bindings/textContent, as the Vue frontend does; stored text is plain text, not HTML.

Cookie-authenticated WebSocket upgrades require the configured browser origin. The static servers use a Content Security Policy that allows same-origin scripts and denies framing, and production responses include HSTS. User search and conversation peers expose profile information without email addresses or account roles. Login and registration share a process-wide limit of two concurrent password operations to cap Argon2 memory use. CI audits locked JavaScript dependencies with Bun.

## WebSocket protocol

Connect to `ws://localhost:3001/ws` directly or `/api/ws` through Vite. Authentication occurs before upgrade. JSON frames are TypeBox validated; unauthorized upgrades fail. A connection receives `{type:"ready",onlineUserIds:[...]}`. Multiple connections for the same user receive events. Membership is checked for every conversation operation.

Client events:

```json
{"type":"message:send","conversationId":"OBJECT_ID","content":"Hello","clientMessageId":"27ac9e52-b7fb-4d47-82a6-872fe20b934c"}
{"type":"message:edit","messageId":"OBJECT_ID","content":"Updated"}
{"type":"message:delete","messageId":"OBJECT_ID"}
{"type":"message:read","conversationId":"OBJECT_ID"}
{"type":"typing:start","conversationId":"OBJECT_ID"}
{"type":"typing:stop","conversationId":"OBJECT_ID"}
{"type":"ping"}
```

For send events, optional `messageType` is text/image/file (HTTP uses `type`), with optional attachments and replyTo. Server events:

- `message:new`, `message:updated`, `message:deleted`: `{type,message}`.
- `message:read`: `{type,conversationId,userId,readAt}`.
- `typing:start`, `typing:stop`: `{type,conversationId,userId}`; typing expires after five seconds or final disconnect.
- `presence:online`, `presence:offline`: `{type,userId}`, sent to conversation peers. Final socket disconnect marks offline.
- `pong`: `{type:"pong"}`.
- `error`: `{type:"error",error:{code,message}}` for handler failures. Schema-invalid frames also return an error event with code 400.

`message.created` is also emitted as a compatibility alias for the existing Vue frontend; clients should subscribe to one spelling and deduplicate by message ID. Delivery is best effort after persistence, so always retrieve history after reconnect. Persist a UUID per pending send and reuse it on retry. An idempotent retry may return the existing message over HTTP without a new live event. Refresh/reconnect on authentication expiry. The existing frontend reconnects with backoff and reloads history.

Presence, typing, and rate limits work on **one backend instance only** and reset on restart. A future Redis adapter can implement `PresenceAdapter` for fanout/presence, with distributed rate limits and typing expiry. Message persistence stays in MongoDB. For reliable distributed event replay, add a transaction outbox or MongoDB change-stream consumer alongside the adapter.

## Two-browser test

1. Run `bun run dev` and open http://localhost:3000 in two separate browser profiles (or normal and private sessions).
2. Register Alice in one, Bob in the other. Search the other username and create a direct conversation.
3. Send messages from both sessions. Open another tab in Bob's profile to check multiple sockets.
4. Disconnect one browser, send more messages, reconnect, and confirm persisted history appears. Reload both browsers to verify persistence.
5. The UI supports direct text chat, stickers, reactions, reply/edit/delete actions, typing, presence, day dividers, previews, voice notes, contextual emoji suggestions, and four color themes with light/dark modes. Groups created through the API display by name; creating/managing groups, contacts, and profile settings still require API calls. Saved checks indicate persistence, not per-message read receipts.

## Interface and guide

The local landing page lives at `/`, the Vue chat at `/app`, and the standalone explanation page at `/guide.html` (`apps/web/public/guide.html`). The guide contains all workflows from `flow.md`, with chapter search, example-copy buttons, theme control, and mobile navigation. Run `bun run guide` after editing `flow.md`; `bun run build` regenerates it automatically. Landing preview messages are explicitly illustrative and do not create accounts/messages.

## Verification

```sh
bun run check
bun test
bun run build
```

The default suite tests input contracts, rate limits, audience isolation, multiple connections, and typing expiry without external services. Atlas integration tests are explicit opt-in and create a random `chat_test_...` database, deleting only that database. Use a test user authorized to create/drop test databases. Never use a production credential.

```sh
cd apps/api
# Set TEST_MONGODB_URI to an Atlas test connection string in your shell first.
CHAT_INTEGRATION=1 bun test --timeout 20000 src/integration.test.ts
```

The integration suite exercises registration, duplicate email/username, login and wrong passwords, JWT authorization, concurrent direct creation, inaccessible conversations, persistence, retry IDs, pagination, ownership/edit/delete, unauthenticated WebSockets, two-way messaging across multiple sockets, audience isolation, refresh rotation, and revocation. A failed setup/abrupt kill can leave a test database; remove only that specific chat_test database manually.

## Future production work

Before production, add operational monitoring, backups/restore verification, TLS/reverse-proxy configuration, secret management, attachment object storage with authorization, distributed presence/rate limits if scaling, and a durable live-event relay if required. No Redis, Docker, or hosting deployment is installed/configured by this project.


## Login/JSON error troubleshooting

The UI requires the API process as well as Vite. An empty HTTP 500 from the frontend proxy used to produce `Unexpected end of JSON input`; the client now handles empty/HTML/malformed responses safely, validates successful response shapes, and the development proxy returns JSON 503 if the API is down.

```sh
# Run both from the repository root:
bun run dev
# Or run one command per terminal:
bun run dev:api
bun run dev:web
# Confirm the API/database is healthy:
curl http://localhost:3001/health
```

If the API reports a MongoDB connection/TLS failure, check the Atlas cluster is available, your current IP is in Atlas Network Access, and the database credentials/permissions are correct. A working Vite page alone does not mean the API has started. Startup diagnostics omit connection strings and secrets. Restart the API after correcting configuration. TLS certificate checking remains enabled.

POST login accepts exactly one identity field: `{"identifier":"alice","password":"your-password"}`, or an email in identifier. Existing `email` and `username` request fields also work independently. Empty/malformed inputs, unknown fields, conflicting identity fields, and attempts to change protected profile properties return JSON 400. Network/server problems never count as successful authentication. The UI does not automatically retry failed network mutations; message retries reuse a UUID.

`bun test` includes transport failures, response-schema checks, request-validation/injection tests, and concurrent refresh regression tests. Integration tests validate response DTOs as well as endpoint behavior. They can run against an isolated MongoDB replica set via TEST_MONGODB_URI, or an available Atlas test cluster; production configuration is unchanged. A temporary local test server is not required for normal development.


## Voice notes, emoji, and color themes

In a conversation, type `hehe`, `love`, `wow`, or `thanks` to see local emoji suggestions. Tap a suggestion to insert it, or open the smile icon for the emoji picker. Built-in animated sticker suggestions work without a provider key. Optional GIPHY suggestions are available after configuration and explicit opt-in; only a matching mood keyword is sent, not the full draft.

Choose Sage, Ocean, Rose, or Violet using the color swatches above your profile in the conversation list (also available on the landing page). Each palette supports light/dark mode and is saved on this browser.

Use the microphone icon to record, stop, preview, discard, and send a voice note. The browser stops at 60 seconds. The API enforces a streamed 2 MB limit, supported container signatures (WebM/Ogg/MP4), authentication, membership, blocked-contact send checks, reserved attachment keys, and per-user upload throttling. These checks do not decode or scan media or enforce server-side audio duration. Failed sends retain the clip for retry while the component stays open. Navigating away discards it and releases microphone tracks.

Voice uploads: `POST /api/v1/conversations/:conversationId/voice?clientMessageId=UUID` with raw bytes and audio Content-Type. Playback: `GET /api/v1/messages/:messageId/voice`; cookie or bearer authentication is required. Responses use `no-store`, `nosniff`, and same-origin resource policy. Clips live in `voice_clips`; deleting the message immediately blocks downloads and attempts binary cleanup. Abrupt process termination during upload can leave an unreferenced clip; storage reconciliation/quotas are future operational work. Previously downloaded recordings cannot be revoked.

Production configuration now requires an HTTPS frontend URL, enables HSTS on API responses, and explicitly enforces MongoDB TLS and certificate/hostname validation. Existing production cookies are Secure/HttpOnly. The hosting proxy must actually terminate TLS, serve the frontend over HTTPS, and proxy WebSocket upgrades; configuration validation does not provision a certificate or encrypt localhost HTTP. This is not end-to-end encryption: the backend can read messages and recordings.

Microphone capture requires localhost or HTTPS. On a phone, a plain HTTP LAN URL does not qualify; use an HTTPS development/hosting setup and configure FRONTEND_URL to that exact origin.

Browser fixture smoke test: start a separate headless Chrome profile with remote debugging on port 9223, fake media device/UI flags, and Vite on port 3000, then run `bun scripts/ui-smoke.ts`. This uses fake API responses and a synthetic microphone, not your accounts/database. See TESTING_REPORT.md for executed coverage and manual device checks.


## Automatic stickers, reactions, and 3D motion

Type `hehe`, `love`, `wow`, `thanks`, `sleepy`, or `hello` in a conversation: matching built-in stickers appear automatically. Tap one to send it as a separate persisted message; your draft stays intact. Open the sticker icon for the full twelve-sticker shelf, category filters, and label search. Sticker messages support reply/delete/retry. They cannot be edited. Existing messages need no migration.

Use the smile action beside a saved message to add one of six reactions. Tap your reaction again to remove it; choosing another replaces it. Double-click a saved bubble for a heart. The API checks membership and blocks; updates persist and broadcast to participants. `POST /api/messages/:messageId/reaction` accepts `{emoji:"❤️"}` or `{emoji:null}`. Clients cannot specify another reaction owner.

The landing page includes an interactive CSS 3D scene with a rotating cube and dimensional sticker characters. Sticker/scene animations stop after a few cycles. Use the sparkle control in the conversation list or Pause 3D motion on the landing page for calm mode. OS reduced-motion preferences also disable animation. Mobile uses a compact action row and a constrained sticker shelf; short viewports shrink suggestions to keep the composer accessible.

### Optional online sticker library

Built-in suggestions need no setup. For GIPHY content:

1. Create a web API key at https://developers.giphy.com/dashboard/.
2. Copy `apps/web/.env.example` to `apps/web/.env` only if that file does not already exist; set `VITE_GIPHY_API_KEY` there. This is a browser-visible provider key, never a JWT/database secret.
3. Restart Vite. Open the sticker shelf and enable **Online suggestions**. Type a supported mood such as `hehe`. Requests are debounced, abort stale searches, request G-rated results, and fail without disabling built-in stickers.

API research (November 13, 2026): [GIPHY](https://developers.giphy.com/docs/api/) supports sticker search; its rules require browser-direct calls, attribution, separate provider grids, and no application media/URL caching. This implementation saves provider IDs and resolves media on display, rather than storing media URLs or assets. [Tenor](https://developers.google.com/tenor/guides/quickstart) says it no longer accepts new API clients. GIPHY production usage requires its own key approval/limits. The live provider path has not been tested with a real key.

Online requests expose the selected keyword and client network details to GIPHY. Sent GIPHY stickers load directly from that service when near the viewport, even if automatic online suggestions are off. Reduced-motion uses still renditions. G-rating is a provider filter, not a guarantee that every result suits every audience.


## Phone ↔ laptop bridge and file messaging

Choose **My devices** in the conversation list. Sign into the **same account** on your phone and laptop, using the same server URL. Notes, photos, videos and files sent there appear on your signed-in devices. Download buttons explicitly save files to the device you are using. Browsers do not silently write into the laptop filesystem or continue transfers after the page closes. The laptop must be awake and reachable if it hosts the backend.

For a quick same-Wi-Fi development check:

```sh
# Stop the existing bun run dev terminal with Ctrl+C first.
bun run dev:lan
```

This prints the laptop's LAN URL, opens Vite on the network, sets the API's exact allowed browser origin automatically, and keeps the API bound to loopback behind Vite. Open the printed URL on both devices. Set `DEV_LAN_HOST=192.168.x.x bun run dev:lan` if the automatic network-interface choice is incorrect. The startup helper detects already-running local app ports and exits with an explanation. This is HTTP development access: it does not encrypt LAN traffic, and phone microphone access requires HTTPS. For secure everyday use, host the frontend/API behind HTTPS/WSS with FRONTEND_URL set to that exact HTTPS origin. No public deployment or TLS certificate is provisioned by this change.

The paperclip selects files; the image button selects photos/videos. Drop files into a conversation or paste a clipboard image into the message field. Each file can be 1 byte–100 MB; up to five are queued locally. Two 1 MB chunks transfer concurrently with visible progress. Pause stops network requests; Resume reuses confirmed chunks while that selected file remains in the current open conversation. A failed completion can be retried without making a second message. Removing a queued transfer attempts server cancellation; changing conversations/reloading discards the local queue. Temporary uploads expire after 24 hours and are reclaimed when that owner next starts an upload. This is not persistent browser/offline background sync.

File storage reserves up to 1 GB per account, counting at least 64 KB per upload for overhead. Delete sent attachment messages to release storage. Files are encrypted per chunk with AES-256-GCM and context-bound authentication. Production requires a dedicated FILE_ENCRYPTION_KEY generated using `openssl rand -hex 32`; keep it stable and backed up outside the database. Development derives a key from JWT_REFRESH_SECRET when that key is absent, so changing that secret can make old development files unreadable. No secrets are printed or placed in frontend configuration. This is server-side file encryption, not end-to-end encryption. New message text, previews, and voice recordings use a separate key derived from FILE_ENCRYPTION_KEY. Older records keep their original format until they expire. The database retains routing and attachment metadata.

Uploads and downloads check session/membership, upload ownership, blocked-contact send rules, streamed byte limits and quotas. Received chunk hashes support safe retry; secure-context browsers also send SHA-256 checksums. Only detected PNG/JPEG/GIF/WebP and MP4/WebM containers receive inline media previews; actual codec support depends on the device. Other formats (including SVG/HTML) are forced downloads with `nosniff` and a sandbox CSP. Video uses authenticated single-range requests for seeking. Downloads use no-store and safe filenames. General file contents are not malware scanned, and this implementation has not received an independent security audit. Transport protection still depends on real HTTPS hosting. A started download or previously saved copy cannot be revoked by deleting a message.

Transfer speed depends on file size, connection, MongoDB latency and device performance. Chunking avoids starting over after an interruption and bounds memory; it cannot promise instant transfers. This implementation preserves file bytes without compression/transcoding and uses the existing MongoDB setup rather than introducing an external storage account.

Routes (also available under `/api/v1`):

- `POST /api/conversations/vault`: idempotently create/open the current account's private device conversation.
- `POST /api/conversations/:id/uploads`: `{name,size,clientMessageId}` → upload ID, 1 MB chunk size and received indices.
- `POST /api/uploads/:id/chunks/:index`: raw chunk; optional `X-Chunk-Sha256` checksum.
- `POST /api/uploads/:id/complete`: seal and persist/broadcast one attachment message.
- `DELETE /api/uploads/:id`: cancel an unfinished upload.
- `GET /api/messages/:id/file`: authenticated attachment download; `?inline=1` for supported media; single HTTP Range supported.

## Appearance

Use the **Theme** dropdown on the landing page or in the conversation list to choose Sage, Ocean, Rose, or Violet in light or dark mode. Your choice is saved in the browser.

## Localhost WebSocket recovery and responsiveness

Development allows the configured FRONTEND_URL plus localhost/127.0.0.1/[::1] aliases using the same protocol/port. This lets a `dev:lan` session also work at localhost. Production still accepts only the configured origin; origins are not rewritten or accepted with a wildcard. A localhost 403 **Invalid origin** used to block both requests and WebSocket upgrades.

Failed WebSocket upgrades now verify the HTTP session and use the existing rotating refresh flow before retrying. Revoked/expired sessions return to sign-in; blocked origins stop automatic retries with an explanation. Online/visible events resume disconnected sockets, old socket callbacks are ignored, and retry uses backoff. Conversation peer profiles load in one batch rather than one query per row, and burst updates coalesce conversation-list refreshes. Route and tray transitions are shorter.

`bun run test:realtime` starts an isolated real API and Vite proxy with in-memory database fixtures on temporary ports. It tests authenticated upgrade/ping, hostile-origin rejection, expired access/refresh recovery and batched profile lookup without accessing MongoDB or real accounts. `bun scripts/ui-smoke.ts` also tests abnormal-close refresh and stale-socket suppression using browser transport fixtures. These do not replace real Atlas/two-device integration testing.

## Phone notifications

Deploy the latest API and web builds to your HTTPS site. Generate one VAPID key pair with `bunx web-push generate-vapid-keys`. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (a `mailto:` contact address) on the API service, then restart it. Keep the same keys across deploys and store the private key in the server environment.

On iPhone or iPad (16.4 or later), open TOTO in Safari. Tap Share, choose Add to Home Screen, and enable Open as Web App if shown. Launch TOTO from the new icon and sign in. In TOTO, tap Allow notifications above the conversation list, then tap Allow in the permission prompt. In iOS Settings → Notifications → TOTO, enable the Lock Screen and Banners alerts you want. Enable Sounds if the option appears, and check Silent Mode and Focus.

On Android, open the HTTPS site in Chrome. Installation from Chrome’s menu is optional. In TOTO, tap Allow notifications above the conversation list, then tap Allow in the permission prompt. If Chrome has blocked the site, open Chrome Settings → Site settings → Notifications. For sound or pop-up banners, long-press a TOTO notification and open its settings. Choose Default or Alerting and turn on Pop on screen if offered. Check notification volume and Do Not Disturb.

Enable device alerts separately on each phone. Background delivery requires an active sign-in session. The phone controls the background alert sound. For an in-app chime, turn on Play a sound while TOTO is open and tap Preview sound. To test a background alert, lock the phone and have a second account send a message. Tapping the alert opens the conversation.
