# Yaniv Online — Backend

NestJS 10 backend for the Yaniv Online card game. **v1 implements authentication only** (Google Sign-In). Lobbies, rooms, and the game engine are scheduled for v2.

> See [`front_contract.md`](./front_contract.md) for the API contract this service implements.

## Stack

- **Runtime:** Node 20, TypeScript (strict)
- **Framework:** NestJS 10
- **DB:** PostgreSQL 16 (via Docker Compose)
- **ORM:** TypeORM 0.3
- **Auth:** `google-auth-library` + `@nestjs/jwt` (opaque refresh tokens, hashed at rest)

## Quickstart (≤ 10 minutes)

### Prerequisites

- Node ≥ 20
- pnpm (`corepack enable && corepack prepare pnpm@9 --activate`)
- Docker (for Postgres)

### 1. Install & configure

```bash
pnpm install
cp .env.example .env
# Edit .env: set JWT_ACCESS_SECRET to a long random string, set GOOGLE_CLIENT_IDS
```

### 2. Boot Postgres + API

```bash
docker compose up -d
docker compose logs -f api
```

You should see `Nest application successfully started` and the line `Mapped {/auth/google, POST}`.

### 3. Verify

```bash
curl -s http://localhost:3000/health   # → {"status":"ok","version":"..."}
curl -s http://localhost:3000/ready    # → 200 once DB is reachable
open http://localhost:3000/docs        # Swagger UI (dev only)
```

### 4. Tests

```bash
pnpm run lint
pnpm run test          # unit
docker compose up -d postgres
pnpm run test:e2e      # integration
```

## API surface

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/google` | public | Exchange Google ID token for session |
| POST | `/auth/refresh` | public | Rotate refresh token |
| GET | `/auth/me` | bearer | Current user |
| POST | `/auth/logout` | bearer | Revoke refresh token |
| GET | `/health` | public | Liveness |
| GET | `/ready` | public | DB-reachable readiness |

Errors all use the envelope:

```json
{ "error": { "code": "snake_case", "message": "human readable", "details": null } }
```

See [`front_contract.md`](./front_contract.md) §3–4 for full request/response shapes.

## Project layout

```
src/
├── main.ts                # bootstrap (CORS, helmet, ValidationPipe, global filter, Swagger, throttler)
├── app.module.ts          # root composition
├── app.controller.ts      # /health, /ready
├── config/                # typed config + Joi env validation
├── common/                # error envelope, guard, decorators, crypto helpers
├── auth/                  # Google login, JWT issuance, refresh rotation
└── users/                 # user entity, lookup, projection
test/
└── e2e/                   # supertest-based integration tests
```

## Operations

- **Run a TypeORM migration manually:** `pnpm run migration:run`
- **Revert last migration:** `pnpm run migration:revert`
- **Generate a new migration:** `pnpm run migration:generate src/database/migrations/<name>`
- **Format:** `pnpm run format`
- **Production build:** `pnpm run build && node dist/main.js`

## Security notes

- Refresh tokens are stored as **argon2id hashes**, never in plaintext.
- Refresh tokens are **single-use** — every refresh rotates and revokes the prior token. Reuse triggers **family revocation** (all sessions for that login are killed).
- Access tokens are JWTs (HS256, 15 min). Stateless verification, no DB hit per request.
- Google ID tokens are verified against Google's public certs and **must** match one of `GOOGLE_CLIENT_IDS` (audience check).
- `helmet` is mounted globally; CORS is allowlist-only.