# AGENTS.md - Luma

Handbook for coding agents working in this repository.

## 1) Project summary
- Luma is a chat SaaS with Google login and per-user AI instances.
- Stack: Next.js web + Fastify API + Postgres + Dockerized OpenClaw instances.
- One instance per user (enforced in DB via unique `instances.user_id`).

Repo layout:
```text
luma/
|- apps/api/          Fastify 5, JavaScript ESM
|- apps/web/          Next.js 15 App Router, TypeScript
|- docker-compose.yml Local/dev orchestration
|- luma-stack.yml     Swarm deployment orchestration
`- .env.example       Environment template
```

## 2) Cursor/Copilot rules
Checked and not found:
- `.cursor/rules/`
- `.cursorrules`
- `.github/copilot-instructions.md`

If these files are added later, treat them as high-priority instructions.

## 3) Environment and setup
Prerequisites:
- Node.js 22+
- Docker + Docker Compose
- Optional: Docker Swarm (production-style stack flow)

Install dependencies:
```bash
cd apps/api && npm install
cd apps/web && npm install
```

Main env vars live in `.env` (see `.env.example`). Key groups:
- Database: `DATABASE_URL`
- OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `GOOGLE_REDIRECT_URI`
- URLs: `API_URL`, `FRONTEND_URL`
- AI provider: `GEMINI_API_KEY`, `GEMINI_MODEL`
- Runtime: `OPENCLAW_IMAGE`, `CONTAINER_NETWORK`, credits config

## 4) Build, lint, test commands
### API (`apps/api`)
- Dev: `npm run dev`
- Start: `npm start`
- Build: none (plain Node ESM)
- Lint: none configured
- Test: none configured

### Web (`apps/web`)
- Dev: `npm run dev` (port 3001)
- Build: `npm run build`
- Start: `npm run start`
- Lint: `npm run lint`
- Test: none configured

### Full stack
- Local compose: `docker compose up --build`
- Swarm deploy:
  ```bash
  set -a && . ./.env && set +a
  docker stack deploy -c luma-stack.yml luma
  ```

### Single-test command (important)
- There is currently no first-party test runner configured.
- Therefore, there is no project-native "run one test" command yet.
- If tests are introduced, add a script and use one-file patterns like:
  - `npm test -- path/to/file.test.ts`
  - `vitest path/to/file.test.ts`
  - `jest path/to/file.test.ts`

## 5) Verification checklist (current project)
Use this when validating changes today:
1. `cd apps/web && npm run lint && npm run build`
2. Start services (`docker compose up -d --build` or Swarm deploy)
3. Check API health: `GET /api/health`
4. Check auth flow (Google sign-in -> `/api/auth/me`)
5. Check chat flow (`/api/chat/status` then `/api/chat`)

## 6) Code style and conventions
### General
- Keep changes minimal and local to the issue.
- Follow existing file-level style before introducing new patterns.
- Avoid introducing new dependencies unless necessary.
- Prefer explicit code over clever abstractions.

### API style (`apps/api`)
- JavaScript ESM with 4-space indentation.
- Use relative imports and include `.js` extension for local files.
- Keep route handlers straightforward and return early on validation/auth failures.
- Use `postgres` tagged templates; do not construct SQL with string concatenation.
- Keep SQL readable with multiline template literals.
- Map runtime failures to safe HTTP errors (`400/401/403/404/502/503`).
- Log enough context to debug, but never log secrets or tokens.

### Web style (`apps/web`)
- TypeScript with `strict` mode enabled.
- 2-space indentation.
- Prefer `@/` path aliases for internal imports.
- Use `'use client';` for client components.
- Keep API calls centralized in `src/lib/api.ts`.
- Handle loading and error states explicitly in UI.
- In `catch`, use `unknown` and narrow (`err instanceof Error`).

### Naming conventions
- Components/types/interfaces: PascalCase (`ChatWindow`, `User`).
- Functions/vars: camelCase (`sendMessage`, `createSession`).
- Constants/env-derived values: UPPER_SNAKE_CASE (`CREDIT_PER_MESSAGE`).
- API route/service files: lowercase (`auth.js`, `container.js`).

### Formatting and comments
- Respect existing spacing per app (API 4-space, web 2-space).
- Keep comments for non-obvious logic only.
- Avoid noisy comments that restate obvious code.

## 7) Error handling guidance
- Validate input early; return explicit client-safe error messages.
- Keep internal error details in server logs, not API responses.
- For transient infrastructure issues (container startup/network), return retry-friendly `503` messages.
- Preserve auth semantics consistently (`401` unauthenticated, `403` unauthorized).

## 8) Architecture notes for agents
- Auth: cookie-based sessions, OAuth callback handled by API routes.
- Chat request path:
  1) ensure user + credits
  2) ensure container exists and is running
  3) wait for readiness
  4) proxy chat completion
  5) deduct credits + record transaction
- Deployment has two modes:
  - Compose services (`luma-api-1`, `luma-web-1`, etc.)
  - Swarm services (`luma_api`, `luma_web`, etc.)
- Do not assume compose changes affect live traffic if Swarm is active.

## 9) High-value files to read first
- `apps/api/src/index.js`
- `apps/api/src/db/index.js`
- `apps/api/src/routes/auth.js`
- `apps/api/src/routes/chat.js`
- `apps/api/src/services/container.js`
- `apps/web/src/lib/api.ts`
- `apps/web/src/app/chat/page.tsx`
- `apps/web/src/components/ChatWindow.tsx`

## 10) Agent operating agreement
- Keep backward compatibility unless user asks for a breaking change.
- Update `.env.example` when adding/changing required env vars.
- If deployment behavior changes, verify both compose and swarm implications.
- Prefer deterministic fixes over temporary workarounds.
