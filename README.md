# Live Rooms: realtime chat demo

A small realtime chat built to show the hard parts of chat done properly: live delivery, presence, typing, and **no lost or duplicated messages when the connection drops**.

![Live Rooms](docs/chat-light.jpg)

**Stack:** Next.js (App Router, TypeScript) · Supabase (Postgres, Auth, Realtime, row-level security) · Tailwind CSS · Phosphor icons. Built with Claude Code.

## What it does

- Rooms with live messages (Supabase Realtime on Postgres inserts)
- Online count and avatars (Realtime presence), "X is typing" (broadcast)
- Guest sign-in (anonymous auth) or email + password
- Paged history ("Load earlier" keeps your scroll position)
- Light and dark mode, phone layout, 16px inputs so iOS doesn't zoom

## How it handles bad connections

| Problem | What the app does |
|---|---|
| Message sent while offline | Shown right away as "sending", saved in a local outbox (survives reload), sent when the connection returns |
| Same message sent twice (retry, two tabs, flaky network) | Each message carries a `client_id` generated on the device. A unique constraint makes a resend a no-op, and the UI merges by `client_id` |
| Messages posted while you were disconnected | Every message gets a server sequence number (`id`). After each reconnect the app fetches everything after the last id it has, so there are no gaps |
| Out-of-order delivery | The list is ordered by the server sequence, never by device clock. Pending messages stay below confirmed ones in send order |
| Send fails | Message is marked failed with a Retry button |

The merge rules live in [`src/lib/messages.ts`](src/lib/messages.ts) with tests in [`src/lib/messages.test.ts`](src/lib/messages.test.ts).

Tested end to end: realtime service stopped, one user sent a message and another posted two; after restart all three appeared once, in order (6 rows in the database, no duplicates).

## Security

Row-level security is on for every table. Anyone signed in can read the public rooms, but can only insert messages as themselves (`user_id = auth.uid()`). Length limits are enforced in the database, not just the UI.

## Run it locally

Needs Node 22 and Docker.

```bash
npm install
supabase start                       # local Postgres + Auth + Realtime, applies the migration
supabase status -o env               # copy API_URL and PUBLISHABLE_KEY into .env.local as
                                     # NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_KEY
npm run dev
npm test                             # message ordering / dedupe tests
```

Open two browser windows to watch messages, presence and typing move between them.
