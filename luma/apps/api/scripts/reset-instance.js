import Dockerode from 'dockerode';
import postgres from 'postgres';

const email = process.argv[2]?.trim().toLowerCase();

if (!email) {
    console.error('Usage: npm run reset:instance -- <email>');
    process.exit(1);
}

if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required');
    process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL);

function createDockerClient(dockerHost) {
    if (!dockerHost || dockerHost === 'local') {
        return new Dockerode({ socketPath: '/var/run/docker.sock' });
    }
    const parts = dockerHost.split(':');
    return new Dockerode({ host: parts[0], port: parseInt(parts[1] || '2375', 10) });
}

try {
    const [user] = await sql`
        SELECT id, email FROM users WHERE lower(email) = ${email}
    `;

    if (!user) {
        console.log(`[reset-instance] no user found for ${email}`);
        process.exit(0);
    }

    const [instance] = await sql`
        SELECT id, container_id, container_name, docker_host
        FROM instances
        WHERE user_id = ${user.id}
    `;

    if (!instance) {
        console.log(`[reset-instance] no instance found for ${user.email}`);
        process.exit(0);
    }

    if (instance.container_id) {
        try {
            const docker = createDockerClient(instance.docker_host);
            const container = docker.getContainer(instance.container_id);
            await container.stop().catch(() => {});
            await container.remove({ force: true });
            console.log(`[reset-instance] removed container ${instance.container_name || instance.container_id} (node=${instance.docker_host || 'local'})`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(`[reset-instance] could not remove container: ${msg}`);
        }
    }

    await sql`DELETE FROM instances WHERE id = ${instance.id}`;
    console.log(`[reset-instance] removed instance row for ${user.email}`);
    console.log('[reset-instance] done');
} finally {
    await sql.end({ timeout: 5 });
}
