import Dockerode from 'dockerode';

export const LOCAL_HOST_ID = 'local';

const nodes = new Map();
const healthyNodes = new Set();
let roundRobinIndex = 0;

// Local node — always available via Unix socket
nodes.set(LOCAL_HOST_ID, new Dockerode({ socketPath: '/var/run/docker.sock' }));
healthyNodes.add(LOCAL_HOST_ID);

// Remote nodes from DOCKER_WORKER_HOSTS (comma-separated, e.g. "tcp://YOUR_WORKER_IP:2375")
const workerHosts = (process.env.DOCKER_WORKER_HOSTS || '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);

for (const host of workerHosts) {
    const url = new URL(host);
    const hostId = url.host; // e.g. "YOUR_WORKER_IP:2375"
    nodes.set(hostId, new Dockerode({ host: url.hostname, port: parseInt(url.port || '2375', 10) }));
    healthyNodes.add(hostId);
    console.log(`[nodes] registered remote Docker host: ${hostId}`);
}

/**
 * Get a Dockerode client for a specific host.
 * Falls back to local if hostId is unknown.
 */
export function getDockerClient(hostId) {
    return nodes.get(hostId) || nodes.get(LOCAL_HOST_ID);
}

/**
 * Select a healthy node for new container creation.
 * Prefers remote worker nodes over local (manager runs infra services).
 * Falls back to local only when no remote workers are healthy.
 * Round-robins among remote workers when there are multiple.
 * Returns { hostId, docker }.
 */
export function selectNode() {
    const healthyRemotes = Array.from(healthyNodes).filter((id) => id !== LOCAL_HOST_ID);

    if (healthyRemotes.length > 0) {
        const hostId = healthyRemotes[roundRobinIndex % healthyRemotes.length];
        roundRobinIndex = (roundRobinIndex + 1) % healthyRemotes.length;
        return { hostId, docker: nodes.get(hostId) };
    }

    // No healthy remotes — fall back to local
    return { hostId: LOCAL_HOST_ID, docker: nodes.get(LOCAL_HOST_ID) };
}

/**
 * Return all registered node entries as [hostId, docker] pairs.
 */
export function getAllNodes() {
    return Array.from(nodes.entries());
}

/**
 * Probe each node with docker.ping(). Mark unreachable nodes as unhealthy.
 * Returns a summary of { hostId, healthy } for each node.
 */
export async function checkNodeHealth() {
    const results = [];

    for (const [hostId, docker] of nodes) {
        try {
            await docker.ping();
            healthyNodes.add(hostId);
            results.push({ hostId, healthy: true });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.warn(`[nodes] node ${hostId} unhealthy: ${message}`);
            healthyNodes.delete(hostId);
            results.push({ hostId, healthy: false });
        }
    }

    console.log(`[nodes] health check: ${healthyNodes.size}/${nodes.size} nodes healthy`);
    return results;
}

/**
 * Create a Dockerode client from a hostId string.
 * Useful in standalone scripts that don't use the node registry.
 */
export function createDockerClientForHost(hostId) {
    if (!hostId || hostId === LOCAL_HOST_ID) {
        return new Dockerode({ socketPath: '/var/run/docker.sock' });
    }
    // hostId format: "hostname:port"
    const parts = hostId.split(':');
    const hostname = parts[0];
    const port = parseInt(parts[1] || '2375', 10);
    return new Dockerode({ host: hostname, port });
}
