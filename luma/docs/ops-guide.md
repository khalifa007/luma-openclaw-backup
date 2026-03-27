# Luma Operations Guide

Manual administration and monitoring guide for the Luma SaaS platform.

## Infrastructure Overview

| Node | Hostname | IP | Role | Services |
|------|----------|-----|------|----------|
| Node 1 (manager) | your-manager-hostname | YOUR_MANAGER_IP | Swarm manager | API, Web, Postgres, Redis, user containers |
| Node 2 (worker) | your-worker-hostname | YOUR_WORKER_IP | Swarm worker | User containers only |

Both nodes share the `luma_containers` overlay network. The API on node 1 communicates with containers on node 2 via Docker TCP (`tcp://YOUR_WORKER_IP:2375`).

---

## 1. Deployment

### Deploy / redeploy the full stack
```bash
cd /root/luma
./deploy-luma.sh
```
This builds API + Web images, pre-pulls OpenClaw on remote workers, deploys the stack, and force-updates services.

### Restart only the API
```bash
docker service update --force luma_api
```

### Restart only the Web frontend
```bash
docker service update --force luma_web
```

### Check service status
```bash
docker service ls
docker service ps luma_api
docker service ps luma_web
```

---

## 2. Monitoring Containers

### View all instances (DB)
```bash
  docker exec $(docker ps -q -f name=luma_postgres.1) psql -U luma -c \
    "SELECT i.container_name, i.docker_host, i.pool_status, i.status, i.container_ip,
            COALESCE(u.email, '—') as claimed_by
     FROM instances i
     LEFT JOIN users u ON u.id = i.user_id
     ORDER BY i.created_at"
```

### Container count per node
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT docker_host, pool_status, count(*) FROM instances GROUP BY docker_host, pool_status"
```

### Running containers on node 1
```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}' | grep luma-
```

### Running containers on node 2
```bash
DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
```

### Check if a specific container is healthy
```bash
# Get the container IP from the DB, then:
curl -s http://<container_ip>:18789/ && echo "OK" || echo "NOT READY"
```

---

## 3. User Management

### Find a user by email
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT id, email, name, credits, is_admin, created_at FROM users WHERE email ILIKE '%teemo007.afk@gmail.com%'"
```

### List all users with their instances
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT u.email, u.credits, i.container_name, i.docker_host, i.status, i.pool_status
   FROM users u LEFT JOIN instances i ON i.user_id = u.id
   ORDER BY u.created_at"
```

### Add credits to a user
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "UPDATE users SET credits = credits + 100000 WHERE email = 'zhrjabri47@gmail.com' RETURNING email, credits"
```

### Give a user a subscription
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "UPDATE users SET is_subscribed = true WHERE email = 'zhrjabri47@gmail.com' RETURNING email, is_subscribed"
```

### Remove a user's subscription
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "UPDATE users SET is_subscribed = false WHERE email = 'user@example.com' RETURNING email, is_subscribed"
```

### Set a user as admin
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "UPDATE users SET is_admin = true WHERE email = 'user@example.com' RETURNING email, is_admin"
```

### Reset a user's instance (remove container, keep account)

The reset scripts require DB access. Since Postgres runs inside Docker Swarm (not on localhost), use `docker exec` into psql directly:

```bash
# 1. Find the user's instance
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT i.id, i.container_id, i.container_name, i.docker_host
   FROM instances i JOIN users u ON u.id = i.user_id
   WHERE u.email = 'user@example.com'"

# 2. Stop/remove the container (if on node 2, use DOCKER_HOST)
docker stop <container_id> && docker rm <container_id>
# Or for node 2:
DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker stop <container_id> && \
DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker rm <container_id>

# 3. Delete the instance row
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "DELETE FROM instances WHERE user_id = (SELECT id FROM users WHERE email = 'user@example.com')"
```

The user will get a fresh container on next provision.

**Quick one-liner** (deletes DB row only, orphaned container gets reaped automatically):
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "DELETE FROM instances WHERE user_id = (SELECT id FROM users WHERE email = 'user@example.com')"
```

### Fully delete a user (account + container)
```bash
# This cascades to sessions, instances, credit_transactions, and pending_responses
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "DELETE FROM users WHERE email = 'user@example.com'"
```
Note: The Docker container itself will be orphaned and cleaned up by the pool health checker.

---

## 4. Pool Management

### Check pool status
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT pool_status, count(*) FROM instances GROUP BY pool_status"
```

### Check warm pool containers with health status
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT container_name, docker_host, container_ip, last_health_check_at, created_at
   FROM instances WHERE pool_status = 'warm' ORDER BY created_at"
```

### Change pool size (live, no redeploy)
```bash
docker service update --env-add POOL_SIZE=5 luma_api
```

### Check idle containers (candidates for reaping)
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT container_name, docker_host, user_id, last_active_at,
          NOW() - last_active_at as idle_time
   FROM instances
   WHERE user_id IS NOT NULL AND pool_status = 'claimed'
   ORDER BY last_active_at"
```

---

## 5. Multi-Node Management

### Check node health (from API perspective)
Look for this in API logs:
```bash
docker service logs luma_api --tail 50 2>&1 | grep '\[nodes\]'
```
Expected: `[nodes] health check: 2/2 nodes healthy`

### Ping node 2 Docker daemon directly
```bash
DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker info --format '{{.ServerVersion}}'
```

### SSH into node 2
```bash
ssh root@YOUR_WORKER_IP
```

### Check node 2 resource usage
```bash
ssh root@YOUR_WORKER_IP 'docker stats --no-stream'
```

### Check Swarm node status
```bash
docker node ls
```

### Remove a node from container distribution
Set `DOCKER_WORKER_HOSTS` to empty to revert to single-node:
```bash
docker service update --env-add DOCKER_WORKER_HOSTS= luma_api
```

### Add a new worker node
1. Install Docker on the new node
2. Expose Docker TCP (see below)
3. Join it to the Swarm
4. Transfer the OpenClaw image
5. Add it to `DOCKER_WORKER_HOSTS`:
```bash
docker service update --env-add DOCKER_WORKER_HOSTS=tcp://YOUR_WORKER_IP:2375,tcp://NEW_IP:2375 luma_api
```

---

## 6. Logs

### API logs (last 100 lines)
```bash
docker service logs luma_api --tail 100
```

### API logs (live follow)
```bash
docker service logs luma_api -f
```

### Filter for specific events
```bash
# Container creation/removal
docker service logs luma_api 2>&1 | grep '\[container\]'

# Pool operations
docker service logs luma_api 2>&1 | grep '\[pool\]'

# Worker job results
docker service logs luma_api 2>&1 | grep '\[worker\]'

# Provisioning events
docker service logs luma_api 2>&1 | grep '\[provision\]'

# Node health checks
docker service logs luma_api 2>&1 | grep '\[nodes\]'

# Errors only
docker service logs luma_api 2>&1 | grep -i 'error\|failed'
```

### Web frontend logs
```bash
docker service logs luma_web --tail 50
```

---

## 7. Database

### Connect to PostgreSQL directly
```bash
docker exec -it $(docker ps -q -f name=luma_postgres) psql -U luma
```

### Quick DB health check
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT
     (SELECT count(*) FROM users) as users,
     (SELECT count(*) FROM instances) as instances,
     (SELECT count(*) FROM instances WHERE pool_status = 'warm') as warm_pool,
     (SELECT count(*) FROM instances WHERE pool_status = 'claimed') as claimed,
     (SELECT count(*) FROM sessions WHERE expires_at > NOW()) as active_sessions,
     (SELECT count(*) FROM pending_responses) as pending_responses"
```

### View recent credit transactions
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT u.email, ct.amount, ct.balance_after, ct.description, ct.created_at
   FROM credit_transactions ct JOIN users u ON u.id = ct.user_id
   ORDER BY ct.created_at DESC LIMIT 20"
```

### View pending responses (stream recovery)
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "SELECT pr.id, u.email, pr.status, length(pr.assistant_content) as content_len,
          pr.tokens_used, pr.credits_after, pr.created_at, pr.completed_at
   FROM pending_responses pr JOIN users u ON u.id = pr.user_id
   ORDER BY pr.created_at DESC LIMIT 20"
```

### Clean up stale pending responses manually
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "DELETE FROM pending_responses WHERE created_at < NOW() - INTERVAL '1 hour'"
```
Note: This cleanup runs automatically every 5 minutes via the reap-idle worker job.

### Clean up expired sessions manually
```bash
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
  "DELETE FROM sessions WHERE expires_at < NOW()"
```

---

## 8. Troubleshooting

### Container not reachable after provisioning
1. Check the container is running on the correct node:
   ```bash
   docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -c \
     "SELECT container_name, container_ip, docker_host, status FROM instances WHERE user_id = 'USER_UUID'"
   ```
2. Verify the container is actually running:
   ```bash
   # For local containers:
   docker inspect <container_id> --format '{{.State.Running}}'
   # For node 2 containers:
   DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker inspect <container_id> --format '{{.State.Running}}'
   ```
3. Check overlay network connectivity:
   ```bash
   curl -s http://<container_ip>:18789/
   ```

### Node 2 goes unhealthy
1. Check if Docker is running: `ssh root@YOUR_WORKER_IP 'systemctl status docker'`
2. Check TCP is open: `DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker ping`
3. Check Swarm membership: `docker node ls`
4. Restart Docker on node 2: `ssh root@YOUR_WORKER_IP 'systemctl restart docker'`

The API automatically marks unhealthy nodes and stops scheduling containers there. Once the node recovers, the next health check re-enables it.

### Orphaned containers (in DB but not in Docker)
```bash
# List all container IDs from DB
docker exec $(docker ps -q -f name=luma_postgres) psql -U luma -t -c \
  "SELECT container_id FROM instances WHERE docker_host = 'local'"

# Compare with running containers
docker ps -q --no-trunc
```
The pool health check automatically removes orphaned entries.

### Disk space on node 2
```bash
ssh root@YOUR_WORKER_IP 'df -h / && docker system df'
```

### Clean up unused Docker resources on a node
```bash
# Node 1:
docker system prune -f
# Node 2:
DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker system prune -f
```

---

## 9. Environment Variables Reference

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | — | PostgreSQL connection string |
| `REDIS_URL` | `redis://localhost:6379` | Redis for BullMQ |
| `POOL_SIZE` | `3` | Number of warm pool containers to maintain |
| `IDLE_TIMEOUT_MS` | `1800000` (30min) | Reap containers idle longer than this |
| `DOCKER_WORKER_HOSTS` | (empty) | Comma-separated remote Docker TCP endpoints |
| `OPENCLAW_IMAGE` | `ghcr.io/your-username/openclaw:latest` | Docker image for user containers |
| `CONTAINER_NETWORK` | `luma_containers` | Overlay network name |
| `AI_PROXY_HOST` | `api` | Hostname containers use to reach the API |
| `CREDIT_PER_MESSAGE` | `0.001` | Credits deducted per chat message |
| `WORKER_CONCURRENCY` | `3` | BullMQ worker parallel jobs |

### Change an env var live (no rebuild)
```bash
docker service update --env-add VARIABLE=value luma_api
```

---

## 10. Backup & Recovery

### Backup PostgreSQL
```bash
docker exec $(docker ps -q -f name=luma_postgres) pg_dump -U luma luma > /root/luma-backup-$(date +%Y%m%d).sql
```

### Restore PostgreSQL
```bash
docker exec -i $(docker ps -q -f name=luma_postgres) psql -U luma luma < /root/luma-backup-YYYYMMDD.sql
```

---

## Quick Reference Card

| Task | Command |
|------|---------|
| Deploy | `./deploy-luma.sh` |
| Restart API | `docker service update --force luma_api` |
| View logs | `docker service logs luma_api -f` |
| DB shell | `docker exec -it $(docker ps -q -f name=luma_postgres) psql -U luma` |
| Node 2 containers | `DOCKER_HOST=tcp://YOUR_WORKER_IP:2375 docker ps` |
| Node health | `docker service logs luma_api 2>&1 \| grep '\[nodes\]' \| tail -5` |
| Pool status | DB query: `SELECT pool_status, count(*) FROM instances GROUP BY pool_status` |
| Reset user instance | DB: `DELETE FROM instances WHERE user_id = (SELECT id FROM users WHERE email = '...')` |
| Add credits | DB: `UPDATE users SET credits = credits + 10 WHERE email = '...'` |
| Backup DB | `docker exec $(docker ps -q -f name=luma_postgres) pg_dump -U luma luma > backup.sql` |
