# TOTO Chat

**A full-stack messaging demo for desktop and mobile.**

I built TOTO to explore what goes into an everyday messenger, from live message delivery to voice notes and file sharing. The chat layout groups messages from the same sender into compact bubbles, and **My devices** gives you a private conversation for sending a photo, file, or note from your phone to your laptop.

## What you can do

- **Chat in real time** in one-to-one and group conversations, with typing indicators, online status, and read receipts.
- **Keep the conversation going** with replies, reactions, edits, stickers, and emoji suggestions.
- **Share photos, files, and voice notes.** File uploads can resume after an interruption.
- **Make it your own** with themes, animated mood effects, and optional push notifications. On supported browsers, you can install TOTO as a web app.
- **See the last 24 hours** of messages and attachments in each conversation.

## How I built it

| Layer | Tools and responsibilities |
| --- | --- |
| Frontend | Vue 3 and TypeScript for the responsive interface, Pinia for preferences, and TanStack Query for server state. |
| Backend | Bun and Elysia for the API, with WebSockets for live messages, presence, and typing events. |
| Data | MongoDB for accounts, conversations, and messages. The server encrypts new message content and uploads at rest. |

## A look at the app

**Desktop** · Browse conversations and chat side by side.

![TOTO desktop chat with a conversation sidebar and compact message bubbles](docs/images/chat.png)

**Mobile** · Open a conversation in a single-column view with the composer at the bottom.

<img src="docs/images/chat-mobile.png" width="390" alt="TOTO mobile chat with compact message bubbles and a touch-friendly composer">

The screenshots use sample conversations.
