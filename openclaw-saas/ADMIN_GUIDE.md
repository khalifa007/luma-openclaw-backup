# Luma Cloud - Developer & Admin Guide

> Everything you need to operate, debug, and understand the Luma Cloud SaaS platform.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [How the App Works (End to End)](#2-how-the-app-works-end-to-end)
3. [Connecting to the Database](#3-connecting-to-the-database)
4. [PostgreSQL Queries Cookbook](#4-postgresql-queries-cookbook)
5. [Docker Swarm Operations](#5-docker-swarm-operations)
6. [Logs & Debugging](#6-logs--debugging)
7. [API Reference (curl examples)](#7-api-reference-curl-examples)
8. [The Billing System](#8-the-billing-system)
9. [Deployment & Updates](#9-deployment--updates)
10. [Environment Variables](#10-environment-variables)
11. [Troubleshooting Playbook](#11-troubleshooting-playbook)

---

## 1. Architecture Overview

```
                          Internet
                             |
                        [ Cloudflare ]
                             |
                    +-----------------+
                    |    Traefik      |   (Reverse Proxy - port 80/443)
                    +-----------------+
                     /       |       \
            luma.om    api.luma.om    user-{hash}.luma.om
               |           |                |
          +--------+  +--------+     +-----------+
          |  Web   |  |  API   |     | Tenant    |
          | Next.js|  | Fastify|     | Container |
          | :3001  |  | :3000  |     | :18789    |
          +--------+  +--------+     +-----------+
                        |    |
                    +----+  +-----+
                    |             |
               +--------+   +--------+
               | Postgres|   |  Redis |
               |  :5432  |   |  :6379 |
               +--------+   +--------+
                                 |
                            +--------+
                            | Worker |  (BullMQ job processor)
                            +--------+
```

### Cluster Nodes

| Node | IP | Role | Runs |
|------|----|------|------|
| `your-manager-hostname` | `YOUR_MANAGER_IP` | Swarm Manager | Platform services (API, Worker, Postgres, Redis, Traefik, Web) |
| `your-worker-hostname` | `YOUR_WORKER_IP` | Swarm Worker | Tenant instances (auto-scheduled) |

**Services:**

| Service | Image | Replicas | Pinned To | Purpose |
|---------|-------|----------|-----------|---------|
| `openclaw_traefik` | traefik:v2.11 | global | managers | Reverse proxy, SSL, routing |
| `openclaw_postgres` | postgres:16-alpine | 1 | manager | Database |
| `openclaw_redis` | redis:7-alpine | 1 | — | Job queues (BullMQ) |
| `openclaw_api` | openclaw-api:latest | 1 | manager | REST API |
| `openclaw_worker` | openclaw-api:latest | 1 | manager | Provisioning & billing jobs |
| `openclaw_web` | openclaw-web:latest | 1 | — | Next.js dashboard |
| `tenant-{hash}` | alpine/openclaw:latest | 0 or 1 | auto | User instances |

**Networks:**
- `openclaw_public` - overlay, attachable. Traefik, API, Web, and all tenant services.
- `openclaw_internal` - overlay, internal. Postgres & Redis only (no external access).

> **Multi-node behavior:** Tenant services have no placement constraint — Swarm schedules them on whichever node has free resources. When node 1 fills up, new instances land on node 2 automatically.

---

## 2. How the App Works (End to End)

### User Signup Flow
1. User visits `https://luma.om` and clicks "Sign in with Google"
2. Frontend redirects to `GET /api/auth/google` which returns a Google OAuth URL
3. Google authenticates, redirects to `GET /api/auth/google/callback`
4. API creates/finds user in DB, generates session token (32 bytes hex, 7-day expiry)
5. Session cookie set, user redirected to `/dashboard`
6. New users get **$0.50** signup credit

### Instance Creation Flow
1. User clicks "+ New Instance" in dashboard
2. Frontend sends `POST /api/instances` with name, image type, telegram token, etc.
3. API validates input + checks credits >= $0.02
4. Creates DB record (status: `pending`) and queues a BullMQ job
5. Worker picks up `create-instance` job:
   - Creates overlay network: `tenant-{userId_first_8}-net`
   - Creates Docker Swarm service: `tenant-{userId_first_8}`
   - Sets Traefik labels for routing: `user-{userId_first_8}.luma.om`
   - Generates gateway token (32 bytes hex)
   - Waits up to 2 min for container healthy + 60s app startup
6. Updates DB: status `running`, saves namespace, public_url, gateway_token
7. Sets `last_billed_at = NOW()` (billing starts)
8. Instance accessible at `https://user-{hash}.luma.om/?token={gatewayToken}`

### Instance Lifecycle (Status Machine)
```
pending --> provisioning --> running <--> frozen (user stopped)
              |                |
              v                v
            error          suspended (no credits, auto-delete in 24h)
                               |
                               v
                           deleting --> deleted
```

### Billing Flow (every 5 minutes)
1. Billing worker runs on a 5-minute cron
2. For each `running` instance with `last_billed_at` set:
   - Calculate hours since last bill
   - Charge: `hours * $0.02`
   - Deduct from user credits
   - Record transaction
3. If user credits <= 0: suspend all their running instances
4. Suspended instances auto-delete after 24 hours

---

## 3. Connecting to the Database

### From the Server (Docker exec)

```bash
# Find the postgres container
docker ps --filter name=openclaw_postgres --format '{{.ID}}'

# Open psql shell
docker exec -it $(docker ps -q --filter name=openclaw_postgres) \
  psql -U openclaw -d openclaw_saas

# One-liner query (no interactive shell)
docker exec $(docker ps -q --filter name=openclaw_postgres) \
  psql -U openclaw -d openclaw_saas -c "SELECT count(*) FROM users;"
```

### Quick Alias (add to ~/.bashrc)

```bash
alias db='docker exec -it $(docker ps -q --filter name=openclaw_postgres) psql -U openclaw -d openclaw_saas'
alias dbq='docker exec $(docker ps -q --filter name=openclaw_postgres) psql -U openclaw -d openclaw_saas -c'
```

Then use:
```bash
db                                    # Opens psql shell
dbq "SELECT * FROM users LIMIT 5;"   # Run single query
```

---

## 4. PostgreSQL Queries Cookbook

### Database Schema (5 tables)

```
users                    instances                 credit_transactions
-----------              -----------               -------------------
id (uuid PK)            id (uuid PK)              id (uuid PK)
email (unique)          user_id (FK->users)       user_id (FK->users)
name                    name                      instance_id (FK->instances)
google_id (unique)      status                    type (charge/topup/refund)
avatar_url              telegram_bot_token        amount
credits (decimal)       telegram_bot_username     balance_after
is_admin (bool)         telegram_user_id          description
created_at              namespace                 created_at
                        public_url
sessions                gateway_token
-----------             basic_auth_enabled
id (uuid PK)           webui_locked
token (unique)         image_type
user_id (FK)           api_credentials
expires_at             config_overrides (jsonb)
created_at             frozen_at
                        vpn_enabled
                        last_billed_at
provisioning_jobs       created_at
-------------------     provisioned_at
id (uuid PK)
instance_id (FK)
type
status
error_message
created_at
```

### Users

```sql
-- List all users
SELECT id, email, name, credits, is_admin, created_at
FROM users ORDER BY created_at DESC;

-- Find a user by email
SELECT * FROM users WHERE email = 'someone@gmail.com';

-- Find a user by ID
SELECT * FROM users WHERE id = 'paste-uuid-here';

-- See who has the most credits
SELECT email, name, credits FROM users ORDER BY credits DESC LIMIT 10;

-- Users with zero or negative credits
SELECT id, email, credits FROM users WHERE credits <= 0;

-- Make a user admin
UPDATE users SET is_admin = TRUE WHERE email = 'your-email@gmail.com';

-- Manually add credits to a user ($5.00)
UPDATE users SET credits = credits + 5.00 WHERE email = 'someone@gmail.com'
RETURNING email, credits;

-- Count total users
SELECT count(*) as total_users FROM users;

-- Users who signed up today
SELECT * FROM users WHERE created_at::date = CURRENT_DATE;
```

### Instances

```sql
-- All active (non-deleted) instances
SELECT i.id, i.name, i.status, i.namespace, i.image_type,
       i.created_at, u.email as owner
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.status != 'deleted'
ORDER BY i.created_at DESC;

-- Instances for a specific user
SELECT id, name, status, namespace, public_url, created_at
FROM instances
WHERE user_id = 'paste-user-uuid'
  AND status != 'deleted'
ORDER BY created_at DESC;

-- All running instances (these are costing money)
SELECT i.id, i.name, i.namespace, u.email, u.credits,
       i.last_billed_at,
       ROUND(EXTRACT(EPOCH FROM (NOW() - i.last_billed_at)) / 3600, 2) as hours_unbilled,
       ROUND(EXTRACT(EPOCH FROM (NOW() - i.last_billed_at)) / 3600 * 0.02, 4) as pending_charge
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.status = 'running'
ORDER BY hours_unbilled DESC;

-- Frozen instances
SELECT i.id, i.name, i.namespace, u.email, i.frozen_at
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.status = 'frozen';

-- Suspended instances (will auto-delete after 24h)
SELECT i.id, i.name, u.email, i.frozen_at,
       i.frozen_at + INTERVAL '24 hours' as auto_delete_at
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.status = 'suspended';

-- Instances in error state
SELECT i.id, i.name, u.email, pj.error_message, pj.created_at
FROM instances i
JOIN users u ON i.user_id = u.id
LEFT JOIN provisioning_jobs pj ON pj.instance_id = i.id AND pj.status = 'failed'
WHERE i.status = 'error'
ORDER BY i.created_at DESC;

-- Instance count by status
SELECT status, count(*) FROM instances GROUP BY status ORDER BY count DESC;

-- Find instance by namespace (Docker service name)
SELECT * FROM instances WHERE namespace = 'tenant-abcd1234';

-- Check a specific instance's full details
SELECT i.*, u.email, u.credits
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.id = 'paste-instance-uuid';
```

### Credit Transactions

```sql
-- Recent transactions across all users
SELECT ct.created_at, u.email, ct.type, ct.amount, ct.balance_after,
       ct.description
FROM credit_transactions ct
JOIN users u ON ct.user_id = u.id
ORDER BY ct.created_at DESC
LIMIT 20;

-- Transactions for a specific user
SELECT type, amount, balance_after, description, created_at
FROM credit_transactions
WHERE user_id = 'paste-user-uuid'
ORDER BY created_at DESC
LIMIT 20;

-- Total revenue (all charges)
SELECT ROUND(SUM(ABS(amount)), 4) as total_charged
FROM credit_transactions
WHERE type = 'charge';

-- Total topups
SELECT ROUND(SUM(amount), 4) as total_topups
FROM credit_transactions
WHERE type = 'topup';

-- Daily charge breakdown
SELECT created_at::date as day,
       ROUND(SUM(ABS(amount)), 4) as total_charged,
       count(*) as transactions
FROM credit_transactions
WHERE type = 'charge'
GROUP BY day
ORDER BY day DESC
LIMIT 14;
```

### Provisioning Jobs

```sql
-- Recent jobs
SELECT pj.id, pj.type, pj.status, pj.error_message,
       i.name as instance_name, pj.created_at
FROM provisioning_jobs pj
JOIN instances i ON pj.instance_id = i.id
ORDER BY pj.created_at DESC
LIMIT 20;

-- Failed jobs (debugging)
SELECT pj.type, pj.error_message, i.name, u.email, pj.created_at
FROM provisioning_jobs pj
JOIN instances i ON pj.instance_id = i.id
JOIN users u ON i.user_id = u.id
WHERE pj.status = 'failed'
ORDER BY pj.created_at DESC;

-- Job stats
SELECT type, status, count(*) FROM provisioning_jobs
GROUP BY type, status ORDER BY type, status;
```

### Sessions

```sql
-- Active sessions
SELECT s.id, u.email, s.created_at, s.expires_at
FROM sessions s
JOIN users u ON s.user_id = u.id
WHERE s.expires_at > NOW()
ORDER BY s.created_at DESC;

-- Clean up expired sessions
DELETE FROM sessions WHERE expires_at < NOW();

-- Force logout a user (delete all their sessions)
DELETE FROM sessions WHERE user_id = 'paste-user-uuid';
```

### Useful Admin Queries

```sql
-- Platform overview dashboard
SELECT
  (SELECT count(*) FROM users) as total_users,
  (SELECT count(*) FROM instances WHERE status = 'running') as running_instances,
  (SELECT count(*) FROM instances WHERE status = 'frozen') as frozen_instances,
  (SELECT count(*) FROM instances WHERE status = 'suspended') as suspended_instances,
  (SELECT count(*) FROM instances WHERE status = 'error') as error_instances,
  (SELECT ROUND(SUM(credits), 2) FROM users) as total_credits_in_system,
  (SELECT count(*) FROM sessions WHERE expires_at > NOW()) as active_sessions;

-- Users with running instances and their burn rate
SELECT u.email, u.credits,
       count(i.id) as running_count,
       count(i.id) * 0.02 as hourly_cost,
       CASE WHEN count(i.id) > 0
         THEN ROUND(u.credits / (count(i.id) * 0.02), 1)
         ELSE NULL
       END as hours_remaining
FROM users u
LEFT JOIN instances i ON i.user_id = u.id AND i.status = 'running'
GROUP BY u.id, u.email, u.credits
HAVING count(i.id) > 0
ORDER BY hours_remaining ASC;

-- Instances that have been running the longest
SELECT i.name, u.email, i.provisioned_at,
       ROUND(EXTRACT(EPOCH FROM (NOW() - i.provisioned_at)) / 86400, 1) as days_running
FROM instances i
JOIN users u ON i.user_id = u.id
WHERE i.status = 'running'
ORDER BY i.provisioned_at ASC;
```

---

## 5. Docker Swarm Operations

### Viewing Services

```bash
# All platform services
docker service ls

# Only tenant (user) services
docker service ls --filter name=tenant-

# Detailed info about a specific service
docker service inspect tenant-abcd1234 --pretty

# Tasks (containers) for a service
docker service ps tenant-abcd1234

# Tasks including historical (stopped/failed)
docker service ps tenant-abcd1234 --no-trunc
```

### Viewing Containers

```bash
# All running containers
docker ps

# Only tenant containers
docker ps --filter name=tenant-

# Container resource usage (CPU, Memory)
docker stats --no-stream

# Only tenant container stats (one-shot)
docker stats --no-stream $(docker ps -q --filter name=tenant-)

# Live streaming tenant stats (updates every second)
docker stats --format "table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}" \
  $(docker ps --format '{{.Names}}' | grep tenant)

# Live stats on node 2 (worker)
ssh root@YOUR_WORKER_IP "docker stats --format 'table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}' \$(docker ps --format '{{.Names}}' | grep tenant)"

# Memory overview both nodes at once
free -h && echo "--- node2 ---" && ssh root@YOUR_WORKER_IP "free -h"
```

### Service Logs

```bash
# API logs (last 100 lines, follow)
docker service logs openclaw_api --tail 100 -f

# Worker logs (most useful for debugging provisioning)
docker service logs openclaw_worker --tail 200 -f

# Specific tenant service logs
docker service logs tenant-abcd1234 --tail 100 -f

# Traefik logs (routing issues)
docker service logs openclaw_traefik --tail 100 -f

# Logs with timestamps
docker service logs openclaw_worker --tail 50 --timestamps
```

### Manual Service Operations

```bash
# Scale a tenant service down (freeze)
docker service scale tenant-abcd1234=0

# Scale back up (unfreeze)
docker service scale tenant-abcd1234=1

# Force restart a tenant service
docker service update --force tenant-abcd1234

# Check environment variables on a service
docker service inspect tenant-abcd1234 --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}' | python3 -m json.tool

# Check Traefik labels on a service
docker service inspect tenant-abcd1234 --format '{{json .Spec.Labels}}' | python3 -m json.tool

# Manually remove a stuck service + network
docker service rm tenant-abcd1234
sleep 5
docker network rm tenant-abcd1234-net
```

### Multi-Node Operations

```bash
# See all nodes in the cluster
docker node ls

# See which node each tenant is running on
docker service ps $(docker service ls --filter "name=tenant-" -q) \
  --filter "desired-state=running" \
  --format "table {{.Name}}\t{{.Node}}\t{{.CurrentState}}"

# See RAM/CPU available on each node
docker node inspect your-manager-hostname --format '{{.Description.Resources}}'
docker node inspect your-worker-hostname --format '{{.Description.Resources}}'

# Drain a node (move all its workloads to other nodes) — use before maintenance
docker node update --availability drain your-worker-hostname

# Bring a node back online after maintenance
docker node update --availability active your-worker-hostname

# Remove a worker node from the cluster (run on the worker first)
docker swarm leave
# Then on manager:
docker node rm your-worker-hostname

# Add a new worker node (run on manager to get token, then on new server)
docker swarm join-token worker
```

### Network Operations

```bash
# List all overlay networks
docker network ls --filter driver=overlay

# Tenant networks
docker network ls --filter name=tenant-

# Inspect a network
docker network inspect tenant-abcd1234-net
```

### VPN Operations (Per-Instance Mullvad)

```bash
# Check if vpn-gateway container is running
docker ps --filter name=vpn-gateway

# View active iptables rules (fwmark 0xca6c = 51820 in hex)
docker exec vpn-gateway iptables -t mangle -L PREROUTING -n -v

# Check WireGuard tunnel status (run on host, not in container)
wg show

# Check policy routing (fwmark 51820 should route to table 100 -> wg0)
ip rule show

# Enable VPN for an instance (via API)
curl -X PATCH https://api.luma.om/api/instances/{id}/vpn \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"enabled": true}'

# Disable VPN for an instance (via API)
curl -X PATCH https://api.luma.om/api/instances/{id}/vpn \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"enabled": false}'

# After host reboot: VPN iptables rules are volatile.
# The billing worker reconciles on startup, but you can force it:
docker service update --force openclaw_worker

# Check which instances have VPN enabled in DB
dbq "SELECT i.namespace, i.vpn_enabled, i.status FROM instances i WHERE i.vpn_enabled = TRUE AND i.status != 'deleted';"
```

**Note:** VPN routing only works for containers on node 1 (the manager). Containers on node 2 have a different `docker_gwbridge` network that requires VPN infrastructure setup on that node too.

### Docker Configs (OpenClaw config files)

```bash
# List all Docker configs
docker config ls

# Inspect a config (see the content)
docker config inspect openclaw-cfg-abcd1234 --pretty

# If config content is base64, decode it
docker config inspect openclaw-cfg-abcd1234 --format '{{json .Spec.Data}}' | \
  python3 -c "import sys,json,base64; print(base64.b64decode(json.loads(sys.stdin.read())).decode())"
```

---

## 6. Logs & Debugging

### Where to Look for What

| Problem | Check First |
|---------|-------------|
| Instance won't provision | `docker service logs openclaw_worker --tail 200` |
| Instance not accessible (503/404) | `docker service logs openclaw_traefik --tail 100` |
| Login not working | `docker service logs openclaw_api --tail 100` |
| Billing not charging | `docker service logs openclaw_worker --tail 100` |
| Dashboard not loading | `docker service logs openclaw_web --tail 50` |
| Tenant app errors | `docker service logs tenant-{hash} --tail 100` |

### Common Log Patterns

**Successful provisioning (Worker):**
```
[CREATE] Starting: instance abc123 for user xyz...
[CREATE] Network created: tenant-abcd1234-net
[CREATE] Service created: tenant-abcd1234
[CREATE] Waiting for service healthy...
[CREATE] Service is healthy
[CREATE] Complete: tenant-abcd1234 -> https://user-abcd1234.luma.om
```

**Failed provisioning (Worker):**
```
[CREATE] Starting: instance abc123 for user xyz...
[CREATE] Error: network creation failed: network with name tenant-abcd1234-net already exists
```

**Billing cycle (Worker):**
```
[BILLING] Charging instance abc123: 0.83h * $0.02 = $0.0166
[BILLING] User xyz balance: $0.48 -> $0.46
```

**Suspension (Worker):**
```
[BILLING] User xyz credits depleted ($0.00). Suspending instances...
[SUSPEND] Instance abc123 suspended
```

### Redis / Queue Debugging

```bash
# Connect to Redis CLI
docker exec -it $(docker ps -q --filter name=openclaw_redis) redis-cli

# Inside redis-cli:
KEYS *                           # See all keys
KEYS bull:provisioning:*         # See provisioning queue keys
LLEN bull:provisioning:wait      # Jobs waiting
LLEN bull:provisioning:active    # Jobs currently processing
LLEN bull:provisioning:failed    # Failed jobs
LLEN bull:provisioning:completed # Completed jobs

# Get a specific failed job
HGETALL bull:provisioning:{job-id}

# Clear all failed jobs (use with caution)
DEL bull:provisioning:failed
```

### Health Checks

```bash
# API health
curl -s http://localhost:3000/health

# Check if postgres is reachable
docker exec $(docker ps -q --filter name=openclaw_postgres) pg_isready

# Check if redis is reachable
docker exec $(docker ps -q --filter name=openclaw_redis) redis-cli ping

# Check Traefik dashboard
curl -s http://localhost:8080/api/http/routers | python3 -m json.tool | head -50
```

---

## 7. API Reference (curl examples)

All endpoints require the `session` cookie for auth. To get one:

```bash
# If you have a session token from the DB:
SESSION="your-64-char-token"

# Or get it from the browser: DevTools > Application > Cookies > session
```

### Auth

```bash
# Check who you're logged in as
curl -s https://api.luma.om/api/auth/me \
  -H "Cookie: session=$SESSION" | python3 -m json.tool

# Logout
curl -X POST https://api.luma.om/api/auth/logout \
  -H "Cookie: session=$SESSION"
```

### Instances

```bash
# List all instances
curl -s https://api.luma.om/api/instances \
  -H "Cookie: session=$SESSION" | python3 -m json.tool

# Get single instance
curl -s https://api.luma.om/api/instances/{id} \
  -H "Cookie: session=$SESSION" | python3 -m json.tool

# Create instance
curl -X POST https://api.luma.om/api/instances \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{
    "name": "My Bot",
    "imageType": "openclaw",
    "telegramBotToken": "123456:ABC-token-here",
    "telegramUserId": "987654321"
  }'

# Stop (freeze) instance
curl -X POST https://api.luma.om/api/instances/{id}/stop \
  -H "Cookie: session=$SESSION"

# Start (unfreeze) instance
curl -X POST https://api.luma.om/api/instances/{id}/start \
  -H "Cookie: session=$SESSION"

# Restart instance
curl -X POST https://api.luma.om/api/instances/{id}/restart \
  -H "Cookie: session=$SESSION"

# Delete instance
curl -X DELETE https://api.luma.om/api/instances/{id} \
  -H "Cookie: session=$SESSION"

# Retry failed provisioning
curl -X POST https://api.luma.om/api/instances/{id}/retry \
  -H "Cookie: session=$SESSION"

# Lock WebUI (container runs, web inaccessible)
curl -X PATCH https://api.luma.om/api/instances/{id}/basic-auth \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"enabled": true}'

# Unlock WebUI
curl -X PATCH https://api.luma.om/api/instances/{id}/basic-auth \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"enabled": false}'

# Update Telegram token
curl -X PATCH https://api.luma.om/api/instances/{id}/telegram-token \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"telegramBotToken": "123456:NEW-token"}'

# Update API key
curl -X PATCH https://api.luma.om/api/instances/{id}/api-key \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"provider": "anthropic", "apiKey": "sk-ant-..."}'

# Get live container status
curl -s https://api.luma.om/api/instances/{id}/pod-status \
  -H "Cookie: session=$SESSION"

# Get provisioning job history
curl -s https://api.luma.om/api/instances/{id}/jobs \
  -H "Cookie: session=$SESSION" | python3 -m json.tool

# Rename instance
curl -X PATCH https://api.luma.om/api/instances/{id}/name \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"name": "New Name"}'
```

### Credits

```bash
# Get balance
curl -s https://api.luma.om/api/credits \
  -H "Cookie: session=$SESSION" | python3 -m json.tool

# Get transaction history
curl -s "https://api.luma.om/api/credits/transactions?limit=20&offset=0" \
  -H "Cookie: session=$SESSION" | python3 -m json.tool
```

### Admin (requires is_admin=true)

```bash
# Add credits to a user
curl -X POST https://api.luma.om/api/admin/credits \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{
    "userId": "user-uuid-here",
    "amount": 10.00,
    "description": "Promotional credits"
  }'
```

### Images

```bash
# List available image types
curl -s https://api.luma.om/api/images | python3 -m json.tool
```

---

## 8. The Billing System

### How Charging Works

- **Rate:** $0.02 per instance per hour
- **Cycle:** Every 5 minutes, the billing worker checks all running instances
- **Calculation:** `hours_since_last_bill * $0.02`
- **Signup bonus:** $0.50 (gives ~25 hours of runtime)
- **Minimum to create:** $0.02 credits required

### What Happens When Credits Run Out

1. Billing worker detects `credits <= 0`
2. All running instances get `suspend-instance` jobs
3. Instances scale to 0 replicas, status -> `suspended`
4. User sees warning in dashboard
5. After **24 hours** suspended, instances auto-delete

### Manually Adjusting Credits

**Via API (admin):**
```bash
curl -X POST https://api.luma.om/api/admin/credits \
  -H "Content-Type: application/json" \
  -H "Cookie: session=$SESSION" \
  -d '{"userId": "uuid", "amount": 5.00, "description": "Manual topup"}'
```

**Via SQL (direct):**
```sql
-- Add $5 to a user
UPDATE users SET credits = credits + 5.00 WHERE email = 'user@gmail.com' RETURNING email, credits;

-- Don't forget to record the transaction!
INSERT INTO credit_transactions (user_id, type, amount, balance_after, description)
SELECT id, 'topup', 5.00, credits, 'Manual admin topup'
FROM users WHERE email = 'user@gmail.com';
```

### Resource Limits Per Instance

| Image | CPU Request | CPU Limit | RAM Request | RAM Limit | Cluster Weight |
|-------|-------------|-----------|-------------|-----------|---------------|
| openclaw | 50m | 500m | 384Mi | 1536Mi | 1.0 |
| picoclaw | 25m | 100m | 64Mi | 128Mi | 0.1 |

Config location: `apps/api/src/config/image-registry.js`

### Capacity Planning (2-node cluster)

| Node | Total RAM | Available for tenants | Notes |
|------|-----------|----------------------|-------|
| Node 1 `your-manager-hostname` | 7.8Gi | ~3.5Gi | Platform services (Postgres, Redis, API, Traefik, Web) compete here |
| Node 2 `your-worker-hostname` | 7.8Gi | ~6.5Gi | Tenant-only, nearly all available |
| **Combined** | | **~10Gi usable** | |

**Observed at 10 instances (load test):**
- Node 1: 3 instances, 4.1Gi used, 3.6Gi available ✅
- Node 2: 8 instances — primary workhorse, ~2.5-3Gi remaining ⚠️ watch this node
- Typical per-instance RAM at idle: 300-750Mi (varies heavily with usage)

### Global Cluster Capacity Limit

The API enforces a weighted instance limit before allowing new creations:
- Each openclaw instance = **1.0 capacity unit**
- Each picoclaw instance = **0.1 capacity unit** (128Mi ÷ 1536Mi)
- Limit checked against `MAX_CLUSTER_INSTANCES` env var (default: `10`)
- Returns **HTTP 503** when limit reached — shows user-friendly message in dashboard

**Tune the limit without rebuilding:**
```bash
# Raise limit (e.g. after adding RAM or a new node)
docker service update --env-add MAX_CLUSTER_INSTANCES=12 openclaw_api
docker service update --env-add MAX_CLUSTER_INSTANCES=12 openclaw_worker

# Lower limit (if seeing OOM or instability)
docker service update --env-add MAX_CLUSTER_INSTANCES=8 openclaw_api
docker service update --env-add MAX_CLUSTER_INSTANCES=8 openclaw_worker

# Check current value
docker service inspect openclaw_api --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}' | \
  python3 -c "import sys,json; [print(e) for e in json.loads(sys.stdin.read()) if 'MAX_CLUSTER' in e]"
```

**Sizing guide (openclaw at ~800Mi avg, 20% safety buffer):**

| Available RAM for tenants | Recommended MAX_CLUSTER_INSTANCES |
|---------------------------|----------------------------------|
| ~10Gi (current) | **10** |
| ~14Gi (+4Gi RAM or new node) | **14** |
| ~20Gi (add a 3rd node) | **20** |

**Check current weighted capacity usage:**
```bash
docker exec $(docker ps -q --filter name=openclaw_postgres) \
  psql -U openclaw -d openclaw_saas \
  -c "SELECT image_type, COUNT(*) FROM instances WHERE status NOT IN ('deleted','deleting') GROUP BY image_type;"
```

---

## 9. Deployment & Updates

### Building & Deploying

```bash
# === API + Worker (same image, different entrypoints) ===
docker build -t ghcr.io/your-username/openclaw-api:latest ./apps/api
docker push ghcr.io/your-username/openclaw-api:latest
docker service update --force --image ghcr.io/your-username/openclaw-api:latest openclaw_api
docker service update --force --image ghcr.io/your-username/openclaw-api:latest openclaw_worker

# === Web Dashboard ===
# IMPORTANT: Always use --no-cache for the web build
docker builder prune -f  # Clear build cache first if needed
docker build --no-cache -t ghcr.io/your-username/openclaw-web:latest ./apps/web-next
docker push ghcr.io/your-username/openclaw-web:latest
docker service update --force --image ghcr.io/your-username/openclaw-web:latest openclaw_web

# === Full Stack (infrastructure changes) ===
# IMPORTANT: docker stack deploy does not support --env-file, must source manually
cd /root/openclaw-saas
set -a && source infra/swarm/.env && set +a && docker stack deploy -c infra/swarm/docker-compose.yml openclaw
```

> **Important:** Always use `--force` with `docker service update` when using the `:latest` tag. Without it, Swarm may skip the update if the tag hasn't changed in its cache.

> **Important:** Always source `infra/swarm/.env` before running `docker stack deploy`. The env file contains all secrets (COOKIE_SECRET, Google OAuth, PayPal, DB password). Without it, secrets will be empty and the API will crash.

> **Important (config changes):** If the API update changes what config is returned by `GET /api/internal/instance-config/:namespace` (i.e. `buildOpenclawConfig()` changed), you must force-restart all tenant containers **after** the new API is live. Containers cache config at startup — if they started while the old API was still running, they will have stale values.
> ```bash
> # Wait for API to converge first, then:
> for svc in $(docker service ls --filter "label=openclaw.ai/type=tenant" --format "{{.Name}}"); do
>   docker service update --force "$svc" && echo "Restarted $svc"
> done
> ```

### Rollback

```bash
# Rollback a service to previous version
docker service rollback openclaw_api
docker service rollback openclaw_web
```

### Zero-Downtime Check

```bash
# Watch service update progress
docker service ps openclaw_api --watch

# Verify service converged
docker service inspect openclaw_api --format '{{.UpdateStatus.State}}'
```

---

## 10. Environment Variables

### API & Worker

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Set to `production` in prod |
| `PORT` | `3000` | API server port |
| `DATABASE_HOST` | `postgres` | PostgreSQL hostname |
| `DATABASE_PORT` | `5432` | PostgreSQL port |
| `DATABASE_NAME` | `openclaw_saas` | Database name |
| `DATABASE_USER` | `openclaw` | Database user |
| `DATABASE_PASSWORD` | - | Database password (required) |
| `REDIS_HOST` | `redis` | Redis hostname |
| `REDIS_PORT` | `6379` | Redis port |
| `GOOGLE_CLIENT_ID` | - | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | - | Google OAuth secret |
| `GOOGLE_REDIRECT_URI` | - | OAuth callback URL |
| `CORS_ORIGIN` | `https://luma.om` | Allowed CORS origin |
| `FRONTEND_URL` | `https://luma.om` | Frontend URL for redirects |
| `COOKIE_SECRET` | - | Cookie signing secret |
| `COOKIE_DOMAIN` | `.luma.om` | Cookie domain |
| `ORCHESTRATOR` | `swarm` | Always `swarm` |
| `OPENCLAW_IMAGE` | `alpine/openclaw:latest` | Default tenant image |
| `MAX_CLUSTER_INSTANCES` | `10` | Global weighted capacity limit (tune without rebuild — see Capacity Planning) |

### Web Dashboard

| Variable | Default | Description |
|----------|---------|-------------|
| `NEXT_PUBLIC_API_URL` | `https://api.luma.om` | API base URL |
| `PORT` | `3001` | Web server port |

---

## 11. Troubleshooting Playbook

### Instance Stuck in "Provisioning"

```bash
# 1. Check worker logs
docker service logs openclaw_worker --tail 200 | grep -i "create\|error\|fail"

# 2. Check if Docker service was created
docker service ls --filter name=tenant-

# 3. Check provisioning jobs in DB
dbq "SELECT type, status, error_message, created_at
     FROM provisioning_jobs
     WHERE instance_id = 'INSTANCE_UUID'
     ORDER BY created_at DESC LIMIT 5;"

# 4. If service exists but stuck, try manual restart
docker service update --force tenant-abcd1234

# 5. If completely stuck, manually fix DB + cleanup
dbq "UPDATE instances SET status = 'error' WHERE id = 'INSTANCE_UUID';"
docker service rm tenant-abcd1234 2>/dev/null
docker network rm tenant-abcd1234-net 2>/dev/null
```

### Instance Running but Not Accessible (503)

```bash
# 1. Check if Traefik labels exist
docker service inspect tenant-abcd1234 --format '{{json .Spec.Labels}}' | python3 -m json.tool

# 2. If no traefik labels -> WebUI is locked. Check DB:
dbq "SELECT webui_locked FROM instances WHERE namespace = 'tenant-abcd1234';"

# 3. Check if container is actually running
docker service ps tenant-abcd1234

# 4. Check Traefik is seeing the service
curl -s http://localhost:8080/api/http/routers | python3 -m json.tool | grep -A5 "tenant-abcd1234"

# 5. Check if service is on the public network
docker service inspect tenant-abcd1234 --format '{{json .Spec.TaskTemplate.Networks}}'
```

### Cannot Delete Network (active endpoints)

```bash
# This happens when a container is still connected
# 1. Find what's connected
docker network inspect tenant-abcd1234-net --format '{{json .Containers}}'

# 2. Disconnect the container
docker network disconnect -f tenant-abcd1234-net CONTAINER_ID

# 3. Now remove
docker network rm tenant-abcd1234-net
```

### Worker Not Processing Jobs

```bash
# 1. Check worker is running
docker service ps openclaw_worker

# 2. Check Redis connection
docker exec $(docker ps -q --filter name=openclaw_redis) redis-cli ping

# 3. Check queue depth
docker exec $(docker ps -q --filter name=openclaw_redis) redis-cli LLEN bull:provisioning:wait

# 4. Restart worker
docker service update --force openclaw_worker
```

### User Can't Log In

```bash
# 1. Check API logs for OAuth errors
docker service logs openclaw_api --tail 100 | grep -i "auth\|google\|oauth\|error"

# 2. Verify Google OAuth env vars are set
docker service inspect openclaw_api --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}' | \
  python3 -c "import sys,json; [print(e) for e in json.loads(sys.stdin.read()) if 'GOOGLE' in e]"

# 3. Check if sessions table has entries
dbq "SELECT count(*) FROM sessions WHERE expires_at > NOW();"

# 4. Check CORS/Cookie config
docker service inspect openclaw_api --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}' | \
  python3 -c "import sys,json; [print(e) for e in json.loads(sys.stdin.read()) if 'COOKIE' in e or 'CORS' in e]"
```

### Database Out of Space

```bash
# Check postgres volume usage
docker system df -v | grep postgres

# Cleanup old deleted instance records (soft-deleted)
dbq "DELETE FROM provisioning_jobs WHERE instance_id IN
     (SELECT id FROM instances WHERE status = 'deleted' AND created_at < NOW() - INTERVAL '30 days');"
dbq "DELETE FROM credit_transactions WHERE instance_id IN
     (SELECT id FROM instances WHERE status = 'deleted' AND created_at < NOW() - INTERVAL '30 days');"
dbq "DELETE FROM instances WHERE status = 'deleted' AND created_at < NOW() - INTERVAL '30 days';"

# Cleanup expired sessions
dbq "DELETE FROM sessions WHERE expires_at < NOW();"

# Vacuum the database
docker exec $(docker ps -q --filter name=openclaw_postgres) psql -U openclaw -d openclaw_saas -c "VACUUM FULL;"
```

### Orphaned Services (exist in Docker but not in DB)

```bash
# Find tenant services
docker service ls --filter name=tenant- --format '{{.Name}}'

# Compare with DB
dbq "SELECT namespace FROM instances WHERE status NOT IN ('deleted', 'deleting') AND namespace IS NOT NULL;"

# Remove orphans manually
docker service rm tenant-orphaned
docker network rm tenant-orphaned-net
```

### Tenant Containers Have Stale/Wrong Config

This occurs when containers restart while the old API is still running (race condition during API deploys).

```bash
# 1. Verify what config the API currently returns (what containers WILL get on next restart)
docker run --rm --network openclaw_public alpine \
  wget -qO- "http://openclaw_api:3000/api/internal/instance-config/tenant-XXXXXXXX" | \
  python3 -m json.tool | grep allowInsecureAuth

# 2. Force-restart all tenant services so they fetch fresh config from the updated API
for svc in $(docker service ls --filter "label=openclaw.ai/type=tenant" --format "{{.Name}}"); do
  docker service update --force "$svc" && echo "Restarted $svc"
done

# Note: `docker config ls` / `docker config inspect` show the immutable Swarm config objects.
# These will still show old values — that is expected and normal.
# The live config comes from the API endpoint above, not the Swarm config object.
```

### Emergency: Stop All Tenant Services

```bash
# Scale everything to 0 (doesn't delete, can scale back)
for svc in $(docker service ls --filter name=tenant- -q); do
  docker service scale $svc=0
done

# To bring them all back
for svc in $(docker service ls --filter name=tenant- -q); do
  docker service scale $svc=1
done
```

---

## Quick Reference Card

```
# Open DB shell
docker exec -it $(docker ps -q --filter name=openclaw_postgres) psql -U openclaw -d openclaw_saas

# API logs
docker service logs openclaw_api --tail 100 -f

# Worker logs
docker service logs openclaw_worker --tail 100 -f

# Tenant logs
docker service logs tenant-XXXXXXXX --tail 100 -f

# All services
docker service ls

# Resource usage
docker stats --no-stream

# Redeploy API
docker build -t ghcr.io/your-username/openclaw-api:latest ./apps/api && \
docker push ghcr.io/your-username/openclaw-api:latest && \
docker service update --force --image ghcr.io/your-username/openclaw-api:latest openclaw_api && \
docker service update --force --image ghcr.io/your-username/openclaw-api:latest openclaw_worker

# Redeploy Web
docker builder prune -f && \
docker build --no-cache -t ghcr.io/your-username/openclaw-web:latest ./apps/web-next && \
docker push ghcr.io/your-username/openclaw-web:latest && \
docker service update --force --image ghcr.io/your-username/openclaw-web:latest openclaw_web

# Full stack redeploy (with secrets)
cd /root/openclaw-saas && set -a && source infra/swarm/.env && set +a && \
docker stack deploy -c infra/swarm/docker-compose.yml openclaw

# See which node each tenant runs on
docker service ps $(docker service ls --filter "name=tenant-" -q) \
  --filter "desired-state=running" \
  --format "table {{.Name}}\t{{.Node}}\t{{.CurrentState}}"

# Cluster node status
docker node ls

# Live tenant memory/CPU (node 1)
docker stats --format "table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}" \
  $(docker ps --format '{{.Names}}' | grep tenant)

# Cluster capacity usage (weighted)
docker exec $(docker ps -q --filter name=openclaw_postgres) \
  psql -U openclaw -d openclaw_saas \
  -c "SELECT image_type, COUNT(*), status FROM instances WHERE status NOT IN ('deleted','deleting') GROUP BY image_type, status;"

# Tune cluster limit (no rebuild needed)
docker service update --env-add MAX_CLUSTER_INSTANCES=12 openclaw_api && \
docker service update --env-add MAX_CLUSTER_INSTANCES=12 openclaw_worker
```
