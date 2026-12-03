# TOTO Chat

**A full-stack messaging demo for desktop and mobile.**

I built TOTO to see how much of an everyday messenger I could deliver in a small web app. The project covers the full path from composing a message to storing it, delivering it live, and picking up the conversation on another device. **My devices** also gives you a private chat for sending a photo, file, or note between your phone and laptop.

## What you can do

- **Chat in real time** in one-to-one and group conversations, with typing indicators, online status, and read receipts.
- **Keep the conversation going** with replies, reactions, edits, stickers, and emoji suggestions.
- **Share photos, files, and voice notes.** File uploads can resume after an interruption.
- **Make it your own** with themes, animated mood effects, and optional push notifications. On supported browsers, you can install TOTO as a web app.
- **See the last 24 hours** of messages and attachments in each conversation.

## Tech stack

| Layer | Tools and responsibilities |
| --- | --- |
| Frontend | Vue 3 and TypeScript for the responsive interface, Pinia for preferences, and TanStack Query for server state. |
| Backend | Bun and Elysia for the API, with WebSockets for live messages, presence, and typing events. |
| Database | MongoDB Atlas, accessed through the MongoDB Node.js driver. |
| Shared code | TypeScript and Zod for API and client data contracts. |

## How I modeled the data

I kept users, sessions, conversations, and messages in separate MongoDB collections. A conversation embeds its participants and their read positions, plus a recent-message preview for the inbox. Messages are stored separately so the app can load older history a page at a time. Each message references its conversation and sender and carries a sequence number, a client-generated ID, and any replies, reactions, or attachment references.

A message write assigns its sequence and updates the conversation preview in one transaction. A unique index on the sender and client-generated ID prevents a retry from creating a second message. File uploads store chunks separately so a retry can resume from the last completed chunk.

## What I optimized

- **Faster inbox loads.** Batch peer-profile lookups and use an index to page through message history.
- **Less work per request.** Fetch the session and account in one database operation. In a local benchmark with simulated database latency, session validation p95 fell from **26.8 ms to 13.7 ms**. [Benchmark details](PERFORMANCE_REPORT.md)
- **Lower startup and upload overhead.** Load Settings on demand and limit how much upload data the server buffers at once.

## Security

I use Argon2id for password hashing, rotating refresh tokens with revocable sessions, and HttpOnly cookies that require HTTPS in production. The API checks browser origins and conversation membership before granting access. New message text and uploaded files use AES-256-GCM encryption at rest. The server can decrypt content for delivery, so chats are **not end-to-end encrypted**.

## A look at the app

**Desktop** · Browse conversations and chat side by side.

![TOTO desktop chat with a conversation sidebar and compact message bubbles](docs/images/chat.png)

**Mobile** · Open a conversation in a single-column view with the composer at the bottom.

<img src="docs/images/chat-mobile.png" width="390" alt="TOTO mobile chat with compact message bubbles and a touch-friendly composer">

The screenshots use sample conversations.
