#!/bin/bash
set -e

# Ensure luma_containers network exists (overlay, attachable)
if ! docker network ls | grep -q luma_containers; then
  echo "Creating network luma_containers..."
  docker network create --driver overlay --attachable luma_containers
fi

# Build images
echo "Building API..."
(cd apps/api && docker build -t luma-api:latest .)

echo "Building Web..."
(cd apps/web && docker build -t luma-web:latest .)

# Export environment variables for stack deploy
set -a
source .env
set +a

# Pre-pull OpenClaw image on remote worker nodes
if [ -n "$DOCKER_WORKER_HOSTS" ]; then
  IFS=',' read -ra HOSTS <<< "$DOCKER_WORKER_HOSTS"
  for HOST in "${HOSTS[@]}"; do
    HOST=$(echo "$HOST" | xargs)  # trim whitespace
    if [ -n "$HOST" ]; then
      echo "Pre-pulling OpenClaw image on $HOST..."
      DOCKER_HOST="$HOST" docker pull "${OPENCLAW_IMAGE:-ghcr.io/your-username/openclaw:latest}" || echo "Warning: pre-pull failed on $HOST"
    fi
  done
fi

# Deploy stack
echo "Deploying luma stack..."
docker stack deploy -c luma-stack.yml luma

# Force service rollout so local :latest images are actually picked up
echo "Forcing API/Web to refresh with latest local images..."
docker service update --force --image luma-api:latest luma_api
docker service update --force --image luma-web:latest luma_web

echo "Done!"
