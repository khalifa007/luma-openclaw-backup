# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Luma Cloud** (formerly OpenClaw SaaS) is a **Telegram-only** multi-tenant platform that provisions AI bot instances using Docker Swarm. Users sign in with Google OAuth, purchase credits, and create instances running their chosen image type (OpenClaw or PicoClaw). All instances are accessed exclusively via Telegram.

Internal DB tables and Docker image names still reference `openclaw` for legacy compatibility. All public-facing text uses "Luma Cloud".

## Architecture

Monorepo with independent apps (no workspace manager — each app has its own `node_modules`):

| App | Stack | Port | Purpose |
|-----|-------|------|---------|
| `apps/api` | Fastify 5, ES modules | 3000 | REST API + provisioning worker (same Docker image, different entrypoints) |
| `apps/web-next` | Next.js 15 (App Router), Tailwind CSS 4 | 3001 | Production dashboard with "Luma Sketch" design system |
| `apps/web` | Static HTML | — | *Deprecated*, do not modify |
| `apps/openclaw-stub` | Plain Node.js HTTP | — | Demo bot for testing |

**Infrastructure:** Docker Swarm (2-node cluster), PostgreSQL 16, Redis 7 (BullMQ)
- **Node 1 (manager):** runs platform services (API, Worker, Postgres, Redis, Web)
- **Node 2 (worker):** runs tenant instances only (auto-scheduled by Swarm)

**Domains:** `your-domain.com` (dashboard), `api.your-domain.com` (API)

## Build & Run Commands

### Local Development
```bash
docker-compose up                    # Start everything (DB, Redis, API, Worker, Web)
cd apps/web-next && npm run dev      # Next.js dashboard on port 3001
cd apps/api && npm run dev           # API with --watch on port 3000
cd apps/api && npm run worker        # Background job processor
```

### Production Deploy (Docker Swarm)
```bash
# API & Worker (same image)
docker build -t ghcr.io/your-username/openclaw-api:latest ./apps/api
docker push ghcr.io/your-username/openclaw-api:latest
docker service update --image ghcr.io/your-username/openclaw-api:latest openclaw_api
docker service update --image ghcr.io/your-username/openclaw-api:latest openclaw_worker

# Web Dashboard — use --no-cache to pick up new files
docker build --no-cache -t ghcr.io/your-username/openclaw-web:latest ./apps/web-next
docker push ghcr.io/your-username/openclaw-web:latest
docker service update --image ghcr.io/your-username/openclaw-web:latest openclaw_web

# Infrastructure (Traefik/DB/Redis)
# IMPORTANT: always source the .env file first — docker stack deploy doesn't support --env-file
set -a && source infra/swarm/.env && set +a && docker stack deploy -c infra/swarm/docker-compose.yml openclaw
```

### Linting
```bash
cd apps/web-next && npm run lint     # ESLint for frontend
```

No test suites exist yet (`npm test` in api returns an error).

## Key Architecture Details

### Database (Raw SQL, No ORM)
- `apps/api/src/db/index.js` — Uses `postgres` library with tagged template literals (`sql\`SELECT ...\``).
- Schema auto-initializes on API startup via `initDB()` with idempotent `DO` blocks (safe to re-run).
- Tables: `users`, `instances`, `credit_transactions`, `provisioning_jobs`, `sessions`.
- Credit operations use `sql.begin()` with `FOR UPDATE` for atomic balance checks.

### Job Queue (BullMQ)
- `apps/api/src/queue/index.js` — Defines job types and queue config.
- `apps/api/src/workers/provisioning.worker.js` — Separate process (`node src/workers/provisioning.worker.js`).
- Job types: `create-instance`, `delete-instance`, `freeze-instance`, `unfreeze-instance`, `suspend-instance`.
- Concurrency: 2 jobs max, rate limit 5/min, 3 retries with exponential backoff (5s base).
- Worker also starts the billing worker alongside provisioning.

### Docker Swarm Service (`apps/api/src/services/docker-swarm.js`)
- **Singleton** export: `import dockerSwarm from '../services/docker-swarm.js'`
- Uses `dockerode` to interact with Docker socket directly.
- Naming: service=`tenant-{instanceId first 8 chars}`
- All tenant services connect to the shared `openclaw_public` network (simplified, no private networks).
- **Multi-node:** API & Worker are pinned to the manager node (`node.role == manager`). Tenant services have no placement constraint — Swarm auto-schedules them across both nodes. Config hot-reload (`updateConfigViaExec`) falls back gracefully to slow path for containers on node 2.

### Instance Config Hot-Reload
Config changes (model, system prompt, etc.) use a two-tier approach:
1. **Fast path**: `updateConfigViaExec()` writes new config JSON into the running container via `docker exec`, then sends `SIGUSR1` to PID 1 (wrapper script restarts the node child process). ~2-5 seconds.
2. **Slow fallback**: `updateInstanceConfig()` creates a new immutable Swarm config and triggers a full service update (container recreation). ~60 seconds.

The wrapper startup script in `createService()` runs as PID 1, manages the node process as a child, and handles `SIGUSR1` for reload and `SIGTERM` for graceful shutdown. On container startup, it fetches the latest config from `GET /api/internal/instance-config/:namespace` to handle stale Swarm config mounts.

> **Deployment order warning:** If a change to `buildOpenclawConfig()` (in `docker-swarm.js`) or `buildConfigMap()` (in `image-registry.js`) alters the config JSON that tenants receive, you must force-restart all tenant services *after* the new API image is live. Otherwise containers start up, fetch config from the still-running old API, and cache the stale values. Force-restart command:
> ```bash
> for svc in $(docker service ls --filter "label=openclaw.ai/type=tenant" --format "{{.Name}}"); do
>   docker service update --force "$svc" && echo "Restarted $svc"
> done
> ```
> Note: The immutable Swarm config objects (`docker config ls`) will still show old values — this is normal. The live config is what the container fetched from the API on startup.

### Image Registry (`apps/api/src/config/image-registry.js`)
Defines container specs for each image type. Key fields per image: `image`, `command`, `args`, `resources`, `configStagingPath`/`configTargetPath`, `buildConfigMap()`, `startupDelayMs`.

Two image types:
- **openclaw** — Full AI assistant (Telegram-only). 384Mi-1.5Gi RAM, 0s startup delay.
- **picoclaw** — Lightweight Telegram-only agent. 64Mi-128Mi RAM, 2s startup delay.

### Instance Provisioning Flow
1. `POST /api/instances` — Credit check + DB insert (`pending`), queue BullMQ job.
2. Worker picks up job → `dockerSwarm.createUserEnvironment()`.
3. Creates Docker service on shared network with Swarm config mount.
4. `waitForServiceHealthy()` polls tasks with stabilization checks and crash-loop detection.
5. Instance status: `pending → provisioning → running`.
6. **Fast provisioning:** ~10-15 seconds total (no network creation, no DNS wait).

### Traefik WebUI Lock
- **Unlocked**: Service has Traefik labels → routes to `user-{hash}.your-domain.com`.
- **Locked**: Traefik labels removed → web UI inaccessible, container keeps running (Telegram bot stays active).
- Toggle via `PATCH /api/instances/:id/basic-auth`, calls `addGatePage()`/`removeGatePage()`.

### Credits & Billing
- $0.50 on signup, $0.02/hour per running instance.
- Billing worker charges periodically; freeze/suspend triggers final charge.
- Insufficient credits → instance suspended (scaled to 0).

### Per-Instance VPN (Mullvad)
Outbound traffic from individual instances can be routed through a shared Mullvad WireGuard tunnel.

**How it works:**
1. A `vpn-gateway` container runs outside Swarm with `--privileged --network host` (Alpine + iptables).
2. WireGuard tunnel (`wg0`) runs on the host with `Table = off` — NOT the default route.
3. Policy routing: `ip rule fwmark 51820 → table 100 → default dev wg0`.
4. Per-instance toggle: API runs `iptables -t mangle` via `docker exec vpn-gateway` to mark a container's traffic (by its `docker_gwbridge` IP) with fwmark 51820.
5. Marked packets route through WireGuard; unmarked traffic uses the normal default route.

**Key details:**
- Swarm overlay containers don't expose `docker_gwbridge` in `NetworkSettings.Networks`. The bridge IP is obtained via `ip route get 8.8.8.8` exec'd inside the container (returns the `172.18.x.x` IP).
- `enableVpn()` is idempotent — deletes stale rule before adding.
- On freeze/suspend/delete: iptables rule cleaned up, `vpn_enabled` stays `true` in DB.
- On unfreeze/restart: rule re-applied after container starts (IP changes on restart).
- Billing worker runs `reconcileVpnRules()` on startup to handle host reboots (iptables rules are volatile).
- Toggle via `PATCH /api/instances/:id/vpn`, calls `enableVpn()`/`disableVpn()`.

**Setup:** `sudo bash infra/vpn/setup.sh` on the host (installs WireGuard, registers with Mullvad, starts vpn-gateway container).

## Design System: "Luma Sketch"

Defined in `apps/web-next/src/app/globals.css`. All UI components must follow this aesthetic.

- **Borders:** `2px solid var(--border-sketch)`
- **Shadows:** Hard, no blur: `box-shadow: 4px 4px 0px 0px var(--border-sketch)`
- **Typography:** Headings=`Calistoga`, Body=`Inter`
- **Colors:** Pastel/vibrant accents (Blue, Green, Pink, Purple) in "sketch-card" variants
- **Reusable components** in `apps/web-next/src/components/ui/`: Button, Card, Input, Select, Modal, StatusBadge, Toast

## Important Patterns

- **API Client:** `apps/web-next/src/lib/api.ts` — All backend communication. Uses `credentials: 'include'` for cookie auth.
- **Auth Middleware:** Sets `request.userId` from session cookie. Individual routes check it — middleware doesn't block. Internal endpoints (`/api/internal/*`) skip the check.
- **Next.js Standalone Build:** 3-stage Dockerfile, output mode `standalone`, runs as `node server.js` in production.
- **Config builders:** `buildOpenclawConfig()` in docker-swarm.js (used by routes) and `buildConfigMap()` in image-registry.js (used during initial provisioning) both generate config JSON. They must stay in sync.
- **VPN infra:** `infra/vpn/setup.sh` — Host setup script for WireGuard + Mullvad + vpn-gateway container. Run once on the VPS.

## Environment Variables

**API:** `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`, `REDIS_HOST`, `REDIS_PORT`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `COOKIE_SECRET`, `FRONTEND_URL`, `CORS_ORIGIN`

**Web:** `NEXT_PUBLIC_API_URL` (defaults to `https://api.your-domain.com`)

## Per-Instance Resource Limits
| Image | CPU (req/limit) | RAM (req/limit) | Startup Delay |
|-------|-----------------|------------------|---------------|
| openclaw | 50m / 500m | 384Mi / 1536Mi | 60s |
| picoclaw | 25m / 100m | 64Mi / 128Mi | 5s |

Config location: `apps/api/src/config/image-registry.js`
