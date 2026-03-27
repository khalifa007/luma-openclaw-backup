import sql from '../db/index.js';
import { execInUserContainer, execInUserContainerArray, getInstance, injectBuiltinSkill, getBuiltinSkillContent } from '../services/container.js';

const SKILL_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
const RESERVED_PREFIX = 'luma-';
const MAX_CONTENT_LENGTH = 50_000;
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 500;

const CATALOG = [
    { id: 'luma-website', name: 'Website Publishing', description: 'Build and publish websites to your personal Luma subdomain. Write files to ~/site/ and they go live instantly.', category: 'luma', builtIn: true, icon: 'globe' },
    { id: 'luma-notifications', name: 'Notifications', description: 'Send WhatsApp & Telegram notifications via CallMeBot. Get alerts for deployments, long tasks, and more.', category: 'luma', builtIn: true, icon: 'bell' },
    { id: 'agent-browser', name: 'Browser Agent', description: 'Browse the web, take screenshots, and interact with pages autonomously.', category: 'automation', downloads: 11800, icon: 'globe' },
    { id: 'summarize', name: 'Summarize', description: 'Summarize documents, articles, and long text into concise bullet points.', category: 'productivity', downloads: 10900, icon: 'file-text' },
    { id: 'github', name: 'GitHub', description: 'Manage repositories, issues, pull requests, and code reviews.', category: 'development', downloads: 10600, icon: 'code' },
    { id: 'weather', name: 'Weather', description: 'Get current weather and forecasts for any location worldwide.', category: 'utilities', downloads: 9000, icon: 'cloud' },
    { id: 'humanize-ai-text', name: 'Humanize Text', description: 'Rewrite AI-generated text to sound more natural and human.', category: 'writing', downloads: 8700, icon: 'pen' },
    { id: 'tavily-web-search', name: 'Web Search', description: 'Search the web using Tavily API for real-time information retrieval.', category: 'search', downloads: 8100, note: 'Requires API key', icon: 'search' },
    { id: 'find-skills', name: 'Find Skills', description: 'Discover and search for new skills from the ClewHub registry.', category: 'utilities', downloads: 7000, icon: 'compass' },
    { id: 'nano-banana-pro', name: 'Document Analysis', description: 'Extract and analyze text from PDFs, images, and scanned documents.', category: 'productivity', downloads: 5700, icon: 'scan' },
    { id: 'tmux', name: 'Terminal Sessions', description: 'Manage persistent terminal sessions with tmux multiplexer.', category: 'development', icon: 'terminal' },
    { id: 'web-search-plus', name: 'Web Search Plus', description: 'Advanced web search with multiple providers and result aggregation.', category: 'search', note: 'Requires API keys', icon: 'search' },
];

// Per-user cache: userId → { skills: string[], expiry: number }
const installedCache = new Map();
const CACHE_TTL_MS = 30_000;

async function getInstalledSkills(userId) {
    const cached = installedCache.get(userId);
    if (cached && cached.expiry > Date.now()) {
        return cached.skills;
    }

    const instance = await getInstance(userId);
    if (!instance || !instance.container_id) {
        return null; // container not ready
    }

    try {
        const { output, exitCode } = await execInUserContainer(
            userId,
            'ls /app/skills/ 2>/dev/null',
            'node',
            5000,
        );
        const skills = exitCode === 0
            ? output.split('\n').map(s => s.trim()).filter(Boolean)
            : [];
        installedCache.set(userId, { skills, expiry: Date.now() + CACHE_TTL_MS });
        return skills;
    } catch {
        return [];
    }
}

function invalidateCache(userId) {
    installedCache.delete(userId);
}

function namespacedId(communitySkill) {
    return `cs-${communitySkill.id.slice(0, 8)}-${communitySkill.skill_id}`;
}

// Max skill_id length for community skills so namespaced ID (cs-XXXXXXXX-<id>) fits SKILL_NAME_RE's 64-char limit
const MAX_SKILL_ID_LENGTH = 52;

function validateSkillPayload({ skillId, name, description, content }) {
    if (!skillId || typeof skillId !== 'string') return 'Missing skillId';
    if (!SKILL_NAME_RE.test(skillId)) return 'Invalid skillId format. Use lowercase letters, numbers, and hyphens.';
    if (skillId.startsWith(RESERVED_PREFIX)) return 'Skill IDs starting with "luma-" are reserved.';
    if (skillId.length > MAX_SKILL_ID_LENGTH) return `Skill ID must be ${MAX_SKILL_ID_LENGTH} characters or less`;
    if (!name || typeof name !== 'string') return 'Missing name';
    if (name.length > MAX_NAME_LENGTH) return `Name must be ${MAX_NAME_LENGTH} characters or less`;
    if (typeof description === 'string' && description.length > MAX_DESCRIPTION_LENGTH) return `Description must be ${MAX_DESCRIPTION_LENGTH} characters or less`;
    if (typeof content === 'string' && content.length > MAX_CONTENT_LENGTH) return `Content must be ${MAX_CONTENT_LENGTH} characters or less`;
    return null;
}

export default async function skillsRoutes(app) {
    // GET /api/skills/catalog
    app.get('/api/skills/catalog', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const installed = await getInstalledSkills(request.user.id);
        const containerReady = installed !== null;
        const installedSet = new Set(installed || []);

        const catalog = CATALOG.map(skill => ({
            ...skill,
            installed: installedSet.has(skill.id),
        }));

        return { catalog, containerReady };
    });

    // GET /api/skills/installed
    app.get('/api/skills/installed', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const installed = await getInstalledSkills(request.user.id);
        if (installed === null) {
            return reply.status(503).send({ error: 'Container not ready', retryAfter: 5 });
        }

        return { skills: installed };
    });

    // POST /api/skills/install
    app.post('/api/skills/install', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { skill } = request.body || {};
        if (!skill || typeof skill !== 'string') {
            return reply.status(400).send({ error: 'Missing skill name' });
        }
        if (!SKILL_NAME_RE.test(skill)) {
            return reply.status(400).send({ error: 'Invalid skill name' });
        }

        const instance = await getInstance(request.user.id);
        if (!instance || !instance.container_id) {
            return reply.status(503).send({ error: 'Container not ready', retryAfter: 5 });
        }

        // Built-in skills: inject via tar archive instead of clawhub
        const catalogEntry = CATALOG.find(s => s.id === skill);
        if (catalogEntry && catalogEntry.builtIn) {
            const content = getBuiltinSkillContent(skill);
            if (!content) {
                return reply.status(500).send({ ok: false, skill, error: 'Built-in skill content not found' });
            }
            try {
                await injectBuiltinSkill(request.user.id, skill, content);
                invalidateCache(request.user.id);
                return { ok: true, skill, output: 'Built-in skill installed' };
            } catch (err) {
                const message = err instanceof Error ? err.message : 'Install failed';
                return reply.status(500).send({ ok: false, skill, output: message, error: message });
            }
        }

        try {
            const { output, exitCode } = await execInUserContainerArray(
                request.user.id,
                ['npx', '--yes', 'clawhub@latest', 'install', '--force', skill],
                'node',
                60_000,
            );
            invalidateCache(request.user.id);

            if (exitCode !== null && exitCode !== 0) {
                return reply.status(422).send({ ok: false, skill, output, error: `Install failed (exit ${exitCode})` });
            }

            return { ok: true, skill, output };
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Install failed';
            return reply.status(500).send({ ok: false, skill, output: message, error: message });
        }
    });

    // POST /api/skills/uninstall
    app.post('/api/skills/uninstall', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { skill } = request.body || {};
        if (!skill || typeof skill !== 'string') {
            return reply.status(400).send({ error: 'Missing skill name' });
        }
        if (!SKILL_NAME_RE.test(skill)) {
            return reply.status(400).send({ error: 'Invalid skill name' });
        }

        const instance = await getInstance(request.user.id);
        if (!instance || !instance.container_id) {
            return reply.status(503).send({ error: 'Container not ready', retryAfter: 5 });
        }

        try {
            const { output, exitCode } = await execInUserContainerArray(
                request.user.id,
                ['rm', '-rf', `/app/skills/${skill}`],
                'node',
                15_000,
            );
            invalidateCache(request.user.id);

            if (exitCode !== 0) {
                return reply.status(422).send({ ok: false, skill, output, error: `Uninstall failed (exit ${exitCode})` });
            }

            return { ok: true, skill };
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Uninstall failed';
            return reply.status(500).send({ ok: false, skill, output: message, error: message });
        }
    });

    // ── Community Skills ──

    // GET /api/skills/community — list published community skills
    app.get('/api/skills/community', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const rows = await sql`
            SELECT cs.id, cs.skill_id, cs.name, cs.description, cs.install_count,
                   cs.created_at, cs.updated_at,
                   u.name AS creator_name, u.avatar_url AS creator_avatar
            FROM community_skills cs
            JOIN users u ON u.id = cs.creator_id
            WHERE cs.is_published = TRUE
            ORDER BY cs.install_count DESC, cs.created_at DESC
        `;

        const installed = await getInstalledSkills(request.user.id);
        const containerReady = installed !== null;
        const installedSet = new Set(installed || []);

        const skills = rows.map(r => ({
            id: r.id,
            skillId: r.skill_id,
            name: r.name,
            description: r.description,
            installCount: r.install_count,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
            creator: { name: r.creator_name, avatar: r.creator_avatar },
            installed: installedSet.has(namespacedId(r)),
        }));

        return { skills, containerReady };
    });

    // GET /api/skills/my-skills — list current user's own skills
    app.get('/api/skills/my-skills', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const rows = await sql`
            SELECT id, skill_id, name, description, content, is_published, install_count, created_at, updated_at
            FROM community_skills
            WHERE creator_id = ${request.user.id}
            ORDER BY created_at DESC
        `;

        return { skills: rows };
    });

    // POST /api/skills/create — create a new community skill
    app.post('/api/skills/create', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { skillId, name, description = '', content = '', publish } = request.body || {};
        const err = validateSkillPayload({ skillId, name, description, content });
        if (err) return reply.status(400).send({ error: err });

        const isPublished = publish === true;

        try {
            const [row] = await sql`
                INSERT INTO community_skills (creator_id, skill_id, name, description, content, is_published)
                VALUES (${request.user.id}, ${skillId}, ${name}, ${description}, ${content}, ${isPublished})
                RETURNING id, skill_id, name, is_published
            `;
            return { ok: true, skill: row };
        } catch (e) {
            if (e && e.code === '23505') {
                return reply.status(409).send({ error: 'You already have a skill with this ID' });
            }
            throw e;
        }
    });

    // PUT /api/skills/community/:id — update own skill
    app.put('/api/skills/community/:id', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { id } = request.params;
        const { name, description, content, is_published } = request.body || {};

        const [existing] = await sql`
            SELECT id, creator_id FROM community_skills WHERE id = ${id}
        `;
        if (!existing) return reply.status(404).send({ error: 'Skill not found' });
        if (existing.creator_id !== request.user.id) return reply.status(403).send({ error: 'Not your skill' });

        if (name !== undefined && (typeof name !== 'string' || name.length > MAX_NAME_LENGTH)) {
            return reply.status(400).send({ error: `Name must be ${MAX_NAME_LENGTH} characters or less` });
        }
        if (description !== undefined && (typeof description !== 'string' || description.length > MAX_DESCRIPTION_LENGTH)) {
            return reply.status(400).send({ error: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or less` });
        }
        if (content !== undefined && (typeof content !== 'string' || content.length > MAX_CONTENT_LENGTH)) {
            return reply.status(400).send({ error: `Content must be ${MAX_CONTENT_LENGTH} characters or less` });
        }

        const [updated] = await sql`
            UPDATE community_skills SET
                name = COALESCE(${name ?? null}, name),
                description = COALESCE(${description ?? null}, description),
                content = COALESCE(${content ?? null}, content),
                is_published = COALESCE(${is_published ?? null}, is_published),
                updated_at = NOW()
            WHERE id = ${id}
            RETURNING id, skill_id, name, description, content, is_published, install_count, created_at, updated_at
        `;

        return { ok: true, skill: updated };
    });

    // DELETE /api/skills/community/:id — delete own skill
    app.delete('/api/skills/community/:id', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { id } = request.params;

        const [existing] = await sql`
            SELECT id, creator_id FROM community_skills WHERE id = ${id}
        `;
        if (!existing) return reply.status(404).send({ error: 'Skill not found' });
        if (existing.creator_id !== request.user.id) return reply.status(403).send({ error: 'Not your skill' });

        await sql`DELETE FROM community_skills WHERE id = ${id}`;
        return { ok: true };
    });

    // POST /api/skills/install-community — install a published community skill
    app.post('/api/skills/install-community', async (request, reply) => {
        if (!request.user) return reply.status(401).send({ error: 'Not authenticated' });

        const { id } = request.body || {};
        if (!id || typeof id !== 'string') {
            return reply.status(400).send({ error: 'Missing skill id' });
        }

        const [skill] = await sql`
            SELECT id, skill_id, content FROM community_skills
            WHERE id = ${id} AND is_published = TRUE
        `;
        if (!skill) return reply.status(404).send({ error: 'Published skill not found' });
        if (!skill.content) return reply.status(400).send({ error: 'Skill has no content' });

        const nsId = namespacedId(skill);

        try {
            await injectBuiltinSkill(request.user.id, nsId, skill.content);
            invalidateCache(request.user.id);

            // Fire-and-forget install count increment
            sql`UPDATE community_skills SET install_count = install_count + 1 WHERE id = ${id}`.catch(() => {});

            return { ok: true, skill: nsId };
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Install failed';
            return reply.status(500).send({ ok: false, error: message });
        }
    });
}
