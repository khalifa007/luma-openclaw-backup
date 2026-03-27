#!/usr/bin/env node

/**
 * Push the latest AGENTS.md into all running user containers.
 *
 * Usage:
 *   node userupdatecontiner/update-agents-md.js
 *
 * Requires DATABASE_URL in env (or .env via the API's config).
 * Connects to each container's Docker host and writes the file via putArchive.
 */

import postgres from 'postgres';
import Dockerode from 'dockerode';

const {
    DATABASE_URL,
    AI_PROXY_HOST = 'luma_api',
    DOCKER_WORKER_HOSTS = '',
} = process.env;

if (!DATABASE_URL) {
    console.error('DATABASE_URL is required');
    process.exit(1);
}

const sql = postgres(DATABASE_URL);

// ── Docker client helpers ──

function getDockerClient(hostId) {
    if (!hostId || hostId === 'local') {
        return new Dockerode({ socketPath: '/var/run/docker.sock' });
    }
    const parts = hostId.split(':');
    return new Dockerode({ host: parts[0], port: parseInt(parts[1] || '2375', 10) });
}

// ── Tar helpers (same as container.js) ──

function toOctal(value, width) {
    const raw = value.toString(8);
    return `${raw.padStart(Math.max(0, width - 1), '0')}\0`;
}

function writeTarHeader(buffer, name, mode, size, typeFlag) {
    const nodeUid = 1000;
    const nodeGid = 1000;

    buffer.fill(0);
    buffer.write(name, 0, Math.min(Buffer.byteLength(name), 100), 'ascii');
    buffer.write(toOctal(mode, 8), 100, 8, 'ascii');
    buffer.write(toOctal(nodeUid, 8), 108, 8, 'ascii');
    buffer.write(toOctal(nodeGid, 8), 116, 8, 'ascii');
    buffer.write(toOctal(size, 12), 124, 12, 'ascii');
    buffer.write(toOctal(Math.floor(Date.now() / 1000), 12), 136, 12, 'ascii');
    buffer.fill(0x20, 148, 156);
    buffer.write(typeFlag, 156, 1, 'ascii');
    buffer.write('ustar\0', 257, 6, 'ascii');
    buffer.write('00', 263, 2, 'ascii');
    buffer.write('node', 265, 4, 'ascii');
    buffer.write('node', 297, 4, 'ascii');

    let checksum = 0;
    for (const byte of buffer.values()) {
        checksum += byte;
    }

    const checksumOctal = checksum.toString(8).padStart(6, '0');
    buffer.write(checksumOctal, 148, 6, 'ascii');
    buffer[154] = 0;
    buffer[155] = 0x20;
}

// ── AGENTS.md content (must match container.js) ──

const agentsMd = [
    '# Website Publishing',
    '',
    'The user has a personal website hosted on Luma. You can build and update it.',
    '',
    '## How it works',
    '- Write files to ~/site/ — they are served instantly via a static file server on port 8080.',
    '- The user claims a subdomain (e.g. khalifa.luma.om) from Settings. Once set, the site is publicly accessible.',
    '- Supports HTML, CSS, JS, images, and any static files.',
    '',
    '## Checking the user\'s domain',
    'To find the user\'s actual subdomain and public URL, run:',
    '```',
    `curl -s -H "Authorization: Bearer $OPENCLAW_GATEWAY_TOKEN" http://${AI_PROXY_HOST}:3000/api/ai-proxy/v1/site/info`,
    '```',
    'This returns JSON like `{"subdomain":"name","url":"https://name.luma.om"}` or `{"subdomain":null,"url":null}` if no subdomain is claimed yet.',
    '',
    '## Guidelines',
    '- When the user asks to build a website, portfolio, landing page, etc., write the files directly to ~/site/.',
    '- Always start with ~/site/index.html as the entry point.',
    '- Use relative paths for assets (CSS, JS, images) so they load correctly.',
    '- After writing files, check the user\'s domain with the curl command above and tell them their site is live at that URL (or tell them to claim a subdomain in Settings if none is set).',
    '- You can overwrite existing files to update the site.',
    '',
    '# Notifications (WhatsApp & Telegram)',
    '',
    'You can send the user notifications via WhatsApp or Telegram using the free CallMeBot service.',
    '',
    '## Setup',
    '',
    'Ask the user which platform they want (WhatsApp or Telegram), then walk them through setup:',
    '',
    '### WhatsApp',
    '1. Save the phone number +34 644 51 95 23 in their contacts (name it "CallMeBot").',
    '2. Send "I allow callmebot to send me messages" to that contact via WhatsApp.',
    '3. Wait for the reply with their API key.',
    '4. Give you the API key and their phone number (international format, e.g. +1234567890).',
    '',
    '### Telegram',
    '1. Search for @CallMeBot_txtbot on Telegram and open a chat.',
    '2. Send /start to the bot.',
    '3. Give you their Telegram username (e.g. @johndoe).',
    '',
    '## Sending notifications',
    '',
    'Once the user provides their credentials, save them to ~/.luma-notify.json:',
    '```json',
    '{"platform":"whatsapp","phone":"+1234567890","apikey":"123456"}',
    '```',
    'or for Telegram:',
    '```json',
    '{"platform":"telegram","username":"@johndoe"}',
    '```',
    '',
    'Then use curl to send messages:',
    '',
    '**WhatsApp:**',
    '```',
    'curl -s -G "https://api.callmebot.com/whatsapp.php" --data-urlencode "phone=PHONE" --data-urlencode "text=MESSAGE" --data-urlencode "apikey=APIKEY"',
    '```',
    '',
    '**Telegram:**',
    '```',
    'curl -s -G "https://api.callmebot.com/text.php" --data-urlencode "user=@USERNAME" --data-urlencode "text=MESSAGE"',
    '```',
    '',
    '## Helper script',
    '',
    'Create ~/notify.sh so the user (and you) can easily send notifications later:',
    '```bash',
    '#!/bin/bash',
    'CONFIG="$HOME/.luma-notify.json"',
    'if [ ! -f "$CONFIG" ]; then echo "No notification config found. Run setup first."; exit 1; fi',
    'MSG="${1:-Hello from Luma!}"',
    'PLATFORM=$(cat "$CONFIG" | python3 -c "import sys,json; print(json.load(sys.stdin)[\'platform\'])" 2>/dev/null)',
    'if [ "$PLATFORM" = "whatsapp" ]; then',
    '  PHONE=$(cat "$CONFIG" | python3 -c "import sys,json; print(json.load(sys.stdin)[\'phone\'])")',
    '  APIKEY=$(cat "$CONFIG" | python3 -c "import sys,json; print(json.load(sys.stdin)[\'apikey\'])")',
    '  curl -s -G "https://api.callmebot.com/whatsapp.php" --data-urlencode "phone=$PHONE" --data-urlencode "text=$MSG" --data-urlencode "apikey=$APIKEY"',
    'elif [ "$PLATFORM" = "telegram" ]; then',
    '  USER=$(cat "$CONFIG" | python3 -c "import sys,json; print(json.load(sys.stdin)[\'username\'])")',
    '  curl -s -G "https://api.callmebot.com/text.php" --data-urlencode "user=$USER" --data-urlencode "text=$MSG"',
    'fi',
    '```',
    'Make it executable: chmod +x ~/notify.sh',
    '',
    '## Guidelines',
    '- Always check if ~/.luma-notify.json exists before sending — if not, walk the user through setup first.',
    '- URL-encode the message text (--data-urlencode handles this).',
    '- Good use cases: site deployed, long task finished, cron job alerts, reminders.',
    '- Keep messages concise — CallMeBot has a rate limit of ~1 message per second.',
    '',
].join('\n');

// ── Build tar archive for AGENTS.md ──

function buildAgentsTar() {
    const content = Buffer.from(agentsMd, 'utf8');
    const dirs = ['.openclaw/', '.openclaw/workspace/'];
    const buffers = [];

    for (const dir of dirs) {
        const h = Buffer.alloc(512);
        writeTarHeader(h, dir, 0o755, 0, '5');
        buffers.push(h);
    }

    const h = Buffer.alloc(512);
    writeTarHeader(h, '.openclaw/workspace/AGENTS.md', 0o644, content.length, '0');
    const pad = Buffer.alloc((512 - (content.length % 512)) % 512);
    buffers.push(h, content, pad);
    buffers.push(Buffer.alloc(1024)); // tar end-of-archive

    return Buffer.concat(buffers);
}

// ── Main ──

async function main() {
    const instances = await sql`
        SELECT id, container_id, container_name, docker_host
        FROM instances
        WHERE user_id IS NOT NULL
          AND status = 'running'
          AND container_id IS NOT NULL
    `;

    console.log(`Found ${instances.length} running user container(s) to update.`);

    const archive = buildAgentsTar();
    let success = 0;
    let failed = 0;

    for (const inst of instances) {
        try {
            const docker = getDockerClient(inst.docker_host);
            const container = docker.getContainer(inst.container_id);
            await container.putArchive(archive, { path: '/home/node' });
            console.log(`  ✓ ${inst.container_name} (host=${inst.docker_host || 'local'})`);
            success++;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`  ✗ ${inst.container_name} (host=${inst.docker_host || 'local'}): ${message}`);
            failed++;
        }
    }

    console.log(`\nDone. ${success} updated, ${failed} failed.`);
    await sql.end();
}

main().catch((err) => {
    console.error('Fatal:', err);
    process.exit(1);
});
