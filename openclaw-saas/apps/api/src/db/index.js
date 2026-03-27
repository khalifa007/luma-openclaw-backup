import postgres from 'postgres';
import dotenv from 'dotenv';

dotenv.config();

// Validate required secrets at startup
if (!process.env.DATABASE_PASSWORD) {
  throw new Error('DATABASE_PASSWORD environment variable is required');
}

// Database connection
const sql = postgres({
  host: process.env.DATABASE_HOST || 'postgres',
  port: parseInt(process.env.DATABASE_PORT || '5432'),
  database: process.env.DATABASE_NAME || 'openclaw_saas',
  username: process.env.DATABASE_USER || 'openclaw',
  password: process.env.DATABASE_PASSWORD,
});

// Initialize tables
export async function initDB() {
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email VARCHAR(255) NOT NULL UNIQUE,
      name VARCHAR(255),
      google_id VARCHAR(255) UNIQUE,
      avatar_url TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;

  // Migration: drop invite_codes system from existing databases
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances DROP CONSTRAINT IF EXISTS instances_invite_code_id_fkey;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances DROP COLUMN IF EXISTS invite_code_id;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  await sql`DROP TABLE IF EXISTS invite_codes`;

  await sql`
    CREATE TABLE IF NOT EXISTS instances (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id) NOT NULL,
      name VARCHAR(100) NOT NULL,
      status VARCHAR(50) DEFAULT 'pending',
      telegram_bot_token TEXT,
      namespace VARCHAR(100),
      public_url TEXT,
      gateway_token TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      provisioned_at TIMESTAMP
    )
  `;

  // Add gateway_token column if it doesn't exist (migration for existing DBs)
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS gateway_token TEXT;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Add telegram_user_id column for restricting bot to specific user
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS telegram_user_id VARCHAR(50);
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Drop legacy columns no longer used
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances DROP COLUMN IF EXISTS telegram_bot_username;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances DROP COLUMN IF EXISTS basic_auth_enabled;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Add image_type and api_credentials columns (multi-image support)
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS image_type VARCHAR(50) DEFAULT 'openclaw';
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS api_credentials TEXT;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Add webui_locked column for simple lock/unlock toggle (replaces password-based basic auth)
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS webui_locked BOOLEAN DEFAULT FALSE;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  // Migration: fix existing instances where webui_locked=TRUE but they were provisioned with Traefik labels active
  // Provisioned instances (have a namespace) start with WebUI accessible — reset any stale TRUE values
  await sql`
    DO $$ BEGIN
      UPDATE instances SET webui_locked = FALSE WHERE webui_locked = TRUE AND namespace IS NOT NULL;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  // Credits system: add credits column to users
  await sql`
    DO $$ BEGIN
      ALTER TABLE users ADD COLUMN IF NOT EXISTS credits DECIMAL(10,4) DEFAULT 0.50;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Credits system: add frozen_at and last_billed_at to instances
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS frozen_at TIMESTAMP;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS last_billed_at TIMESTAMP;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Credits system: credit_transactions table
  await sql`
    CREATE TABLE IF NOT EXISTS credit_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id) NOT NULL,
      instance_id UUID REFERENCES instances(id),
      type VARCHAR(50) NOT NULL,
      amount DECIMAL(10,4) NOT NULL,
      balance_after DECIMAL(10,4) NOT NULL,
      description TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;

  // Add config_overrides column for storing custom OpenClaw config (e.g. telegram allowed users, model)
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS config_overrides JSONB DEFAULT '{}'::jsonb;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;


  // VPN toggle: per-instance Mullvad VPN routing
  await sql`
    DO $$ BEGIN
      ALTER TABLE instances ADD COLUMN IF NOT EXISTS vpn_enabled BOOLEAN DEFAULT FALSE;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  // Admin users: add is_admin column
  await sql`
    DO $$ BEGIN
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_id ON credit_transactions(user_id)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS provisioning_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      instance_id UUID REFERENCES instances(id) NOT NULL,
      type VARCHAR(50) NOT NULL,
      status VARCHAR(50) DEFAULT 'pending',
      error_message TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      token VARCHAR(64) NOT NULL UNIQUE,
      user_id UUID REFERENCES users(id) NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;

  // Create index for session lookups
  await sql`
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token)
  `;

  // Clean up expired sessions periodically
  await sql`
    DELETE FROM sessions WHERE expires_at < NOW()
  `;

  console.log('Database tables initialized');
}

export { sql };
