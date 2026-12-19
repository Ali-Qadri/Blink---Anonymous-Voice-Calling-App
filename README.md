# Blink

Anonymous, temporary voice calling. Open the site, press **Start as Guest**, get a six-digit ID, share it, talk. No email, phone number, password or permanent account. Each browser tab is its own identity, and the ID disappears when the tab closes.

Stack: Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Lucide · Firebase Anonymous Auth · Cloud Firestore · Firebase Admin SDK · LiveKit Cloud (WebRTC) · Zod.

---

## How it works

### Identity per tab

1. **Start as Guest** signs in anonymously with Firebase. Auth state is persisted in **sessionStorage** (`browserSessionPersistence`), so it is scoped to one tab and survives a refresh of that tab.
2. `POST /api/guest/create` verifies the Firebase ID token, generates a 256-bit session secret, stores only its SHA-256 hash, and claims a random six-digit ID (`crypto.randomInt`) inside a Firestore transaction.
3. The tab stores `{sessionId, secret, publicId}` in sessionStorage. localStorage is never used.
4. Every privileged request carries the Firebase ID token **and** the session credential (`x-blink-session: <sessionId>.<secret>`). The server checks that the credential's hash matches and that it belongs to that Firebase user.

**Duplicated tabs:** browsers copy sessionStorage when you duplicate a tab. A newly loaded tab asks the other tabs over `BroadcastChannel` whether its stored session is already live. If another tab answers, the new tab discards the copy and starts fresh.

### Lifecycle

| Event | What happens |
| --- | --- |
| Heartbeat every 15 s | `expiresAt = now + 60 s` (reachable window), `purgeAt = now + 5 min` |
| Tab switched or hidden | Nothing. Heartbeats continue, and the tab sends one right away when it becomes visible again |
| `pagehide` (close, refresh, navigate) | `sendBeacon` → `/api/guest/leave` (`pagehide`): session goes offline immediately, any call or ringing request is ended, and the identity is kept for a **15 s grace period** |
| Refresh | The new page's first heartbeat (within the grace period) restores the **same ID** |
| Tab closed | No heartbeat arrives, so the session is purged when the grace period ends |
| Crash or lost network | No heartbeats. The guest is offline after 60 s and purged after 5 min |
| End session button | Immediate purge |

Purging deletes the session, its signal document and its ID claim, and ends any call. It runs:

- opportunistically after heartbeats (at most every 30 s per server instance, using `after()`),
- from `/api/cron/cleanup` (Vercel Cron, daily backstop),
- lazily: an expired session can never authenticate, be found, or receive a call.

### Public ID uniqueness

`public_ids/{publicId}` → `{sessionId}`. Inside a transaction, an ID is claimed only if that document is missing or points to a session past its `purgeAt`. Collisions retry with a new random ID (up to 12 times). Client-supplied IDs are never trusted.

### Calling

```
caller  ── POST /api/call/request {publicId} ──▶ server: validate, lookup, busy checks, create call_requests (ringing, 30 s)
receiver ◀── Firestore onSnapshot(guest_signals/{own id}) ── incoming call
receiver ── POST /api/call/respond {accept} ──▶ server: create LiveKit room (max 2), active_calls, both sessions linked
both     ── POST /api/call/token ──▶ server derives the room from the caller's own session and returns a 10-minute JWT
both     ── WebRTC via LiveKit Cloud (microphone only)
either   ── POST /api/call/end ──▶ mark ended, notify both, delete the room (force-disconnects)
```

- **Realtime:** each client listens only to its own `guest_signals/{sessionId}` document, which the server updates on every state change. If the listener can't run (for example because rules aren't deployed), the client falls back to polling `/api/guest/status` every 2.5 s.
- **Timeout:** after 30 s both clients report a timeout. The server accepts it only if the request really has expired. Every server transition also checks expiry.
- **Unexpected disconnects:** LiveKit handles network reconnection. If the peer leaves, the remaining client ends the call. If the tab closes, the pagehide beacon ends it. If a session is purged, its call is ended. The optional LiveKit webhook ends calls server-side.
- All transitions run in Firestore transactions with server-side checks: only the receiver can accept or decline, only the caller can cancel, only participants can end a call or get a token.

### Firestore layout

| Collection | Purpose | Client access |
| --- | --- | --- |
| `guest_sessions` | `publicId, firebaseUid, sessionSecretHash, status, createdAt, lastSeenAt, expiresAt, purgeAt, activeCallId, pendingRequestId` | none |
| `call_requests` | `callerSessionId, receiverSessionId, caller/receiverPublicId, status, createdAt, expiresAt, respondedAt, activeCallId, endReason, purgeAt` | none |
| `active_calls` | `callRequestId, callerSessionId, receiverSessionId, caller/receiverPublicId, roomName, status, createdAt, endedAt, endReason, purgeAt` | none |
| `public_ids` | ID → session claim | none |
| `guest_signals` | `firebaseUid, publicId, sessionStatus, call{requestId, role, peerPublicId, status, activeCallId, expiresAtMs, reason}` | read own only |
| `rate_limits` | hashed fixed-window counters | none |

Statuses: `ringing · accepted · rejected · cancelled · ended · expired`. Audio is never stored.

### Security summary

- 256-bit session secrets, stored only as SHA-256 hashes and compared in constant time.
- Every privileged route requires a verified anonymous Firebase ID token, a matching session credential, and a same-origin `Origin`.
- Firestore rules deny everything except reading your own signal document. All writes go through the Admin SDK.
- Zod validation on every body. Client-supplied session IDs, participant IDs and room names are never accepted.
- LiveKit tokens are minted server-side, last 10 minutes, are limited to one room, and can only publish the microphone (no data or video). Room names are 128-bit random and rooms are capped at 2 participants.
- Rate limits stored in Firestore, so they hold across serverless instances:
  - guest creation: 20 per IP and 5 per Firebase user, per 10 min
  - calls: 6 per minute per session and 60 per IP per 10 min
  - **unknown-ID lookups:** 10 per session and 30 per IP per 10 min (slows ID enumeration)
  - the same callee: 5 per 10 min
  - **3 declines from the same person within 15 min block further calls to them**
  - tokens: 20 per minute
- Peers see only each other's six-digit IDs. Firebase UIDs, session IDs and secrets are never exposed. The LiveKit identity is the public ID.

---

## Setup

### 1. Firebase (project `blink-a0676`)

1. **Authentication → Get started → Sign-in method → Anonymous → Enable.** Until this is done, sign-up fails with `CONFIGURATION_NOT_FOUND`.
2. **Authentication → Settings → Authorized domains:** add your production domain (`localhost` is there by default).
3. **Firestore Database → Create database** (production mode, any region).
4. Deploy the security rules and TTL policies (from this folder):
   ```powershell
   npx firebase-tools login
   ```
   ```powershell
   npx firebase-tools deploy --only firestore
   ```
   This deploys `firestore.rules` and the TTL policies in `firestore.indexes.json` (`rate_limits.expiresAt`, `call_requests.purgeAt`, `active_calls.purgeAt`).
5. **Project settings → Service accounts → Generate new private key.** Put `project_id`, `client_email` and `private_key` from the JSON into `.env.local`. Keep the key on one line with literal `\n` and wrap it in double quotes.
6. Optional: under Identity Platform, turn on automatic cleanup of anonymous accounts.

### 2. LiveKit Cloud

1. In cloud.livekit.io, open your project, then **Settings → API keys**. Copy the key, the secret and the `wss://…livekit.cloud` URL.
2. Optional, recommended in production: **Settings → Webhooks →** `https://<your-domain>/api/livekit/webhook`, signed with the same API key.

### 3. Environment

Copy `.env.example` to `.env.local` and fill it in. See the comments in that file for where each value comes from. Only `NEXT_PUBLIC_*` values reach the browser.

### 4. Run

```powershell
npm install
```
```powershell
npm run dev
```

Open http://localhost:3000 in two different tabs or browsers. Microphone access needs `localhost` or HTTPS. To test from a phone on your LAN, use an HTTPS tunnel.

---

## Testing

```powershell
npm run typecheck
```
```powershell
npm run lint
```
```powershell
npm test
```
```powershell
npm run build
```

`npm test` runs the Vitest unit tests: ID format and distribution, credential format and hashing, input validation, rejection of client-supplied room or session fields, and the user-facing call messages.

**End-to-end (two independent browser contexts, real Firebase and LiveKit):**

```powershell
npx playwright install chromium
```
```powershell
npm run test:e2e
```

`tests/e2e/blink.spec.ts` covers: a separate ID per context and per tab, keeping the ID across a refresh, an unreachable ID after a tab closes, self-calls, unknown IDs, decline, cancel, the 30 s timeout, accept with **two-way audio checked through Chromium's fake microphone tone**, mute, hang up, closing a tab mid-call, microphone denial, unauthorized API calls, forged credentials and cross-origin requests. Set `BLINK_BASE_URL` to test a deployed instance.

Manual checks worth doing on a real deployment: two real devices on different networks, toggling airplane mode mid-call (LiveKit reconnects, and the call ends if it can't), and closing the browser completely (the ID is gone after the grace period, or within 60 s for calls).

---

## Deploy (Vercel)

1. Import the repository in Vercel.
2. Add every variable from `.env.example` in Project → Settings → Environment Variables. For `FIREBASE_PRIVATE_KEY`, paste the key with `\n` escapes. Set `CRON_SECRET` to a long random string.
3. Deploy, then add the Vercel domain to Firebase Auth's authorized domains. If you also serve a custom domain, add the other origin to `ALLOWED_ORIGINS`.
4. `vercel.json` schedules `/api/cron/cleanup` daily (the Hobby plan allows one cron run per day). Heartbeat-driven sweeps handle cleanup in between.

---

## Project structure

```
app/
  page.tsx                      → <BlinkApp/>
  api/guest/{create,heartbeat,leave,status}/route.ts
  api/call/{request,respond,cancel,token,end}/route.ts
  api/cron/cleanup/route.ts     → backstop sweeper
  api/livekit/webhook/route.ts  → optional server-side call end
components/  BlinkApp, Welcome, GuestIdentity, DialPad, OutgoingCall, IncomingCall,
             ActiveCall, CallControls, AudioActivity, ConnectionStatus, Notice, ui
hooks/       useGuestSession (identity, heartbeat, lifecycle, realtime signal)
             useCallController (call state machine, actions, notices), useRingtone
lib/
  firebase/{client,admin}.ts    auth/guest-session.ts   session/session-manager.ts
  calls/{model,call-service}.ts livekit/server.ts       rate-limit.ts
  validation/schemas.ts         api/{errors,request}.ts client/*   config.ts  types/
firestore.rules  firestore.indexes.json  firebase.json  vercel.json
tests/unit  tests/e2e
```

The call UI is a state of the single page rather than a separate `/call` route. A route change would re-run the tab's identity and heartbeat logic in the middle of a call, and keeping one page avoids that.

## Known limitations

- `pagehide` also fires on refresh, so **refreshing during a call ends that call**, but the ID is kept. This is deliberate: a closed tab can never leave the other person in a ghost call.
- Background tabs may throttle timers. The 5-minute purge window tolerates that, but a heavily throttled idle tab can briefly show as offline to callers.
- Distinguishing "ID not found" from "offline" (both required) reveals whether an ID exists. Enumeration is limited by the unknown-ID rate limits.
