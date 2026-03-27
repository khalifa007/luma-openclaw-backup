# Deploy helper script
cd /root/openclaw-saas
if [ -f .env ]; then
  export $(grep -v '^#' .env | xargs)
  docker stack deploy -c infra/swarm/docker-compose.yml --with-registry-auth openclaw
else
  echo 'Error: .env file not found!'
  exit 1
fi
