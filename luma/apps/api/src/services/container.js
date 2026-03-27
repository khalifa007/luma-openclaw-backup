import crypto from 'node:crypto';
import sql from '../db/index.js';
import { Writable } from 'node:stream';
import { getDockerClient, selectNode, getAllNodes, LOCAL_HOST_ID } from './nodes.js';

const {
    OPENCLAW_IMAGE = 'ghcr.io/your-username/openclaw:latest',
    GEMINI_MODEL = 'google/gemini-3-flash-preview',
    AI_PROXY_MODEL,
    CONTAINER_NETWORK = 'luma_containers',
    CONTAINER_EXEC_TIMEOUT_MS = '12000',
    PROXY_CHAT_TIMEOUT_MS = '60000',
    // Hostname the OpenClaw containers use to reach the Luma API.
    // Swarm: "luma_api", Compose: "api", bare-metal: "host.docker.internal" etc.
    AI_PROXY_HOST = 'api',
} = process.env;

const EFFECTIVE_PROXY_MODEL = AI_PROXY_MODEL || GEMINI_MODEL;

const CHAT_TIMEOUT_MS = parseInt(PROXY_CHAT_TIMEOUT_MS, 10);
const CONTAINER_SUDO_ENABLED = process.env.ENABLE_CONTAINER_SUDO !== 'false';

const provisioningState = new Map();
const ensureJobs = new Map();
const EXEC_TIMEOUT_MS = parseInt(CONTAINER_EXEC_TIMEOUT_MS, 10);

function setProvisioningState(userId, updates) {
    const prev = provisioningState.get(userId) || {};
    provisioningState.set(userId, {
        ...prev,
        ...updates,
        updatedAt: Date.now(),
    });
}

export function clearProvisioningState(userId) {
    provisioningState.delete(userId);
}

export function getProvisioningState(userId) {
    return provisioningState.get(userId) || null;
}

function logStage(userId, stage, startTime, extra = '') {
    const elapsedMs = Date.now() - startTime;
    const suffix = extra ? ` ${extra}` : '';
    console.log(`[container][timing] user=${userId} stage=${stage} elapsedMs=${elapsedMs}${suffix}`);
}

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

function createTarArchive(gatewayToken) {
    const content = Buffer.from(buildConfig(gatewayToken), 'utf8');
    const dirHeader = Buffer.alloc(512);
    writeTarHeader(dirHeader, '.openclaw/', 0o700, 0, '5');

    const fileHeader = Buffer.alloc(512);
    writeTarHeader(fileHeader, '.openclaw/openclaw.json', 0o600, content.length, '0');

    const paddingSize = (512 - (content.length % 512)) % 512;
    const padding = Buffer.alloc(paddingSize);
    const end = Buffer.alloc(1024);

    return Buffer.concat([dirHeader, fileHeader, content, padding, end]);
}

// ── Helpers ──

/**
 * Build an openclaw.json that enables Chat Completions and routes LLM calls
 * through the Luma API proxy instead of calling Gemini directly.
 *
 * The container never receives the real GEMINI_API_KEY.  Instead it calls
 * http://<AI_PROXY_HOST>:3000/api/ai-proxy/v1/chat/completions using its
 * own gateway token as the bearer credential.
 */
function buildConfig(gatewayToken) {
    // Strip the provider prefix (e.g. "google/") — we only need the model id
    // for the custom proxy provider.
    const modelId = EFFECTIVE_PROXY_MODEL.replace(/^[^/]+\//, '');

    return JSON.stringify({
        gateway: {
            bind: 'lan',
            http: {
                endpoints: {
                    chatCompletions: { enabled: true },
                },
            },
            auth: {
                mode: 'token',
                token: gatewayToken,
            },
        },
        agents: {
            defaults: {
                model: {
                    primary: `luma-proxy/${modelId}`,
                },
            },
        },
        models: {
            providers: {
                'luma-proxy': {
                    baseUrl: `http://${AI_PROXY_HOST}:3000/api/ai-proxy/v1`,
                    apiKey: gatewayToken,
                    api: 'openai-completions',
                    models: [{ id: modelId, name: modelId }],
                },
            },
        },
    }, null, 2);
}

async function execInContainer(container, command, user, timeoutMs = EXEC_TIMEOUT_MS) {
    const exec = await container.exec({
        AttachStdout: true,
        AttachStderr: true,
        Cmd: ['sh', '-lc', command],
        ...(user ? { User: user } : {}),
    });

    const stream = await exec.start({ hijack: true, stdin: false });
    let output = '';
    const sink = new Writable({
        write(chunk, _enc, cb) {
            output += chunk.toString('utf8');
            cb();
        },
    });

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            stream.destroy(new Error(`container exec timeout after ${timeoutMs}ms`));
            reject(new Error(`container exec timeout after ${timeoutMs}ms`));
        }, timeoutMs);

        container.modem.demuxStream(stream, sink, sink);
        stream.on('end', () => {
            clearTimeout(timer);
            resolve();
        });
        stream.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });

    const inspect = await exec.inspect();
    if (inspect.ExitCode !== 0) {
        throw new Error(`container exec failed (${inspect.ExitCode}): ${output.trim()}`);
    }
}

/**
 * Execute a command inside a user's running container.
 * Returns { output, exitCode } instead of throwing on non-zero exit.
 */
export async function execInUserContainer(userId, command, user = 'node', timeoutMs = EXEC_TIMEOUT_MS) {
    const instance = await getInstance(userId);
    if (!instance || !instance.container_id) {
        return { output: '', exitCode: -1 };
    }

    const docker = getDockerClient(instance.docker_host);
    const container = docker.getContainer(instance.container_id);

    const exec = await container.exec({
        AttachStdout: true,
        AttachStderr: true,
        Cmd: ['sh', '-lc', command],
        ...(user ? { User: user } : {}),
    });

    const stream = await exec.start({ hijack: true, stdin: false });
    let output = '';
    const sink = new Writable({
        write(chunk, _enc, cb) {
            output += chunk.toString('utf8');
            cb();
        },
    });

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            stream.destroy(new Error(`container exec timeout after ${timeoutMs}ms`));
            reject(new Error(`container exec timeout after ${timeoutMs}ms`));
        }, timeoutMs);

        container.modem.demuxStream(stream, sink, sink);
        stream.on('end', () => {
            clearTimeout(timer);
            resolve();
        });
        stream.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });

    const inspect = await exec.inspect();
    return { output: output.trim(), exitCode: inspect.ExitCode ?? 0 };
}

/**
 * Execute a command inside a user's running container using an array (no shell).
 * Returns { output, exitCode } instead of throwing on non-zero exit.
 */
export async function execInUserContainerArray(userId, cmd, user = 'node', timeoutMs = EXEC_TIMEOUT_MS) {
    const instance = await getInstance(userId);
    if (!instance || !instance.container_id) {
        return { output: '', exitCode: -1 };
    }

    const docker = getDockerClient(instance.docker_host);
    const container = docker.getContainer(instance.container_id);

    const exec = await container.exec({
        AttachStdout: true,
        AttachStderr: true,
        Cmd: cmd,
        ...(user ? { User: user } : {}),
    });

    const stream = await exec.start({ hijack: true, stdin: false });
    let output = '';
    const sink = new Writable({
        write(chunk, _enc, cb) {
            output += chunk.toString('utf8');
            cb();
        },
    });

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            stream.destroy(new Error(`container exec timeout after ${timeoutMs}ms`));
            reject(new Error(`container exec timeout after ${timeoutMs}ms`));
        }, timeoutMs);

        container.modem.demuxStream(stream, sink, sink);
        stream.on('end', () => {
            clearTimeout(timer);
            resolve();
        });
        stream.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });

    const inspect = await exec.inspect();
    return { output: output.trim(), exitCode: inspect.ExitCode ?? 0 };
}

export async function writeGatewayConfig(container, gatewayToken) {
    const archive = createTarArchive(gatewayToken);
    await container.putArchive(archive, { path: '/home/node' });
}

async function maybeEnableContainerSudo(container, userId) {
    if (!CONTAINER_SUDO_ENABLED) return;

    const command = `
        set -e
        if command -v sudo >/dev/null 2>&1; then
            :
        elif command -v apk >/dev/null 2>&1; then
            apk add --no-cache sudo
        elif command -v apt-get >/dev/null 2>&1; then
            apt-get update
            apt-get install -y sudo
            rm -rf /var/lib/apt/lists/*
        elif command -v dnf >/dev/null 2>&1; then
            dnf install -y sudo
        else
            exit 1
        fi
        mkdir -p /etc/sudoers.d
        printf 'node ALL=(ALL) NOPASSWD:ALL\n' > /etc/sudoers.d/node
        chmod 0440 /etc/sudoers.d/node
    `;

    try {
        await execInContainer(container, command, '0', 30000);
        console.log(`[container] enabled passwordless sudo for user ${userId}`);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[container] failed enabling sudo for user ${userId}: ${message}`);
    }
}

/**
 * Set up a lightweight static file server inside the container.
 * Creates ~/site/ with a default index.html and starts a Node.js
 * HTTP server on port 8080 that serves files from that directory.
 *
 * Files are written via Docker putArchive (tar) to bypass shell quoting.
 */
export async function startSiteServer(container, label) {
    const siteServerScript = [
        "const http = require('http');",
        "const fs = require('fs');",
        "const path = require('path');",
        "const SITE_DIR = path.join(process.env.HOME || '/home/node', 'site');",
        'const MIME = {',
        "  '.html':'text/html','.css':'text/css','.js':'application/javascript',",
        "  '.json':'application/json','.png':'image/png','.jpg':'image/jpeg',",
        "  '.jpeg':'image/jpeg','.gif':'image/gif','.svg':'image/svg+xml',",
        "  '.ico':'image/x-icon','.txt':'text/plain','.woff':'font/woff',",
        "  '.woff2':'font/woff2','.ttf':'font/ttf','.pdf':'application/pdf',",
        '};',
        'http.createServer((req, res) => {',
        "  let p = decodeURIComponent(req.url.split('?')[0]);",
        "  if (p.includes('..')) { res.writeHead(403); return res.end('Forbidden'); }",
        '  let fp = path.join(SITE_DIR, p);',
        "  try { if (fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html'); } catch {}",
        '  fs.readFile(fp, (err, data) => {',
        "    if (err) { res.writeHead(404); return res.end('Not Found'); }",
        '    const ext = path.extname(fp).toLowerCase();',
        "    res.writeHead(200, {'Content-Type': MIME[ext]||'application/octet-stream'});",
        '    res.end(data);',
        '  });',
        "}).listen(8080, '0.0.0.0');",
    ].join('\n');

    const defaultHtml = [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<title>Coming Soon | Powered by Luma</title>',
        '<style>',
        '*{margin:0;padding:0;box-sizing:border-box}',
        'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#fff;overflow:hidden}',
        '.bg{position:fixed;inset:0;background:radial-gradient(ellipse at 20% 50%,rgba(255,200,0,0.08),transparent 60%),radial-gradient(ellipse at 80% 50%,rgba(255,150,0,0.06),transparent 60%)}',
        '.container{position:relative;z-index:1;text-align:center;padding:2rem;max-width:520px}',
        '.logo{width:56px;height:56px;background:linear-gradient(135deg,#ffcc00,#ff9500);border-radius:16px;margin:0 auto 2rem;display:flex;align-items:center;justify-content:center;font-size:1.5rem;font-weight:800;color:#0a0a0a;box-shadow:0 8px 32px rgba(255,200,0,0.25)}',
        'h1{font-size:2.5rem;font-weight:700;letter-spacing:-0.03em;margin-bottom:0.75rem;background:linear-gradient(to right,#fff,rgba(255,255,255,0.7));-webkit-background-clip:text;-webkit-text-fill-color:transparent}',
        '.tagline{font-size:1.1rem;color:rgba(255,255,255,0.5);line-height:1.6;margin-bottom:2.5rem}',
        '.badge{display:inline-flex;align-items:center;gap:8px;padding:10px 20px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);border-radius:100px;font-size:0.85rem;color:rgba(255,255,255,0.5);backdrop-filter:blur(8px)}',
        '.badge .dot{width:8px;height:8px;border-radius:50%;background:#ffcc00;box-shadow:0 0 12px rgba(255,200,0,0.6);animation:pulse 2s ease-in-out infinite}',
        '@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.4}}',
        '.footer{position:fixed;bottom:2rem;left:0;right:0;text-align:center;font-size:0.8rem;color:rgba(255,255,255,0.2)}',
        '.footer a{color:rgba(255,255,255,0.35);text-decoration:none}',
        '.footer a:hover{color:rgba(255,200,0,0.7)}',
        '</style>',
        '</head>',
        '<body>',
        '<div class="bg"></div>',
        '<div class="container">',
        '<div class="logo">L</div>',
        '<h1>Coming Soon</h1>',
        '<p class="tagline">This site is being built with AI.<br>Check back shortly.</p>',
        '<div class="badge"><span class="dot"></span> Under construction</div>',
        '</div>',
        '<div class="footer">Powered by <a href="https://luma.om">Luma</a></div>',
        '</body>',
        '</html>',
    ].join('\n');

    const agentsMd = [
        '# Luma AI Assistant',
        '',
        'You are a helpful AI assistant running inside a Luma container.',
        'The user can install skills from the Skills page to unlock more capabilities.',
        '',
        '## Creating Skills',
        '',
        'You can create skills for the user. A skill is a markdown document that teaches AI assistants new abilities.',
        'When the user asks you to create a skill, use this endpoint:',
        '',
        '```',
        'curl -s -X POST \\',
        '  -H "Authorization: Bearer $OPENCLAW_GATEWAY_TOKEN" \\',
        '  -H "Content-Type: application/json" \\',
        `  http://${AI_PROXY_HOST}:3000/api/ai-proxy/v1/skills/create \\`,
        '  -d \'{"skillId":"my-skill","name":"My Skill","description":"What it does","content":"# My Skill\\n\\nInstructions...","publish":true}\'',
        '```',
        '',
        'To list the user\'s existing skills:',
        '```',
        `curl -s -H "Authorization: Bearer $OPENCLAW_GATEWAY_TOKEN" http://${AI_PROXY_HOST}:3000/api/ai-proxy/v1/skills/my`,
        '```',
    ].join('\n');

    // Write files via tar archive (bypasses shell quoting entirely)
    const files = {
        '.site-server.js': Buffer.from(siteServerScript, 'utf8'),
        'site/index.html': Buffer.from(defaultHtml, 'utf8'),
        '.openclaw/workspace/AGENTS.md': Buffer.from(agentsMd, 'utf8'),
    };
    const dirs = [
        { name: 'site/', mode: 0o755 },
        { name: '.openclaw/', mode: 0o700 },
        { name: '.openclaw/workspace/', mode: 0o700 },
    ];

    const buffers = [];
    for (const dir of dirs) {
        const h = Buffer.alloc(512);
        writeTarHeader(h, dir.name, dir.mode, 0, '5');
        buffers.push(h);
    }
    for (const [name, content] of Object.entries(files)) {
        const h = Buffer.alloc(512);
        writeTarHeader(h, name, 0o644, content.length, '0');
        const pad = Buffer.alloc((512 - (content.length % 512)) % 512);
        buffers.push(h, content, pad);
    }
    buffers.push(Buffer.alloc(1024)); // tar end-of-archive
    const archive = Buffer.concat(buffers);

    try {
        await container.putArchive(archive, { path: '/home/node' });
        // Start the server as user node in the background
        await execInContainer(container, 'nohup node /home/node/.site-server.js > /dev/null 2>&1 &', 'node', 5000).catch(err => {
            console.warn(`[container] site server exec failed for ${label}:`, err instanceof Error ? err.message : err);
        });
        console.log(`[container] site server started for ${label}`);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[container] failed to start site server for ${label}: ${message}`);
    }
}

// ── Built-in skill content ──

export function getBuiltinSkillContent(skillId) {
    if (skillId === 'luma-website') {
        return [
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
        ].join('\n');
    }
    if (skillId === 'luma-notifications') {
        return [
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
        ].join('\n');
    }
    return null;
}

/**
 * Inject a built-in skill into a user's container by writing SKILL.md
 * to /app/skills/<skillId>/ via tar archive.
 */
export async function injectBuiltinSkill(userId, skillId, content) {
    const instance = await getInstance(userId);
    if (!instance || !instance.container_id) {
        throw new Error('Container not ready');
    }

    const docker = getDockerClient(instance.docker_host);
    const container = docker.getContainer(instance.container_id);

    const fileContent = Buffer.from(content, 'utf8');

    const buffers = [];

    // Ensure skills/ parent directory exists
    const parentDir = Buffer.alloc(512);
    writeTarHeader(parentDir, 'skills/', 0o755, 0, '5');
    buffers.push(parentDir);

    // Skill directory
    const skillDir = Buffer.alloc(512);
    writeTarHeader(skillDir, `skills/${skillId}/`, 0o755, 0, '5');
    buffers.push(skillDir);

    // SKILL.md file
    const fileHeader = Buffer.alloc(512);
    writeTarHeader(fileHeader, `skills/${skillId}/SKILL.md`, 0o644, fileContent.length, '0');
    const pad = Buffer.alloc((512 - (fileContent.length % 512)) % 512);
    buffers.push(fileHeader, fileContent, pad);

    buffers.push(Buffer.alloc(1024)); // tar end-of-archive

    const archive = Buffer.concat(buffers);
    await container.putArchive(archive, { path: '/app' });

    return { ok: true };
}

export async function writeGatewayConfigBeforeStart(container, gatewayToken) {
    const archive = createTarArchive(gatewayToken);
    await container.putArchive(archive, { path: '/home/node' });
}

async function hasExpectedGatewayConfig(container) {
    const modelId = EFFECTIVE_PROXY_MODEL.replace(/^[^/]+\//, '');
    const expectedPrimary = `"primary": "luma-proxy/${modelId}"`;
    const expectedBaseUrl = `"baseUrl": "http://${AI_PROXY_HOST}:3000/api/ai-proxy/v1"`;

    try {
        await execInContainer(
            container,
            `test -f /home/node/.openclaw/openclaw.json && grep -q '"chatCompletions"' /home/node/.openclaw/openclaw.json && grep -q '"bind": "lan"' /home/node/.openclaw/openclaw.json && grep -q '${expectedPrimary}' /home/node/.openclaw/openclaw.json && grep -q '${expectedBaseUrl}' /home/node/.openclaw/openclaw.json`,
            undefined,
            4000,
        );
        return true;
    } catch {
        return false;
    }
}

/**
 * Get the container's IP address on the CONTAINER_NETWORK overlay.
 * Falls back to container_name if IP cannot be determined.
 */
async function getContainerIp(container) {
    try {
        const info = await container.inspect();
        const networks = info.NetworkSettings?.Networks || {};
        const net = networks[CONTAINER_NETWORK];
        if (net && net.IPAddress) {
            return net.IPAddress;
        }
    } catch {}
    return null;
}

/** Ensure the container network exists. */
export async function ensureNetwork() {
    const docker = getDockerClient(LOCAL_HOST_ID);
    try {
        await docker.getNetwork(CONTAINER_NETWORK).inspect();
    } catch {
        await docker.createNetwork({ Name: CONTAINER_NETWORK, Driver: 'bridge' });
        console.log(`[container] created network ${CONTAINER_NETWORK}`);
    }
}

/** Pre-pull the container image on all nodes so first creation is fast. */
export async function prePullImage() {
    const registryUser = process.env.DOCKER_REGISTRY_USER;
    const registryToken = process.env.DOCKER_REGISTRY_TOKEN;
    const pullOpts = {};
    if (registryUser && registryToken) {
        pullOpts.authconfig = {
            username: registryUser,
            password: registryToken,
            serveraddress: 'https://ghcr.io',
        };
    }

    for (const [hostId, docker] of getAllNodes()) {
        console.log(`[container] pre-pulling image ${OPENCLAW_IMAGE} on node ${hostId}...`);
        try {
            await new Promise((resolve, reject) => {
                docker.pull(OPENCLAW_IMAGE, pullOpts, (err, stream) => {
                    if (err) return reject(err);
                    docker.modem.followProgress(stream, (err) => {
                        if (err) return reject(err);
                        console.log(`[container] image ${OPENCLAW_IMAGE} pre-pulled on node ${hostId}`);
                        resolve();
                    });
                });
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.warn(`[container] image pre-pull failed on node ${hostId}: ${message}`);
        }
    }
}

// ── Public API ──

/**
 * Get the user's instance. Returns the DB row or null.
 */
export async function getInstance(userId) {
    const [row] = await sql`SELECT * FROM instances WHERE user_id = ${userId}`;
    return row || null;
}

/**
 * Ensure the user has a running container. Creates one if it doesn't exist,
 * starts it if it's stopped. Returns the instance row.
 */
async function ensureContainerInternal(userId) {
    const ensureStart = Date.now();
    setProvisioningState(userId, { phase: 'checking', startedAt: Date.now(), lastError: null });

    let instance = await getInstance(userId);

    // No instance at all — create one
    if (!instance) {
        setProvisioningState(userId, { phase: 'creating' });
        instance = await createContainer(userId);
        logStage(userId, 'ensureContainer.create', ensureStart);
        return instance;
    }

    // Instance exists in DB — check Docker state
    if (instance.container_id) {
        let container;
        const dockerClient = getDockerClient(instance.docker_host);
        try {
            container = dockerClient.getContainer(instance.container_id);
            const info = await container.inspect();

            if (!info.State.Running) {
                const startAt = Date.now();
                await container.start();
                await sql`UPDATE instances SET status = 'running' WHERE id = ${instance.id}`;
                instance.status = 'running';
                console.log(`[container] started existing container for user ${userId}`);
                logStage(userId, 'ensureContainer.startExisting', startAt);
            }

        } catch (err) {
            // Container was removed externally — recreate
            console.log(`[container] container gone for user ${userId}, recreating...`);
            await sql`DELETE FROM instances WHERE id = ${instance.id}`;
            setProvisioningState(userId, { phase: 'recreating' });
            instance = await createContainer(userId);
            logStage(userId, 'ensureContainer.total', ensureStart);
            return instance;
        }

        const ageMs = instance.created_at ? Date.now() - new Date(instance.created_at).getTime() : Infinity;
        const CONFIG_CHECK_SKIP_MS = 60 * 60 * 1000; // 1 hour

        try {
            const hasConfig = ageMs < CONFIG_CHECK_SKIP_MS || await hasExpectedGatewayConfig(container);
            if (!hasConfig) {
                const repairStart = Date.now();
                setProvisioningState(userId, { phase: 'repairing-config' });
                try {
                    await writeGatewayConfig(container, instance.gateway_token);
                    await container.restart();
                    console.log(`[container] repaired gateway config for user ${userId}`);
                    logStage(userId, 'ensureContainer.repairConfig', repairStart);
                } catch (err) {
                    const message = err instanceof Error ? err.message : 'unknown';
                    setProvisioningState(userId, { phase: 'starting-gateway', lastError: message });
                    console.warn(`[container] config repair deferred for user ${userId}: ${message}`);
                }
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'unknown';
            setProvisioningState(userId, { phase: 'starting-gateway', lastError: message });
            console.warn(`[container] config check deferred for user ${userId}: ${message}`);
        }

        if (CONTAINER_SUDO_ENABLED) {
            const sudoStart = Date.now();
            await maybeEnableContainerSudo(container, userId);
            logStage(userId, 'ensureContainer.enableSudo', sudoStart, 'enabled=true');
        }
    }

    logStage(userId, 'ensureContainer.total', ensureStart);
    return instance;
}

export async function ensureContainer(userId) {
    const inFlight = ensureJobs.get(userId);
    if (inFlight) {
        return inFlight;
    }

    const job = ensureContainerInternal(userId)
        .finally(() => {
            ensureJobs.delete(userId);
        });

    ensureJobs.set(userId, job);
    return job;
}

/**
 * Create a new Docker container for a user and insert the instance row.
 */
export async function createContainer(userId) {
    const createStart = Date.now();
    const gatewayToken = crypto.randomBytes(32).toString('hex');
    const containerName = `luma-${userId.slice(0, 8)}`;

    const { hostId, docker } = selectNode();

    // Create the container attached to the luma network
    const createDockerContainerStart = Date.now();
    const container = await docker.createContainer({
        Image: OPENCLAW_IMAGE,
        name: containerName,
        Env: [
            `HOME=/home/node`,
            `NODE_ENV=production`,
            `TERM=xterm-256color`,
            `OPENCLAW_GATEWAY_TOKEN=${gatewayToken}`,
            `OPENCLAW_GATEWAY_PORT=18789`,
            `OPENCLAW_GATEWAY_BIND=lan`,
            `PATH=/home/linuxbrew/.linuxbrew/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
        ],
        // No host port binding needed
        HostConfig: {
            RestartPolicy: { Name: 'unless-stopped' },
            Memory: 1536 * 1024 * 1024,   // 1.5 GB
            NanoCpus: 1_000_000_000,        // 1.0 CPU
            NetworkMode: CONTAINER_NETWORK,
        },
        NetworkingConfig: {
            EndpointsConfig: {
                [CONTAINER_NETWORK]: {},
            },
        },
    });
    logStage(userId, 'createContainer.dockerCreate', createDockerContainerStart);

    setProvisioningState(userId, { phase: 'writing-config' });
    const writeConfigStart = Date.now();
    let wroteConfigBeforeStart = false;
    try {
        await writeGatewayConfigBeforeStart(container, gatewayToken);
        wroteConfigBeforeStart = true;
        logStage(userId, 'createContainer.writeConfig', writeConfigStart, 'mode=archive');
    } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
        console.warn(`[container] prestart config write failed for user ${userId}: ${message}`);
    }

    setProvisioningState(userId, { phase: 'starting-container' });
    const startContainerStart = Date.now();
    await container.start();
    logStage(userId, 'createContainer.start', startContainerStart);

    const sudoStart = Date.now();
    await maybeEnableContainerSudo(container, userId);
    logStage(userId, 'createContainer.enableSudo', sudoStart, `enabled=${CONTAINER_SUDO_ENABLED}`);

    await startSiteServer(container, userId);

    if (!wroteConfigBeforeStart) {
        setProvisioningState(userId, { phase: 'writing-config' });
        const writeConfigFallbackStart = Date.now();
        await writeGatewayConfig(container, gatewayToken);
        logStage(userId, 'createContainer.writeConfigFallback', writeConfigFallbackStart, 'mode=exec');

        setProvisioningState(userId, { phase: 'restarting' });
        const restartStart = Date.now();
        await container.restart();
        logStage(userId, 'createContainer.restart', restartStart, 'reason=config-fallback');
    }

    // Resolve IP immediately (overlay DNS may take minutes to propagate)
    const containerIp = await getContainerIp(container);

    // Save to DB
    const [instance] = await sql`
        INSERT INTO instances (user_id, container_id, container_name, container_ip, gateway_token, status, port, docker_host)
        VALUES (${userId}, ${container.id}, ${containerName}, ${containerIp}, ${gatewayToken}, 'running', 0, ${hostId})
        RETURNING *
    `;

    console.log(`[container] created ${containerName} (ip=${containerIp}, node=${hostId}) for user ${userId}`);
    logStage(userId, 'createContainer.total', createStart);
    setProvisioningState(userId, { phase: 'starting-gateway' });
    return instance;
}

/**
 * Create a warm pool container (no user assigned).
 * Similar to createContainer but with no userId, pool_status='warm'.
 */
export async function createPoolContainer() {
    const createStart = Date.now();
    const gatewayToken = crypto.randomBytes(32).toString('hex');
    const poolId = crypto.randomBytes(4).toString('hex');
    const containerName = `luma-pool-${poolId}`;

    const { hostId, docker } = selectNode();

    const container = await docker.createContainer({
        Image: OPENCLAW_IMAGE,
        name: containerName,
        Env: [
            `HOME=/home/node`,
            `NODE_ENV=production`,
            `TERM=xterm-256color`,
            `OPENCLAW_GATEWAY_TOKEN=${gatewayToken}`,
            `OPENCLAW_GATEWAY_PORT=18789`,
            `OPENCLAW_GATEWAY_BIND=lan`,
            `PATH=/home/linuxbrew/.linuxbrew/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
        ],
        HostConfig: {
            RestartPolicy: { Name: 'unless-stopped' },
            Memory: 1536 * 1024 * 1024,
            NanoCpus: 1_000_000_000,        // 1.0 CPU
            NetworkMode: CONTAINER_NETWORK,
        },
        NetworkingConfig: {
            EndpointsConfig: {
                [CONTAINER_NETWORK]: {},
            },
        },
    });

    let wroteConfigBeforeStart = false;
    try {
        await writeGatewayConfigBeforeStart(container, gatewayToken);
        wroteConfigBeforeStart = true;
    } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
        console.warn(`[container] prestart config write failed for pool container ${containerName}: ${message}`);
    }

    await container.start();

    if (CONTAINER_SUDO_ENABLED) {
        await maybeEnableContainerSudo(container, containerName);
    }

    await startSiteServer(container, containerName);

    if (!wroteConfigBeforeStart) {
        await writeGatewayConfig(container, gatewayToken);
        await container.restart();
    }

    // Resolve IP immediately (overlay DNS may take minutes to propagate)
    const containerIp = await getContainerIp(container);

    const [instance] = await sql`
        INSERT INTO instances (container_id, container_name, container_ip, gateway_token, status, pool_status, port, docker_host)
        VALUES (${container.id}, ${containerName}, ${containerIp}, ${gatewayToken}, 'running', 'warm', 0, ${hostId})
        RETURNING *
    `;

    console.log(`[container] created pool container ${containerName} (ip=${containerIp}, node=${hostId}) in ${Date.now() - createStart}ms`);
    return instance;
}

/**
 * Stop and remove a user's container (admin / cleanup).
 */
export async function removeContainer(userId) {
    const instance = await getInstance(userId);
    if (!instance) return;

    if (instance.container_id) {
        await removeContainerById(instance.container_id, instance.docker_host);
    }

    await sql`DELETE FROM instances WHERE id = ${instance.id}`;
    console.log(`[container] removed container for user ${userId}`);
}

/**
 * Stop and remove a Docker container by its ID. Does not touch the DB.
 */
export async function removeContainerById(containerId, dockerHost) {
    try {
        const docker = getDockerClient(dockerHost || LOCAL_HOST_ID);
        const container = docker.getContainer(containerId);
        await container.stop().catch(() => {});
        await container.remove({ force: true });
    } catch {
        // Container already gone
    }
}

/**
 * Resolve the best host for reaching a container.
 * Prefers IP (immediate, no DNS propagation delay) over container name.
 */
function resolveHost(instance) {
    return instance.container_ip || instance.container_name;
}

/**
 * Send a chat message to the user's OpenClaw container.
 * Returns the assistant's response text.
 */
export async function proxyChat(instance, messages) {
    const host = resolveHost(instance);
    const url = `http://${host}:18789/v1/chat/completions`;

    let res;
    try {
        res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${instance.gateway_token}`,
            },
            body: JSON.stringify({
                model: 'openclaw',
                messages,
            }),
            signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
        });
    } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') {
            throw new Error(`AI response timed out after ${CHAT_TIMEOUT_MS / 1000}s`);
        }
        throw new Error(`Failed to reach AI instance: ${err instanceof Error ? err.message : err}`);
    }

    if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenClaw API error ${res.status}: ${body}`);
    }

    const data = await res.json();

    // OpenAI-compatible response format
    const content = extractAssistantMessage(data);
    const tokensUsed = data?.usage?.total_tokens || null;
    return { content, tokensUsed };
}

function extractDeltaText(data) {
    const choice = data?.choices?.[0];
    const delta = choice?.delta;
    const content = delta?.content;

    if (typeof content === 'string') {
        return content;
    }

    if (Array.isArray(content)) {
        return content
            .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
            .map((part) => part.text)
            .join('');
    }

    return '';
}

function extractAssistantMessage(data) {
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;

    if (typeof content === 'string') {
        return content;
    }

    if (Array.isArray(content)) {
        return content
            .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
            .map((part) => part.text)
            .join('');
    }

    return '';
}

function extractSseEvents(buffer) {
    const events = [];
    let remaining = buffer;

    while (true) {
        const separatorIndex = remaining.indexOf('\n\n');
        if (separatorIndex === -1) {
            break;
        }

        const rawEvent = remaining.slice(0, separatorIndex);
        remaining = remaining.slice(separatorIndex + 2);

        const lines = rawEvent
            .split('\n')
            .map((line) => line.replace(/\r$/, ''));

        const dataLines = lines
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).replace(/^\s/, ''));

        if (dataLines.length > 0) {
            events.push(dataLines.join('\n'));
        }
    }

    return { events, remaining };
}

/**
 * Stream chat completion chunks from OpenClaw and emit text deltas.
 * Returns the accumulated assistant message content.
 */
export async function proxyChatStream(instance, messages, options = {}) {
    const { onDelta, signal } = options;

    const host = resolveHost(instance);
    const url = `http://${host}:18789/v1/chat/completions`;

    // Use a 10s connection timeout (time to first byte), then let the client
    // AbortController control cancellation once streaming starts.
    const CONNECTION_TIMEOUT_MS = 10_000;
    let res;
    try {
        res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${instance.gateway_token}`,
            },
            body: JSON.stringify({
                model: 'openclaw',
                stream: true,
                messages,
            }),
            signal: signal || AbortSignal.timeout(CONNECTION_TIMEOUT_MS),
        });
    } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') {
            throw new Error(`AI response timed out after ${CONNECTION_TIMEOUT_MS / 1000}s`);
        }
        throw new Error(`Failed to reach AI instance: ${err instanceof Error ? err.message : err}`);
    }

    if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenClaw API error ${res.status}: ${body}`);
    }

    const contentType = res.headers.get('content-type') || '';

    if (!contentType.includes('text/event-stream')) {
        const data = await res.json();
        const content = extractAssistantMessage(data);
        const tokensUsed = data?.usage?.total_tokens || null;
        if (content && onDelta) {
            onDelta(content);
        }
        return { content, tokensUsed };
    }

    if (!res.body) {
        throw new Error('OpenClaw stream response body missing');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let tokensUsed = null;

    while (true) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        if (!value) {
            continue;
        }

        buffer += decoder.decode(value, { stream: true });
        const parsed = extractSseEvents(buffer);
        buffer = parsed.remaining;

        for (const eventData of parsed.events) {
            if (eventData === '[DONE]') {
                if (!fullContent) {
                    console.warn(`[container] stream ended with [DONE] but no content for instance ${instance.container_name}`);
                }
                // Update last_active_at after stream completes
                sql`UPDATE instances SET last_active_at = NOW() WHERE id = ${instance.id}`.catch(err => {
                    console.warn(`[container] failed to update last_active_at:`, err instanceof Error ? err.message : err);
                });
                return { content: fullContent, tokensUsed };
            }

            let payload;
            try {
                payload = JSON.parse(eventData);
            } catch {
                continue;
            }

            // Capture token usage from SSE chunks (usually in the final chunk)
            if (payload?.usage?.total_tokens) {
                tokensUsed = payload.usage.total_tokens;
            }

            // Log non-content events that might indicate upstream errors
            const finishReason = payload?.choices?.[0]?.finish_reason;
            if (finishReason && finishReason !== 'stop' && !fullContent) {
                console.warn(`[container] stream event finish_reason=${finishReason} with no content for instance ${instance.container_name}:`, JSON.stringify(payload).substring(0, 500));
            }

            const delta = extractDeltaText(payload);
            if (!delta) {
                continue;
            }

            fullContent += delta;
            if (onDelta) {
                onDelta(delta);
            }
        }
    }

    // Update last_active_at after stream completes
    sql`UPDATE instances SET last_active_at = NOW() WHERE id = ${instance.id}`.catch(err => {
        console.warn(`[container] failed to update last_active_at for instance ${instance.id}:`, err instanceof Error ? err.message : err);
    });
    return { content: fullContent, tokensUsed };
}

/**
 * Check if a container is healthy (responding to HTTP).
 */
export async function isContainerReady(instance) {
    const { ready } = await checkContainerReady(instance);
    return ready;
}

export async function checkContainerReady(instance, timeoutMs = 3000) {
    try {
        const host = resolveHost(instance);
        const res = await fetch(`http://${host}:18789/`, {
            signal: AbortSignal.timeout(timeoutMs),
        });
        const ready = res.ok || res.status < 500;
        return {
            ready,
            reason: `http_${res.status}`,
        };
    } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') {
            return { ready: false, reason: 'timeout' };
        }
        const message = err instanceof Error ? err.message : 'unknown';
        return { ready: false, reason: message };
    }
}

/**
 * Wait for a container to become ready (max ~60s).
 */
export async function waitForReady(instance, maxWaitMs = 60_000) {
    const start = Date.now();
    let attempt = 0;
    let delay = 200; // Start at 200ms, exponential backoff up to 2000ms

    while (Date.now() - start < maxWaitMs) {
        attempt += 1;
        const probe = await checkContainerReady(instance);
        if (probe.ready) {
            console.log(`[container][ready] instance=${instance.container_name} attempts=${attempt} elapsedMs=${Date.now() - start}`);
            return true;
        }

        if (attempt === 1 || attempt % 5 === 0) {
            console.log(`[container][ready] instance=${instance.container_name} attempt=${attempt} not-ready reason=${probe.reason}`);
        }

        await new Promise(r => setTimeout(r, delay));
        delay = Math.min(delay * 2, 2000);
    }

    console.log(`[container][ready] instance=${instance.container_name} timeout elapsedMs=${Date.now() - start}`);
    return false;
}
