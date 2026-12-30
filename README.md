# MeBit Telegram Bot Manager

Full-stack Telegram support forwarding, hourly auto-reply, offline follow-up, and rate-limited Firebase broadcast management platform with a web admin dashboard.

---

## Features

### Telegram Bot Automation
- **Instant Admin Forwarding:** Every incoming user message is immediately forwarded to the configured Admin Chat ID. Replying directly to a forwarded message relays the admin's reply straight back to that user with no extra confirmation clutter in the admin chat.
- **Bold Formatting by Default:** All outgoing bot messages (`/start` greeting, wait reply, offline follow-up, broadcasts, and admin replies) are sent in **bold** HTML (`<b>...</b>`), controllable from the **Bot Rules** page.
- **`/start` Greeting:**
  ```text
  হ্যালো {name}
  স্যার আপনাকে কিভাবে সাহায্য করতে পারি ?
  ```
- **Hourly Wait Reply (1-hour cooldown per user):**
  ```text
  কিছুক্ষণ অপেক্ষা করুন..
  ```
  Sent once every cooldown window (default 60 minutes) per user.
- **Offline Follow-up Notice:**
  ```text
  এডমিন এখন অফলাইন আছে অনলাইন হলেই তোমাকে রিপ্লাই দিবে
  ```
  Sent once per cooldown cycle after the configured number of follow-up messages (default 2) following the wait reply.

### Queue-Based Broadcast System (Telegram Policy Compliant)
- **Sequential Smart Queue:** Messages are queued in Firebase Realtime Database (`botData/broadcasts`) and processed one user at a time.
- **Official Rate Limits:**
  - Minimum **1 second (`1000ms`)** delay between messages
  - Maximum **20 messages** per batch
  - Minimum **5 seconds (`5000ms`)** pause after each batch
  - **HTTP `429 Too Many Requests`** (`parameters.retry_after`) always takes highest priority over fixed delays
- **Error Handling & Deduplication:**
  - `403 Forbidden` marks the user as blocked/inactive in Firebase so future broadcasts skip them
  - `5xx` server errors retry up to 3 times with exponential backoff
  - Permanent errors (such as `400`) skip safely and increment `Failed`
  - `deliveredUserIds` and `processedUserIds` prevent duplicate sends to the same user
- **Admin-Only `/broadcast` Workflow & Controls:**
  - Only the configured Admin Chat ID can run `/broadcast`, `/stats`, or `/cancel`
  - Step-by-step preview with inline confirmation buttons (`Send`, `Edit`, `Cancel`)
  - **Pause**, **Resume**, and **Stop** controls from both Telegram inline buttons and the web dashboard
  - Only one active (`running` or `paused`) broadcast is allowed at a time
  - Live progress statistics matching:
    ```text
    🕒 Sending of the broadcast post to 5 users is started!

    Sent: 5 from 5 (100%)
    Blocked: 0
    Failed: 0
    Waiting: 0
    Batch: 1 / 1
    Date and time of statistics update: 2026-12-27T05:37:05.167Z
    ```

### Sleep-Mode & Restart Recovery
- Telegram `updateOffset` is persisted in Firebase (`botData/meta/updateOffset`) after every processed update and `deleteWebhook` never drops pending updates.
- Messages sent while the server is asleep or restarting are automatically fetched, forwarded, and replied to once the server comes back online.
- Any `running` broadcast automatically resumes from its saved queue index after a restart.

### Web Admin Dashboard
- **Overview:** Live subscriber metrics, service connection status (Telegram Bot API & Firebase RTDB), active rule summary, sleep recovery offset, latest broadcast statistics, and recent activity logs.
- **Subscribers:** Searchable/filterable table (`All`, `Active`, `Blocked`, `Telegram`, `Simulator`), direct reply, 1-hour cooldown fast-forward, block/unblock, and delete actions.
- **Broadcasts:** Compose, review, send, pause, resume, stop, and track live queue progress and history.
- **Simulator:** Split-pane **User Chat** and **Admin Chat** test bench to verify all bot rules and inline broadcast buttons locally.
- **GitHub Push:** Server-side GitHub REST API push using `GITHUB_TOKEN` from environment secrets (never exposes or requests tokens in the browser; automatically skips `node_modules`, `dist`, `.git`, and secret `.env` files, and bootstraps empty repositories automatically).
- **Bot Rules:** Edit all bot message templates, **Admin Chat ID**, bold formatting toggle, auto-forward toggle, cooldown minutes, follow-up message trigger, and broadcast rate-limit settings directly from the website, plus one-click **Reset Defaults**.

---

## Environment Variables

Configure these in `.env` (locally) or in your hosting platform's **Secrets / Environment Variables** panel. Never commit real tokens or secrets to Git.

```env
PORT=3000
NODE_ENV=production

# Required for live Telegram Bot API polling & sending
TELEGRAM_BOT_TOKEN=

# Telegram Admin Chat ID allowed to receive forwarded messages and run /broadcast
ADMIN_CHAT_ID=5569819998

# Firebase Realtime Database root URL
FIREBASE_DATABASE_URL=https://me-bit-default-rtdb.firebaseio.com

# Optional: Server-side GitHub Push feature (Settings -> Secrets)
GITHUB_TOKEN=
GITHUB_REPO_URL=https://github.com/owner/repo.git
```

---

## Firebase Realtime Database Structure

```text
botData/
├── users/{userId}           # Subscriber profile, cooldown state, blocked/optedIn flags
├── messages/{messageId}     # Recent incoming, outgoing, forwarded, and broadcast logs
├── forwardMap/{msgId}       # Maps forwarded admin message IDs back to original userId
├── broadcasts/{broadcastId} # Persistent broadcast queue, progress counters, dedupe maps
├── adminSessions/{chatId}   # Admin /broadcast wizard step and draft text
├── settings/                # Editable bot templates, bold toggle, timing, and rate limits
└── meta/                    # updateOffset, lastWakeAt, lastRecoveredUpdates
```

---

## Local Development

```bash
npm install
npm run dev
```

The app runs on `http://localhost:3000` (Express backend + Vite middleware).

---

## Production Build & Start

```bash
npm install
npm run build
npm run start:prod
```

- `npm run build` builds both the frontend (`dist/`) and the standalone Node.js server bundle (`dist/server.mjs`).
- `npm run start:prod` runs `NODE_ENV=production node dist/server.mjs` and works on Node.js 20+ without needing `tsx`.
- Note: `npm start` (`node server.ts`) requires Node.js 22.6+.

Type-check:

```bash
npm run lint
```

---

## Hosting Notes

Because this project runs a persistent Express server with Telegram long-polling (`getUpdates`) and a background queue worker:
- **Recommended (runs as-is):** Long-running Node.js hosts such as **Bot-Hosting.net**, **FPS.ms**, **Render.com** (Web Service), **Koyeb**, **Railway**, **Fly.io**, or **Oracle Cloud Always Free** (Ubuntu VM + PM2).
- **Serverless platforms** (such as Vercel or Cloudflare Workers) do not run continuous background polling loops without rewriting the bot to use Telegram Webhooks and an external queue/cron runner.
- If using a free tier that sleeps when idle, ping `/health` periodically (for example every 5 minutes via UptimeRobot).

### Troubleshooting (Hosted Bot Not Responding)
1. **HTTP `409 Conflict`:** Telegram allows only **one** running `getUpdates` poller per bot token. If AI Studio preview and your external host run the same `TELEGRAM_BOT_TOKEN` at the same time, stop the other instance or use a separate test token.
2. **Missing Environment Variables:** `.env` secrets are never pushed to GitHub. Add `TELEGRAM_BOT_TOKEN`, `ADMIN_CHAT_ID=5569819998`, `FIREBASE_DATABASE_URL=https://me-bit-default-rtdb.firebaseio.com`, and `NODE_ENV=production` in your host's Environment Variables panel.
3. **Build / Start Commands:** Set Build Command to `npm install && npm run build` and Start Command to `npm run start:prod`.
4. **Health Check:** Open `https://your-host-url/health` to confirm `telegramConnected`, `pollingActive`, and `firebaseConnected`.

---

## Security Notes

- `TELEGRAM_BOT_TOKEN` and `GITHUB_TOKEN` are read exclusively on the server and are never exposed to the browser or returned in API responses.
- All user-supplied text sent with Telegram `parse_mode: 'HTML'` is HTML-escaped.
- Admin commands and inline callback actions strictly verify the effective Admin Chat ID.
- Secret `.env` files are excluded from Git and from the server-side GitHub Push feature.
