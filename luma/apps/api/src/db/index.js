import postgres from 'postgres';

const sql = postgres(process.env.DATABASE_URL);

export async function initDB() {
    // ── Users ──
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email TEXT UNIQUE NOT NULL,
            name TEXT,
            google_id TEXT UNIQUE,
            avatar_url TEXT,
            credits DECIMAL(10,4) DEFAULT 1.00,
            is_admin BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )
    `;

    // ── Sessions ──
    await sql`
        CREATE TABLE IF NOT EXISTS sessions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            token TEXT UNIQUE NOT NULL,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )
    `;

    // ── Instances (one per user — UNIQUE on user_id) ──
    await sql`
        CREATE TABLE IF NOT EXISTS instances (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            container_id TEXT,
            container_name TEXT,
            gateway_token TEXT,
            status TEXT DEFAULT 'pending',
            port INTEGER,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )
    `;

    // ── Credit transactions ──
    await sql`
        CREATE TABLE IF NOT EXISTS credit_transactions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            amount DECIMAL(10,4) NOT NULL,
            balance_after DECIMAL(10,4) NOT NULL,
            description TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )
    `;

    // ── Pool migration: add warm-pool columns & indexes ──
    await sql`ALTER TABLE instances ALTER COLUMN user_id DROP NOT NULL`;
    await sql`ALTER TABLE instances DROP CONSTRAINT IF EXISTS instances_user_id_key`;

    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS pool_status TEXT DEFAULT 'claimed'`;
    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NOW()`;
    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS last_health_check_at TIMESTAMPTZ`;
    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ`;

    // Mark existing instances as claimed
    await sql`UPDATE instances SET pool_status = 'claimed' WHERE user_id IS NOT NULL AND pool_status IS NULL`;

    // Partial unique: one running instance per user (pool entries have NULL user_id)
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS instances_user_id_unique ON instances (user_id) WHERE user_id IS NOT NULL`;

    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS container_ip TEXT`;
    await sql`ALTER TABLE instances ADD COLUMN IF NOT EXISTS docker_host TEXT DEFAULT 'local'`;

    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_subscribed BOOLEAN DEFAULT FALSE`;

    // ── Subdomain hosting ──
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS subdomain TEXT`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS users_subdomain_unique ON users (subdomain) WHERE subdomain IS NOT NULL`;

    // Fast gateway token auth lookups for /api/ai-proxy requests.
    // Without this, every AI proxy call can devolve into a full table scan.
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS instances_gateway_token_unique ON instances (gateway_token) WHERE gateway_token IS NOT NULL`;

    // Fast pool claim lookups
    await sql`CREATE INDEX IF NOT EXISTS idx_instances_pool_warm ON instances (pool_status, created_at) WHERE pool_status = 'warm' AND user_id IS NULL`;

    // Idle container reaping
    await sql`CREATE INDEX IF NOT EXISTS idx_instances_last_active ON instances (last_active_at) WHERE user_id IS NOT NULL`;

    // ── Token-based credits migration: DECIMAL → INTEGER ──
    // Only runs once — checks if the column is still numeric/decimal type
    const [creditsCol] = await sql`
        SELECT data_type FROM information_schema.columns
        WHERE table_name = 'users' AND column_name = 'credits'
    `;
    if (creditsCol && creditsCol.data_type === 'numeric') {
        console.log('[db] migrating credits from DECIMAL to INTEGER (token-based)...');
        await sql`ALTER TABLE users ALTER COLUMN credits TYPE INTEGER USING 5000`;
        await sql`ALTER TABLE users ALTER COLUMN credits SET DEFAULT 5000`;
        await sql`ALTER TABLE credit_transactions ALTER COLUMN amount TYPE INTEGER USING CEIL(amount)::INTEGER`;
        await sql`ALTER TABLE credit_transactions ALTER COLUMN balance_after TYPE INTEGER USING CEIL(balance_after)::INTEGER`;
        console.log('[db] credits migration complete — all users reset to 5000 tokens');
    }

    // ── Settings (key-value store) ──
    await sql`
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value JSONB NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )
    `;

    // ── Pending responses (stream recovery on disconnect) ──
    await sql`
        CREATE TABLE IF NOT EXISTS pending_responses (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'streaming',
            user_message TEXT NOT NULL DEFAULT '',
            assistant_content TEXT NOT NULL DEFAULT '',
            tokens_used INTEGER,
            credits_after INTEGER,
            error TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            completed_at TIMESTAMPTZ
        )
    `;
    await sql`
        CREATE INDEX IF NOT EXISTS idx_pending_responses_user
            ON pending_responses (user_id, status)
            WHERE status IN ('streaming', 'completed')
    `;

    // ── Community skills ──
    await sql`
        CREATE TABLE IF NOT EXISTS community_skills (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            creator_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            skill_id TEXT NOT NULL,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            is_published BOOLEAN DEFAULT FALSE,
            install_count INTEGER DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(creator_id, skill_id)
        )
    `;
    await sql`
        CREATE INDEX IF NOT EXISTS idx_community_skills_published
            ON community_skills (is_published, install_count DESC) WHERE is_published = TRUE
    `;
    await sql`
        CREATE INDEX IF NOT EXISTS idx_community_skills_creator
            ON community_skills (creator_id)
    `;

    // Clean up expired sessions
    await sql`DELETE FROM sessions WHERE expires_at < NOW()`;

    console.log('[db] schema ready');
}

export default sql;
