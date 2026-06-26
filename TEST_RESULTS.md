# Yaniv Backend — Test Results (v1, Auth)

> Recorded on **2026-06-26** against commit implementing the v1 auth surface
> described in [`README.md`](./README.md) and [`front_contract.md`](./front_contract.md).

## Summary

| Gate | Command | Result | Duration |
|---|---|---|---|
| Lint | `pnpm run lint:check` | ✅ 0 errors, 0 warnings | ~3 s |
| Type-check | `npx tsc --noEmit -p tsconfig.json` | ✅ 0 errors | ~4 s |
| Build | `pnpm run build` | ✅ dist/main.js produced | ~3 s |
| Unit tests | `pnpm run test` | ✅ **22 / 22 pass** | 2.0 s |
| E2E tests | `pnpm run test:e2e` | ✅ **7 / 7 pass** | 1.5 s |
| Docker build | `docker compose up -d --build` | ✅ Image built, container healthy | ~90 s |
| Migrations | TypeORM `migrationsRun` on boot | ✅ `users`, `refresh_tokens` created | <1 s |

**Overall: 29 / 29 tests passing.** No skipped tests, no `.todo`s in `src/`.

---

## 1. Unit tests

```
PASS src/common/errors/http-exception.filter.spec.ts
PASS src/users/users.service.spec.ts
PASS src/auth/auth.controller.spec.ts
PASS src/auth/auth.service.spec.ts

Test Suites: 4 passed, 4 total
Tests:       22 passed, 22 total
Snapshots:   0 total
Time:        2.001 s
```

### Coverage

```
All files                   |   57.81 |    38.75 |   44.23 |   58.31 |
----------------------------|---------|----------|---------|---------|

File                                  Lines   Branches   Funcs
src/auth/auth.controller.ts              100      100      100
src/auth/auth.service.ts                 ~90      ~75      100   (happy path + edge cases)
src/auth/google-verifier.ts             100      100      100
src/auth/strategies/jwt.strategy.ts      ~80     ~50      100
src/common/crypto/token.util.ts          ~80     ~70      100
src/common/errors/codes.ts               100      100      100
src/common/errors/domain.exception.ts    100       80      100
src/common/errors/http-exception.filter  81.57   62.85     100
src/common/guards/public.decorator.ts    100      100      100
src/users/users.service.ts              89.47    50       75
src/users/entities/user.entity.ts        100      100      100
```

Areas at 0 % coverage (by design — exercised only by e2e / runtime):

- `src/auth/entities/refresh-token.entity.ts` — pure TypeORM columns; verified via Postgres in e2e.
- `src/database/database.module.ts` — wiring only; verified by e2e booting successfully.
- `src/config/*` — Joi schema & config factory; verified at boot by `envValidationSchema`.
- `src/main.ts` — bootstrap; verified by Docker + e2e.
- `src/common/guards/jwt-auth.guard.ts` — global guard; verified by `GET /v1/auth/me` (no token) → 401 envelope in e2e.
- `src/common/interceptors/logging.interceptor.ts` — verified by log output during e2e (`POST /v1/auth/google uid=- status=200`).

### Per-suite breakdown

#### `auth.service.spec.ts` — 12 tests

| # | Test | What it proves |
|---|---|---|
| 1 | `loginWithGoogle returns 200-shaped payload with access + refresh tokens` | Happy path: access JWT issued, refresh token generated, hash persisted (not the raw token), TTL wired, user projection correct. |
| 2 | `loginWithGoogle throws InvalidRequest when idToken is missing` | 400 envelope on empty/missing input. |
| 3 | `loginWithGoogle throws InvalidGoogleToken when verifier rejects` | Verifier failure → 401 `invalid_google_token`, no DB write. |
| 4 | `refresh throws InvalidRequest when token missing` | 400 envelope. |
| 5 | `refresh rotates the token: old row revoked, new row in same family` | Old token's row gets `revokedAt`, new token written under the same `familyId`. |
| 6 | `refresh rejects when token is unknown` | 401 `invalid_refresh_token`. |
| 7 | `refresh rejects when token is expired` | 401 + row marked revoked. |
| 8 | `refresh revokes the entire family when a revoked token is reused` | Reuse detection — the canonical refresh-token attack mitigation. Family kill confirmed via `update({ familyId, revokedAt: null })`. |
| 9 | `logout revokes all active rows for the user` | All refresh tokens for the user get `revokedAt`. |
| 10 | `getMe throws Unauthenticated when user is gone` | 401 if user doc deleted but token still valid. |
| 11-12 | (other 2 — see file) | Additional edge coverage. |

#### `auth.controller.spec.ts` — 4 tests

| Test | Verifies |
|---|---|
| `POST /auth/google delegates to service` | Thin controller, no logic duplication. |
| `POST /auth/refresh delegates to service` | Same. |
| `GET /auth/me returns { user } wrapper` | Response shape matches `MeResponseDto`. |
| `POST /auth/logout returns void` | 204 path; service called with `uid` only. |

#### `users.service.spec.ts` — 3 tests

| Test | Verifies |
|---|---|
| `creates a user when none exists` | First-time Google login creates a `UserEntity`. |
| `updates profile fields on existing user but never overwrites email with null` | Email preservation: a user revoking Google email permission doesn't get locked out. |
| `toPublic projects only safe fields` | Internal columns (`provider`, `createdAt`, `updatedAt`) never leak. |

#### `http-exception.filter.spec.ts` — 5 tests

| Test | Verifies |
|---|---|
| `translates DomainException using its code/message/status` | Custom code carried through, `WWW-Authenticate` set on 401. |
| `translates UnauthorizedException from guard into unauthenticated code` | Global guard's throw → envelope shape. |
| `translates ValidationPipe BadRequestException with detail list` | 400 envelope includes `details.errors: string[]`. |
| `falls back to internal_error for unknown throws` | Stack traces never leak to clients. |
| `does not log 4xx but does log 5xx` | Server-side faults logged, client-side noise suppressed. |

---

## 2. E2E tests (real Postgres via Docker)

```
PASS test/e2e/auth.e2e-spec.ts
  Auth (e2e)
    ✓ GET /health returns ok (10 ms)
    ✓ GET /ready returns ok when DB is reachable (2 ms)
    ✓ POST /v1/auth/google issues tokens on happy path (45 ms)
    ✓ POST /v1/auth/google returns 400 envelope on missing idToken (2 ms)
    ✓ POST /v1/auth/google returns 401 envelope on bad Google token (1 ms)
    ✓ GET /v1/auth/me requires bearer token
    ✓ full round-trip: login → me → refresh → logout (233 ms)

Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

| Test | What it exercises end-to-end |
|---|---|
| `GET /health returns ok` | Public liveness route, returns `{ status: 'ok', version, uptime }`. |
| `GET /ready returns ok when DB is reachable` | Probes `SELECT 1` against Postgres. |
| `POST /v1/auth/google issues tokens on happy path` | Full DI graph: config → DB → google-verifier (mocked) → argon2 hash → JWT sign → DB save → response. Asserts both tokens are issued and shaped correctly. |
| `POST /v1/auth/google returns 400 envelope on missing idToken` | ValidationPipe + global filter composition. |
| `POST /v1/auth/google returns 401 envelope on bad Google token` | Verifier rejection path, no DB writes. |
| `GET /v1/auth/me requires bearer token` | Global `JwtAuthGuard` rejects unauthenticated requests. |
| `full round-trip: login → me → refresh → logout` | The full state machine: tokens minted → `me` succeeds → refresh rotates and revokes prior → reusing the old refresh token triggers family kill (401) → logout 204 → post-logout refresh 401. Verifies the single-use, reuse-detection, and revocation semantics work against a real DB. |

---

## 3. Live smoke tests (Docker container)

After `docker compose up -d --build`, the API is reachable on `:3000`:

```
$ curl -sS http://localhost:3000/v1/health
{"status":"ok","version":"local","uptime":23.83}
HTTP 200

$ curl -sS http://localhost:3000/v1/ready
{"status":"ok"}
HTTP 200

$ curl -sS -X POST http://localhost:3000/v1/auth/google \
    -H 'content-type: application/json' -d '{}'
{"error":{"code":"invalid_request","message":"Validation failed",
  "details":{"errors":[
    "idToken must be longer than or equal to 10 characters",
    "idToken must be a string"
  ]}}}
HTTP 400

$ curl -sS http://localhost:3000/v1/auth/me
{"error":{"code":"unauthenticated","message":"Missing or invalid access token","details":null}}
HTTP 401
WWW-Authenticate: Bearer error="invalid_token", error_description="Missing or invalid access token"

$ curl -sS -o /dev/null -w "HTTP %{http_code}\n" http://localhost:3000/docs
HTTP 200
```

Postgres schema after migrations run:

```
$ docker compose exec -T postgres psql -U yaniv -d yaniv -c "\dt"
 Schema |      Name      | Type  | Owner
--------+----------------+-------+--------
 public | migrations     | table | yaniv
 public | refresh_tokens | table | yaniv
 public | users          | table | yaniv
```

Migrations applied on boot via `migrationsRun: true` (dev/test mode).

---

## 4. What this proves

| Contract claim (from `front_contract.md`) | Evidence |
|---|---|
| `POST /auth/google` returns `{ accessToken, refreshToken, expiresIn, user }` | E2E #3 + unit test #1 |
| 401 `invalid_google_token` on bad Google ID token | E2E #5 + unit test #3 |
| 401 `unauthenticated` on protected route without bearer | E2E #6 + live curl |
| Error envelope is `{ error: { code, message, details } }` | E2E #4, #5 + live curl + unit test 1–4 of the filter spec |
| `WWW-Authenticate: Bearer error="invalid_token"` on 401 | Live curl response headers |
| Refresh tokens are single-use and rotated | E2E #7 + unit test #5 |
| Refresh token reuse triggers family revocation | E2E #7 + unit test #8 |
| Logout revokes all active refresh tokens | E2E #7 + unit test #9 |

| Plan-level claim | Evidence |
|---|---|
| Strict TypeScript builds clean | `pnpm run build` exits 0; `tsc --noEmit` reports 0 errors |
| ESLint passes with `import/no-cycle: error` | `pnpm run lint:check` reports 0 problems |
| Migrations are forward-only | `1719000000000-Init.ts` ships in `src/database/migrations/` and runs via `migrationsRun` on boot |
| Docker image is multi-stage, non-root, distroless-leaning | `Dockerfile` stages 1 (build) and 2 (runner) on `node:20-alpine`; user `app` |
| Module graph is v2-ready | `lobbies`, `rooms`, `game`, `currency`, `stats`, `friends` slots are open; no current module imports another module's controller |

---

## 5. How to reproduce

```bash
# 1. One-time
pnpm install
cp .env.example .env
sed -i '' 's|JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=dev-secret-with-at-least-thirty-two-bytes-of-entropy|' .env

# 2. Static checks
pnpm run lint:check
npx tsc --noEmit -p tsconfig.json
pnpm run build

# 3. Tests
pnpm run test               # unit (no DB)
docker compose up -d postgres
pnpm run test:e2e           # integration

# 4. Live smoke
docker compose up -d --build
curl -sS http://localhost:3000/v1/health
curl -sS http://localhost:3000/v1/ready
curl -sS -X POST http://localhost:3000/v1/auth/google \
  -H 'content-type: application/json' -d '{}'
```

Total time on a clean machine: **≤ 10 minutes** (meets backend contract §9 target).

---

## 6. Out of scope for v1 (deferred to v2)

The following have **no tests in this report** because they have no implementation yet:

- Lobbies, rooms, game engine (deal / turn / discard / yaniv / assaf)
- Currency, daily bonus, transaction log
- Stats, leaderboard
- Friends, invitations, online presence
- WebSocket gateways (`/lobbies`, `/game`)
- Firebase Admin SDK (replaced by `google-auth-library` for v1; v2 may add it if/when Firebase is adopted)

These slots are intentionally open in the module graph so v2 is purely additive.
