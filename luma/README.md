# Luma Developer Manual

This is a beginner-friendly guide to understand, run, debug, and extend the Luma app.

## 1) What Luma is

Luma is a chat SaaS app where:
- users sign in with Google,
- each user gets their own OpenClaw AI container,
- chat requests are proxied to that user container,
- credits are deducted per message.

At a high level:
- **Web app** (Next.js) handles UI and calls API.
- **API app** (Fastify) handles auth, sessions, credits, instance lifecycle, and chat proxying.
- **Postgres** stores users/sessions/instances/credit history.
- **Docker** runs one OpenClaw container per user.

---

## 2) Repository structure

```text
luma/
|- apps/api/          Fastify API (Node.js, ESM)
|  |- src/index.js    API bootstrap
|  |- src/db/index.js DB schema/init
|  |- src/routes/     auth/chat/credits endpoints
|  `- src/services/container.js  Docker + OpenClaw lifecycle
|- apps/web/          Next.js frontend
|  |- src/app/        pages (/ , /login, /chat, /settings)
|  |- src/components/ reusable UI (Header, ChatWindow)
|  `- src/lib/api.ts  all frontend API calls
|- docker-compose.yml Local/dev stack
|- luma-stack.yml     Docker Swarm deployment stack
|- deploy-luma.sh     Swarm deploy helper script
|- .env.example       Environment template
`- .env               Local env (never commit real secrets)
```

---

## 3) Core architecture and data flow

### 3.1 Login + session flow

1. User opens `/login`.
2. User clicks "Sign in with Google" (frontend sends them to `GET /api/auth/google`).
3. API redirects to Google OAuth consent.
4. Google redirects back to `GET /api/auth/google/callback`.
5. API exchanges code for access token, fetches Google profile, upserts user in DB.
6. API creates a session token in `sessions` table and sets `session` cookie.
7. API redirects user to frontend `/chat`.

Session validation is done on every API request via Fastify `preHandler` hook (`authMiddleware`).

### 3.2 First chat open (instance provisioning)

When user opens `/chat`:
1. Frontend calls `auth.me()`.
2. Frontend calls `chat.status()`.
3. If no ready instance, frontend loops on `chat.provision()`.
4. API `ensureContainer(userId)` creates/starts/repairs user container if needed.
5. API probes readiness (`waitForReady`) and returns:
   - `{ ready: true, phase: 'ready' }` when ready,
   - `202 { ready: false, phase, retryAfter }` while still warming up.
6. Frontend keeps polling until ready, then shows chat UI.

### 3.3 Send message flow

`POST /api/chat` does:
1. auth check,
2. input validation,
3. credits check,
4. ensure instance exists/runs,
5. wait for readiness (short bounded wait),
6. proxy message to OpenClaw `/v1/chat/completions`,
7. deduct credits and store transaction,
8. return assistant response + new credit balance.

---

## 4) Database model (created by API at startup)

Defined in `apps/api/src/db/index.js`.

- `users`
  - identity + profile + credits + admin flag
- `sessions`
  - cookie token -> user mapping with expiry
- `instances`
  - one row per user instance (`UNIQUE user_id`)
  - stores Docker container id/name + gateway token + status
- `credit_transactions`
  - ledger for every credit change

Important rule: `instances.user_id` is unique, so one AI container per user.

---

## 5) API reference

All routes are in `apps/api/src/routes`.

### Health
- `GET /api/health`
  - response: `{ ok: true }`

### Auth
- `GET /api/auth/google`
  - starts OAuth flow (redirect)
- `GET /api/auth/google/callback`
  - handles OAuth callback, sets cookie, redirects to frontend
- `GET /api/auth/me`
  - auth required
  - response: user profile + credits + admin flag
- `POST /api/auth/logout`
  - clears session
- `POST /api/auth/delete-permanent`
  - deletes user container + user data

### Chat
- `GET /api/chat/status`
  - auth required
  - response example (no instance):
    ```json
    { "provisioned": false, "ready": false, "phase": "not-created" }
    ```
  - response example (warming):
    ```json
    { "provisioned": true, "ready": false, "phase": "starting", "status": "running", "since": "..." }
    ```
  - response example (ready):
    ```json
    { "provisioned": true, "ready": true, "phase": "ready", "status": "running", "since": "..." }
    ```

- `POST /api/chat/provision`
  - auth required
  - non-blocking provisioning endpoint
  - ready:
    ```json
    { "ready": true, "phase": "ready" }
    ```
  - still warming:
    ```json
    { "ready": false, "phase": "starting", "retryAfter": 3 }
    ```

- `POST /api/chat`
  - auth required
  - body:
    ```json
    {
      "messages": [
        { "role": "user", "content": "Hello" }
      ]
    }
    ```
  - success:
    ```json
    { "content": "Assistant reply", "credits": 0.999 }
    ```

### Credits
- `GET /api/credits/balance`
- `GET /api/credits/transactions?limit=50&offset=0`
- `POST /api/admin/credits` (admin only)

---

## 6) Frontend pages and components

### Pages
- `apps/web/src/app/page.tsx`
  - root page, redirects to `/chat` or `/login`
- `apps/web/src/app/login/page.tsx`
  - Google login entry page
- `apps/web/src/app/chat/page.tsx`
  - chat shell + provisioning loop logic
- `apps/web/src/app/settings/page.tsx`
  - user profile, credits, instance state, logout/delete actions

### Components
- `apps/web/src/components/ChatWindow.tsx`
  - sends messages via API and renders conversation
- `apps/web/src/components/Header.tsx`
  - top bar with credits and account menu

### API client
- `apps/web/src/lib/api.ts`
  - centralized browser-side fetch wrapper
  - auto includes cookies (`credentials: 'include'`)
  - redirects to `/login` on `401`

---

## 7) Container lifecycle internals

Main file: `apps/api/src/services/container.js`

Responsibilities:
- ensure Docker network exists,
- create/start/restart containers,
- write OpenClaw config (`/home/node/.openclaw/openclaw.json`),
- readiness probing,
- proxy chat calls.

Key functions:
- `ensureContainer(userId)`
- `createContainer(userId)`
- `waitForReady(instance, maxWaitMs)`
- `checkContainerReady(instance, timeoutMs)`
- `proxyChat(instance, messages)`

Debug logging now includes:
- stage timing logs: `[container][timing] ... elapsedMs=...`
- readiness logs: `[container][ready] ... attempt=... reason=...`

These are your first stop for startup/performance debugging.

---

## 8) Local development setup

## 8.1 Prerequisites
- Node.js 22+
- Docker + Docker Compose

## 8.2 Install dependencies

```bash
cd apps/api && npm install
cd ../web && npm install
```

## 8.3 Configure environment

```bash
cp .env.example .env
```

Then fill real values for Google OAuth and Gemini key.

## 8.4 Start full stack

```bash
docker compose up --build
```

Default URLs:
- Web: `http://localhost:3001`
- API: `http://localhost:3000`

---

## 9) Useful developer commands

### API

```bash
cd apps/api
npm run dev
npm start
npm run reset:user -- user@example.com
npm run reset:instance -- user@example.com
```

### Web

```bash
cd apps/web
npm run dev
npm run build
npm run start
```

Note: `npm run lint` currently triggers interactive ESLint setup if config is not initialized in this repo.

---

## 10) Deployment modes

## 10.1 Docker Compose (local/dev)
- Uses `docker-compose.yml`.
- Includes `postgres`, `api`, `web` services.

## 10.2 Docker Swarm (production-style)
- Uses `luma-stack.yml` and `deploy-luma.sh`.
- Typical flow:
  1. build `luma-api:latest` and `luma-web:latest`,
  2. export `.env`,
  3. `docker stack deploy -c luma-stack.yml luma`,
  4. force update API/Web services.

---

## 11) End-to-end request workflows

### A) New user first login

1. `/login` -> click Google button.
2. OAuth callback creates user + session.
3. Redirect `/chat`.
4. Frontend checks `chat.status` then polls `chat.provision`.
5. API creates container and waits for readiness in short cycles.
6. Once ready, user sees chat.

### B) Existing user returning

1. `/` quickly redirects to `/chat`.
2. Auth cookie still valid.
3. Existing container usually already running.
4. Chat opens quickly.

### C) User sends message

1. Frontend posts message array.
2. API validates + checks credits.
3. API forwards to user OpenClaw gateway.
4. API deducts credits + records transaction.
5. Frontend appends assistant response.

---

## 12) Troubleshooting guide

### Problem: user stuck on "creating instance"

Check:
- API logs for `[container][timing]` and `[container][ready]`.
- Docker logs for the specific user container (`docker logs <container-name>`).
- whether container network (`luma_containers`) exists and is reachable.
- whether Gemini key is valid.

### Problem: `401 Not authenticated`

Check:
- `session` cookie exists.
- `FRONTEND_URL`, `API_URL`, `COOKIE_DOMAIN` are correct for your domain setup.
- browser sending credentials/cookies cross-origin.

### Problem: chat returns `402 Insufficient credits`

User credits are 0 or below. Use admin endpoint or DB update to add balance.

### Problem: chat returns `503 still starting`

Container exists but is not ready. Let provisioning continue and inspect readiness reason logs.

---

## 13) Security and ops notes

- Never commit real `.env` secrets.
- Rotate leaked OAuth/API keys immediately.
- Do not log sensitive tokens/cookies.
- In production, use HTTPS and secure cookie settings.

---

## 14) How to safely extend features (beginner checklist)

When adding features, follow this flow:

1. **Find owner files first**
   - UI changes -> page/component files in `apps/web/src`.
   - API changes -> route file in `apps/api/src/routes`.
   - Infra/container behavior -> `apps/api/src/services/container.js`.

2. **Update API and types together**
   - If API response changes, update `apps/web/src/lib/api.ts` types.

3. **Handle loading/error states in UI**
   - Never assume API is instant or always successful.

4. **Keep auth checks consistent**
   - `401` if unauthenticated, `403` for unauthorized admin actions.

5. **Verify manually**
   - login,
   - open chat,
   - send message,
   - confirm credit deducted,
   - logout/login again.

---

## 15) Quick learning map (where to read in order)

If you are new, read in this exact sequence:

1. `apps/web/src/lib/api.ts`
2. `apps/web/src/app/login/page.tsx`
3. `apps/web/src/app/chat/page.tsx`
4. `apps/web/src/components/ChatWindow.tsx`
5. `apps/api/src/index.js`
6. `apps/api/src/routes/auth.js`
7. `apps/api/src/routes/chat.js`
8. `apps/api/src/services/container.js`
9. `apps/api/src/db/index.js`

This order helps you understand user flow first, then backend internals.

---

If you want, the next step can be a second document focused only on **"how to add a new feature end-to-end"** with a worked example (new endpoint + UI button + DB update).
