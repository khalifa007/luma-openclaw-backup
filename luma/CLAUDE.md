# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is Luma

Luma is a chat SaaS where users sign in with Google, each get their own Dockerized OpenClaw AI container, and chat messages are proxied through the API to that container. Credits are deducted per message. Users can install "skills" (markdown instruction files) into their containers and publish community skills for others.

## Tech Stack

- **API**: Fastify 5, plain JavaScript ESM (Node 22), 4-space indent
- **Web**: Next.js 15 App Router, React 19, TypeScript (`strict`), Tailwind CSS 4, 2-space indent
- **Database**: PostgreSQL 16 (via `postgres` tagged template library — never string-concatenate SQL)
- **Queue**: BullMQ + Redis (ioredis) for async provisioning and pool management
- **Containers**: Dockerode manages per-user OpenClaw containers across multiple Docker hosts on the `luma_containers` overlay network
- **i18n**: Cookie-based locale system (`luma-locale`), English + Arabic, RTL support

## Commands

### API (`apps/api`)
```bash
npm run dev          # node --watch src/index.js
npm start            # node src/index.js
npm run reset:user -- user@example.com       # requires DATABASE_URL
npm run reset:instance -- user@example.com   # requires DATABASE_URL
```

> **Note:** Reset scripts need DB access. In production, Postgres runs inside Swarm (not on localhost). Use `docker exec` into psql instead — see `docs/ops-guide.md` for examples.

### Web (`apps/web`)
```bash
npm run dev          # next dev --port 3001
npm run build        # next build
npm run lint         # next lint (may trigger ESLint init if unconfigured)
```

### Full stack (local)
```bash
docker compose up --build          # postgres + redis + api + web
```

### Production (Docker Swarm)
```bash
./deploy-luma.sh                   # builds images, deploys stack, forces service update
```

**No test runner is configured.** Validate changes by building the web app and manually testing the auth → provision → chat flow.

## Architecture

### Infrastructure
Two Docker Swarm nodes, both on the `luma_containers` overlay network:
- **Node 1 (manager)**: runs API, web, postgres, redis, and user containers
- **Node 2 (worker)**: runs user containers only, Docker TCP exposed on port 2375 (firewalled to node 1)

### Request flow
```
Browser → Traefik (Swarm) → Fastify API (node 1) → per-user OpenClaw container (node 1 or 2)
                                                  ↘ AI proxy → Gemini/upstream LLM
```

### Multi-node container distribution
Containers are distributed across Docker hosts via round-robin (`services/nodes.js`):
- `DOCKER_WORKER_HOSTS` env var lists remote Docker TCP endpoints (comma-separated)
- Local node always available via Unix socket (hostId `"local"`)
- `selectNode()` round-robins across healthy nodes; `checkNodeHealth()` pings each node periodically
- Each instance row stores `docker_host` (e.g. `"local"` or `"YOUR_WORKER_IP:2375"`) so operations (stop, remove, inspect) target the correct Docker daemon
- All callers of `removeContainerById()` pass the `docker_host` from the DB row

### Warm pool + async provisioning
Containers are pre-created in a "warm pool" managed by BullMQ jobs:
- `refill-pool` (every 10s): runs node health check, then maintains `POOL_SIZE` warm containers distributed across healthy nodes
- `health-check` (every 60s): probes warm containers, removes unhealthy ones (5-min grace for boot)
- `reap-idle` (every 5min): stops idle containers (see Container Persistence below)

On `POST /api/chat/provision`:
1. Check if user already has a running instance → return ready
2. Atomically claim a warm container (`SELECT FOR UPDATE SKIP LOCKED`)
3. If pool empty → enqueue `provision-user` BullMQ job (falls back to inline `createContainer`)

### Container persistence (subscription-based)
Containers are ephemeral by default — data lives only in the running container (no Docker volumes):
- **Subscribed users** (`is_subscribed = TRUE`): containers are **never** idle-reaped, so data persists as long as the container runs
- **Free users**: containers are reaped after **24 hours** idle (`IDLE_TIMEOUT_MS`, default `86400000`ms)

The `reapIdleContainers()` function in `services/pool.js` JOINs users to skip subscribed users entirely.

### Chat streaming (SSE) + disconnect recovery
`POST /api/chat/stream` uses hardened SSE headers (`X-Accel-Buffering: no`, `Content-Encoding: identity`, `flushHeaders()`). The AI proxy at `/api/ai-proxy/v1/chat/completions` validates requests via the container's gateway token and forwards to the upstream LLM.

If the client disconnects mid-stream, the server continues the upstream fetch (5-min timeout), deducts credits, and saves the completed response to `pending_responses`. The client recovers via `GET /api/chat/pending` on reconnect and acknowledges with `POST /api/chat/pending/ack`. Stale pending rows are cleaned up hourly by the `reap-idle` worker job.

Chat messages are persisted client-side in `localStorage` (`luma-chat-messages` key). The "New Chat" button in the header clears localStorage and remounts `ChatWindow` via React key.

### Chat slash commands
Users can type `/command` in the chat input to execute slash commands. The frontend intercepts messages starting with `/`, shows an autocomplete popup, and routes them accordingly:
- **Client-only**: `/new`, `/reset` — clear localStorage and reset chat (no API call)
- **API-dispatched** (`POST /api/chat/command`): `/status`, `/compact`, `/think <level>`, `/verbose <on|off>`, `/usage <off|tokens|full>`, `/restart`

API commands call OpenClaw's `POST /tools/invoke` endpoint (port 18789) on the user's container via `invokeGatewayTool()`, except `/restart` which uses Dockerode directly. Command output is rendered as `role: 'system'` messages (amber-tinted bubbles) and filtered out before sending conversation history to the AI.

### Skills system
Skills are markdown instruction files (`SKILL.md`) installed into `/app/skills/<skillId>/` inside user containers. Three sources:

1. **Catalog skills** — defined in the `CATALOG` array in `routes/skills.js`. Built-in skills (marked `builtIn: true`) are injected via `injectBuiltinSkill()` (tar archive). Others are installed via `npx clawhub@latest install`.
2. **Community skills** — user-created, stored in the `community_skills` DB table. Installed via `injectBuiltinSkill()` with a namespaced ID: `cs-<first8UUIDchars>-<skillId>` (max 64 chars total, so `skillId` capped at 52). Users can create, edit, publish/unpublish, and delete their own skills.
3. **Custom install** — users enter any skill ID directly, installed via clawhub.

**AI-assisted skill creation**: The AI container can call `POST /api/ai-proxy/v1/skills/create` using `$OPENCLAW_GATEWAY_TOKEN` to create skills on behalf of users. Instructions are in the AGENTS.md injected into each container.

**Installed detection**: `getInstalledSkills()` lists `/app/skills/` directory contents, cached per-user for 30s. Community and catalog skill cards check `installedSet.has(id)`.

### Subdomain website hosting
Subscribed users can claim a subdomain (`<name>.luma.om`) via `routes/sites.js`. Files written to `~/site/` in the container are served by Traefik. The `routes/ai-proxy.js` exposes `GET /api/ai-proxy/v1/site/info` so the AI container can discover the user's subdomain.

### AI proxy and gateway tokens
`routes/ai-proxy.js` serves two roles:
1. **LLM proxy** (`POST /api/ai-proxy/v1/chat/completions`): validates the container's gateway token, then forwards to the configured upstream LLM provider (Gemini, Z.AI) with automatic retry and provider cascade.
2. **Gateway endpoints** for container-initiated actions: site info, skill creation, skill listing. All authenticated via `validateGatewayToken()` which looks up the instance by `gateway_token` and extracts the `user_id`.

### Database tables
Defined in `apps/api/src/db/index.js` (schema created at startup via `initDB()`):
- `users` — identity, credits, admin flag, subscription status (`is_subscribed`), subdomain
- `sessions` — cookie token → user mapping
- `instances` — one per user (partial unique index on `user_id WHERE NOT NULL`), pool containers have `user_id = NULL` and `pool_status = 'warm'`, `docker_host` tracks which Docker daemon manages the container
- `credit_transactions` — ledger of credit changes
- `settings` — key-value store (JSONB) for app configuration (e.g. AI provider order)
- `pending_responses` — stream recovery: saves AI responses when client disconnects mid-stream
- `community_skills` — user-created skills with content, publish status, install counts. Unique constraint on `(creator_id, skill_id)`

### Key module responsibilities
| Module | Role |
|--------|------|
| `services/nodes.js` | Multi-node Docker host registry: round-robin selection, health checks, Dockerode client management |
| `services/container.js` | Docker lifecycle: create/start/stop containers, write OpenClaw config, proxy chat, readiness probing, skill injection via tar archive |
| `services/pool.js` | Warm pool: atomic claim, deficit calculation, health checks, idle reaping |
| `services/queue.js` | BullMQ Queue + Redis connection factory |
| `services/worker.js` | BullMQ Worker: job handlers + repeatable job scheduling |
| `routes/chat.js` | Provision, status, chat, stream, and pending-response recovery endpoints |
| `routes/commands.js` | Slash command dispatch via OpenClaw `/tools/invoke` or Docker |
| `routes/skills.js` | Skill catalog, install/uninstall, community skill CRUD, community skill installation |
| `routes/ai-proxy.js` | Gateway-token-validated LLM proxy + container gateway endpoints (site info, skill creation) |
| `routes/auth.js` | Google OAuth, session management, account deletion |
| `routes/credits.js` | Credit balance, transaction history, admin credit adjustments |
| `routes/settings.js` | Admin AI provider configuration |
| `routes/sites.js` | Subdomain claiming/releasing for subscriber website hosting |
| `web/src/lib/api.ts` | Centralized frontend fetch wrapper (auto-credentials, 401 redirect, SSE parsing) |
| `web/src/lib/i18n.ts` | Translation dictionaries (en/ar), `getT()` for server components, `useT()` hook for client |

## Code Conventions

- **API**: JavaScript ESM, 4-space indent, `.js` extension in imports, `postgres` tagged templates for SQL
- **Web**: TypeScript strict, 2-space indent, `@/` path aliases, `'use client'` for client components
- **Naming**: PascalCase for components/types, camelCase for functions/vars, UPPER_SNAKE_CASE for constants/env
- **Error handling**: Return early on validation/auth failures; map internal errors to safe HTTP codes (`401`/`402`/`403`/`503`); use `503` with `retryAfter` for transient container issues
- **API responses**: Always update `apps/web/src/lib/api.ts` types when changing API response shapes
- **i18n**: When adding UI text, add keys to both `en` and `ar` dictionaries in `apps/web/src/lib/i18n.ts`. Use `{{var}}` for interpolation. Access via `useT()` hook in client components.
- **UI style**: Follow `ui_reference_style_guide.md` for colors, spacing, and component patterns. Dark theme uses `#0a0a0a` background, `#6c5ce7` accent.

## Dual Deployment Awareness

Both Docker Compose (local) and Docker Swarm (production) are active. DNS resolution differs:
- **Compose**: `postgres` resolves to compose container, `AI_PROXY_HOST=api`
- **Swarm**: `postgres` resolves to swarm VIP on overlay network, `AI_PROXY_HOST=luma_api`

The compose API container connects to whichever postgres DNS resolves to on the `luma_containers` overlay network (swarm takes precedence). When both are running, the compose API talks to the **swarm** database.

## Environment Variables

See `.env.example` for the full list. Key additions for the pool/queue system:
- `REDIS_URL` (default `redis://localhost:6379`)
- `POOL_SIZE` (default `3`) — warm containers to maintain
- `IDLE_TIMEOUT_MS` (default `86400000` / 24h) — idle reap threshold for free users; subscribed users are never reaped
- `POOL_REFILL_INTERVAL_MS`, `POOL_HEALTH_INTERVAL_MS`, `POOL_REAP_INTERVAL_MS`
- `WORKER_CONCURRENCY` (default `3`)
- `DOCKER_WORKER_HOSTS` — comma-separated remote Docker TCP endpoints (e.g. `tcp://192.168.1.100:2375`). Leave empty for single-node operation.

## Useful DB Queries

```sql
-- Container distribution across nodes
SELECT docker_host, count(*) FROM instances GROUP BY docker_host;

-- All instances with details
SELECT container_name, docker_host, pool_status, status, container_ip FROM instances ORDER BY created_at;

-- Community skills overview
SELECT cs.skill_id, cs.name, cs.is_published, cs.install_count, u.name AS creator
FROM community_skills cs JOIN users u ON u.id = cs.creator_id ORDER BY cs.install_count DESC;
```

## Supplementary Docs

- `docs/ops-guide.md` — Production operations: monitoring, DB access, log inspection, container management
- `ui_reference_style_guide.md` — Design tokens, color palette, component patterns
- `AGENTS.md` — Coding agent handbook (patterns for this codebase)

## Git

The `.gitignore` excludes `.env`, `node_modules/`, `.next/`, and IDE files.
