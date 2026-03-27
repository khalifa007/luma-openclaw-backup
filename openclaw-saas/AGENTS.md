# AGENTS.md

Guidelines for AI coding agents working on the OpenClaw SaaS codebase.

## Project Structure

Monorepo with independent applications (no workspace manager):

- `apps/api` - Fastify 5 REST API. Node.js (ES Modules).
- `apps/web` - Next.js 16 (App Router). TypeScript, Tailwind CSS v4.
- `apps/openclaw-stub` - Pure Node.js HTTP server (CommonJS).

## Build & Development Commands

### API (`apps/api/`)
- **Run:** `npm run dev` (Node.js with `--watch`)
- **Worker:** `npm run worker` (Runs background provisioning worker)
- **Test:** `npm test` (Currently fails - NO TESTS EXIST)
- **Install:** `npm install` (Standard npm)

### Web (`apps/web/`)
- **Run:** `npm run dev` (Next.js dev server on port 3001)
- **Build:** `npm run build` (Production build)
- **Lint:** `npm run lint` (ESLint)
- **Install:** `npm install` (Standard npm)

### Docker
- **Local Dev:** `docker-compose up` (Starts Postgres, Redis, API, Worker, Web)
- **Rebuild API:** `docker-compose build api`

## Code Style & Conventions

### API (`apps/api`)
- **Language:** JavaScript (ES Modules).
- **Indentation:** **4 spaces**.
- **Imports:**
  - MUST include `.js` extension: `import { foo } from './bar.js'`.
  - No path aliases. Use relative paths: `../../services/foo.js`.
- **Database:**
  - Raw SQL via `postgres` library.
  - Template literals: `sql`SELECT * FROM users``.
- **Formatting:** No Prettier config. Maintain existing 4-space indent.

### Web (`apps/web`)
- **Language:** TypeScript (`.tsx`, `.ts`).
- **Indentation:** **2 spaces**.
- **Framework:** Next.js 16 App Router (`src/app` directory).
- **Styling:** Tailwind CSS v4.
- **Imports:**
  - Use path aliases: `import { Button } from '@/components/ui/Button'`.
  - Client components must start with `'use client'`.

## Testing Strategy

**Status:** No testing framework is currently configured.

**If adding tests:**
1. **API:** Use Node.js native test runner (`node:test`).
   - Create files like `src/services/docker-swarm.test.js`.
   - Run: `node --test src/services/docker-swarm.test.js`.
2. **Web:** Use Vitest if needed (requires setup).

## Error Handling & Safety

- **Docker/Swarm:**
  - Handle `409 Conflict` gracefully (idempotency).
  - Use `try/catch` around `docker.getService(...).inspect()`.
- **Secrets:**
  - Never log full API keys or tokens. Mask them in logs.
  - Use `process.env` for sensitive values.
- **Database:**
  - Use transactions (`sql.begin`) for multi-step operations (e.g., deducting credits + creating instance).

## Key Workflows

### Instance Provisioning
Managed by `apps/api/src/services/docker-swarm.js`.
1. **Config Generation:** `buildOpenclawConfig` creates the JSON config.
   - **Crucial:** Ensure `models` array is present for providers (e.g., `models: []` for Google) to pass validation.
2. **Service Creation:** `createService` handles Docker Swarm service lifecycle.
   - **Unique Configs:** Use timestamped config names (immutable) to allow updates: `${serviceName}-config-${Date.now()}`.
   - **Constraints:** Ensure correct node placement (e.g., `node.role==manager`) if using local images.

### Database Migrations
Inline migrations in `apps/api/src/db/index.js` or service initialization.
Pattern:
```javascript
await sql`
  DO $$ BEGIN
    ALTER TABLE instances ADD COLUMN IF NOT EXISTS new_col TEXT;
  EXCEPTION WHEN others THEN NULL;
  END $$
`;
```
