# Vaultline: secure file sharing and access control

Registered users upload confidential files, which the server encrypts with AES-256-GCM envelope
encryption. Owners share each file with specific people at VIEW or DOWNLOAD level, change or revoke
that access instantly, and see a full security audit trail. Every denied attempt is logged, and the
owner sees it live.

![Overview, light theme](docs/screenshots/overview-light-1440.png)

**Stack:** React 18 · Vite · TypeScript · Tailwind · Radix UI · TanStack Query | Node 20+ ·
Express 5 · Mongoose 8 · `node:crypto` · argon2id | MongoDB 7 | Jest · Supertest · Vitest ·
Testing Library · MSW · Playwright · axe-core

## Features

- **Accounts:** sign-up with a password strength meter, and argon2id hashes. The 15-minute access
  token is kept in memory only. The refresh cookie is httpOnly and SameSite=Strict, rotates on every
  use, and a reused token is detected. Five wrong passwords lock the account for 15 minutes.
  Signed-in devices can be listed and signed out, and changing the password ends every other session.
- **Encrypted storage:** every file gets its own random 256-bit key and is encrypted in 64 KiB
  AES-GCM chunks. The file id and chunk order are bound into the authentication tag. The file key
  is stored only wrapped by the master key, which lives in the environment and never in the database.
  The real file type is checked from its bytes, and size, quota and upload-rate limits apply.
- **Sharing:** every file has a visible **Share** button. Share by email at _View only_ (the person can open and read it in the app, but not download it) or _Download_, with an optional expiry date. Access
  can be changed or revoked at any moment. Permissions are read from the database on every request,
  so a revoke takes effect on the recipient's very next click, even with the file already open.
- **Notifications:** live updates over Server-Sent Events. Recipients see shares, permission
  changes and revocations. Owners see downloads, and "Blocked: … tried to open …" alerts.
- **Audit and monitoring:** an append-only log of every security event (actor, file, result, IP,
  user agent, request id), with filters and CSV export.
  - The Activity page shows each user their own events.
  - Admins get a Users page (disable or enable accounts, which signs the person out at once) and a
    Security Center with charts.
  - A one-click integrity scan re-verifies every stored file. Admins can audit; they can't open files.
- **Interface:** light and dark themes, works at phone width, keyboard accessible and WCAG 2.1 AA
  (checked with axe on every screen).
  - Every list has loading, empty and error states.
  - Charts come with a table view.

| My files (dark)                                                           | Share dialog                                                  | Security Center                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------- |
| ![My files](docs/screenshots/my-files-dark-1440.png)                      | ![Share dialog](docs/screenshots/share-dialog-light-1440.png) | ![Security Center](docs/screenshots/security-center-light-1440.png) |
| **Phone: shared with me**                                                 | **Activity**                                                  | **File details**                                                    |
| ![Shared with me at 375px](docs/screenshots/shared-with-me-light-375.png) | ![Activity](docs/screenshots/activity-light-1440.png)         | ![File detail](docs/screenshots/file-detail-dark-1440.png)          |

Every screen at 375, 768 and 1440 px, in both themes, is in [docs/screenshots](docs/screenshots).
To regenerate them, run `npm run screenshots`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>access token in memory<br/>SSE via fetch]
  end
  subgraph Server["API (Express 5)"]
    MW[helmet · CORS allow-list · zod<br/>operator rejection · rate limits]
    AUTH[requireAuth reloads user status<br/>requireRole · loadFileWithAccess]
    CRYPTO[AES-256-GCM chunked<br/>envelope encryption]
    AUDIT[append-only audit log]
    HUB[notification hub<br/>Server-Sent Events]
  end
  ENV[(MASTER_KEY<br/>environment only)]
  DB[(MongoDB<br/>users · files · permissions<br/>wrapped keys · audit · notifications)]
  FS[(STORAGE_DIR<br/>&lt;uuid&gt;.enc ciphertext)]
  UI -- "HTTPS /api · refresh cookie httpOnly SameSite=Strict" --> MW --> AUTH --> CRYPTO
  AUTH --> AUDIT --> DB
  AUDIT --> HUB -- "event: notification" --> UI
  CRYPTO --> FS
  CRYPTO -. wraps per-file keys with .-> ENV
  AUTH --> DB
```

In production nginx serves the built SPA with a strict CSP and proxies `/api` to the API on the
same origin (`deploy/nginx.conf`). The Vite dev server does the same proxying, so the refresh
cookie behaves identically in development.

## Quick start (local, about 5 minutes)

**Easiest:** open Docker Desktop, then double-click **`START.bat`** (Windows) or run `npm start`
(macOS/Linux). It starts MongoDB, creates `server/.env` the first time, installs packages when
needed, starts both servers and opens http://localhost:5173. The manual steps are below.

Prerequisites: Node 20+ and Docker (Docker Desktop on Windows and macOS, and it must be running).
The commands work in any terminal, including the one built into VS Code
(<kbd>Ctrl</kbd>+<kbd>`</kbd>), on Windows, macOS and Linux.

1. Start MongoDB (bound to 127.0.0.1):

   ```bash
   docker compose up -d
   ```

2. Install every package (root, server, client, e2e):

   ```bash
   npm run install:all
   ```

3. Create `server/.env` with a freshly generated master key and JWT secrets. This never overwrites
   an existing file.

   ```bash
   npm run setup
   ```

   To do it by hand instead, copy `server/.env.example` to `server/.env` and fill in `MASTER_KEY`
   (32 random bytes, base64) and the two `JWT_*` secrets (64 random bytes each).

4. Load the demo data. This creates four accounts and their encrypted files:

   ```bash
   npm run seed
   ```

5. Start the API (port 4000) and the client (port 5173). <kbd>Ctrl</kbd>+<kbd>C</kbd> stops both.

   ```bash
   npm run dev
   ```

6. Open http://localhost:5173 and sign in with one of these accounts:

   | Account             | Password                 | Role in the demo              |
   | ------------------- | ------------------------ | ----------------------------- |
   | `alice@demo.test`   | `Alice-Demo-Pass-2026`   | Owner: has files, shares them |
   | `bob@demo.test`     | `Bob-Demo-Pass-2026`     | Recipient                     |
   | `charlie@demo.test` | `Charlie-Demo-Pass-2026` | Unauthorized user             |
   | `admin@demo.test`   | `Admin-Demo-Pass-2026`   | Security auditor (admin)      |

These passwords exist only in the local demo database that `npm run seed` creates. `npm run seed`
wipes and rebuilds that database; in production it refuses to run unless you pass `--force`. To
check that the API and database are up, open `GET http://localhost:4000/api/health`.

### Production with Docker

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Before you run it, put the secrets in a `.env` file next to the compose file
(`MASTER_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`). The app is then served at
http://localhost:8080. The setup has:

- nginx with the CSP and security headers;
- the API as a non-root user, with health checks;
- MongoDB and the ciphertext storage on named volumes.

For real use, put a TLS terminator in front of it. Cookies are `Secure` by default, and HSTS is set.

## Environment variables (`server/.env`)

The server validates every variable with zod at startup. It refuses to start if one is missing or
invalid, and the error names the variable but never its value.

| Variable                  | Default       | Rule                                                                                                      |
| ------------------------- | ------------- | --------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                | `development` | `development` / `test` / `production`                                                                     |
| `PORT`                    | `4000`        | 1–65535                                                                                                   |
| `MONGODB_URI`             | (required)    | `mongodb://` or `mongodb+srv://`                                                                          |
| `CORS_ORIGINS`            | (required)    | Comma-separated list of origin URLs                                                                       |
| `MASTER_KEY`              | (required)    | Base64, exactly 32 bytes. Never commit it.                                                                |
| `MASTER_KEY_VERSION`      | `1`           | Positive integer, bumped by `npm run key:rotate`                                                          |
| `MASTER_KEY_PREVIOUS`     | (unset)       | Previous key, kept only while a rotation is in progress                                                   |
| `JWT_ACCESS_SECRET`       | (required)    | ≥ 64 characters                                                                                           |
| `JWT_REFRESH_SECRET`      | (required)    | ≥ 64 characters, different from the access secret                                                         |
| `ACCESS_TOKEN_TTL`        | `15m`         | Duration (`30s`, `15m`, `2h`, `7d`)                                                                       |
| `REFRESH_TOKEN_TTL`       | `7d`          | Duration                                                                                                  |
| `STORAGE_DIR`             | `./storage`   | Outside any public folder; created with mode 0700                                                         |
| `MAX_FILE_SIZE_MB`        | `50`          | 1–1024                                                                                                    |
| `USER_QUOTA_MB`           | `1024`        | Positive integer                                                                                          |
| `TRUST_PROXY`             | `0`           | Number of reverse-proxy hops to trust (0–10). Use `1` behind nginx.                                       |
| `COOKIE_SECURE`           | `true`        | Set `false` only for plain-HTTP setups other than localhost                                               |
| `RATE_LIMIT_GLOBAL_MAX`   | `300`         | Requests per IP per 15 min. `.env.example` uses 3000, because every local browser window shares 127.0.0.1 |
| `RATE_LIMIT_AUTH_MAX`     | `5`           | Failed sign-ins per IP + email per 15 min                                                                 |
| `RATE_LIMIT_REGISTER_MAX` | `10`          | Registrations per IP per 15 min                                                                           |
| `RATE_LIMIT_UPLOAD_MAX`   | `30`          | Uploads per IP per hour                                                                                   |
| `RATE_LIMIT_LOOKUP_MAX`   | `30`          | Recipient lookups per IP per 15 min                                                                       |
| `LOG_LEVEL`               | `info`        | pino level                                                                                                |

## Scripts

| Command                                   | What it does                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm start` / `START.bat`                 | One-step start: MongoDB, `server/.env`, packages, both servers, browser                                          |
| `npm run setup`                           | Create `server/.env` with freshly generated secrets (never overwrites)                                           |
| `npm run dev`                             | API (watch mode) and client together                                                                             |
| `npm run seed` / `demo:reset`             | Rebuild the demo accounts, files, shares and history                                                             |
| `npm run demo:show-encrypted -- <fileId>` | Show the bytes on disk and prove they can't be read without the key                                              |
| `npm run demo:attack`                     | Run the IDOR, VIEW-download, operator-injection, forged-token and brute-force attacks; every one must be blocked |
| `npm run demo:tamper -- <fileId>`         | Flip one byte of a stored file (run again to restore it)                                                         |
| `npm run demo:rehearse`                   | Play the whole demo (Acts 1–8) in visible browser windows, asserting every step                                  |
| `npm run key:rotate`                      | Re-wrap every file key under a new master key (`--write-env` updates `.env`)                                     |
| `npm run storage:cleanup`                 | Remove orphaned ciphertext and temporary files                                                                   |
| `npm run perf:check`                      | 50 MB round trip, 20 concurrent downloads, memory ceiling                                                        |
| `npm run screenshots`                     | Regenerate `docs/screenshots`                                                                                    |

## Quality gates

`npm run verify` runs G2–G11 in order and stops at the first failure. Current results are in
[VERIFICATION.md](VERIFICATION.md), and how to run each suite is in [TESTING.md](TESTING.md).

| Gate             | Command                 | Pass condition                                                          |
| ---------------- | ----------------------- | ----------------------------------------------------------------------- |
| G1 Install       | `npm run install:all`   | Clean install from the lockfiles                                        |
| G2 Lint          | `npm run lint`          | 0 errors, 0 warnings; design tokens meet contrast                       |
| G3 Types         | `npm run typecheck`     | `tsc --noEmit` clean for server, client and e2e                         |
| G4 Tests         | `npm test`              | Every unit and integration test passes                                  |
| G5 Coverage      | `npm run test:coverage` | Server ≥ 85% lines (100% crypto, auth, file access); client ≥ 70% lines |
| G6 Security      | `npm run test:security` | T01–T34 (server part) pass                                              |
| G7 End-to-end    | `npm run test:e2e`      | E1–E13 pass in Chromium (CI also runs Firefox)                          |
| G8 Accessibility | `npm run test:a11y`     | 0 serious or critical axe violations on 17 screens × 2 themes           |
| G9 Build         | `npm run build`         | Production builds succeed; `npm run test:e2e:prod` passes against them  |
| G10 Audit        | `npm run audit:prod`    | No high or critical advisories in production dependencies               |
| G11 Secrets      | `npm run check:secrets` | `.env` ignored and untracked; no secrets found (gitleaks in CI)         |

CI (`.github/workflows/ci.yml`) runs the same gates on every push and uploads the coverage and
Playwright reports as artifacts.

## Repository layout

```
server/src/config/        env validation (zod), constants
server/src/crypto/        AES-GCM primitives, envelope (key wrapping), chunked file cipher, key rotation
server/src/middleware/    auth, file access, rate limits, operator rejection, validation, errors
server/src/models/        User, File, Permission, RefreshToken, AuditLog, Notification
server/src/routes/        auth, sessions, files, permissions, users, notifications, audit, stats, admin, health
server/src/services/      auth, files, audit, notifications (SSE hub), integrity scan, share expiry
server/scripts/           demo kit, key rotation, storage cleanup, perf check
server/tests/             unit + integration (T01–T34)
client/src/api/           fetch client (refresh-once interceptor), React Query hooks, types
client/src/features/      screens by feature: auth, files, sharing, activity, admin, notifications, settings
client/src/components/ui/ design-system primitives
client/tests/             component and flow tests (Vitest + Testing Library + MSW)
e2e/                      Playwright: E1–E13, axe (T30), keyboard (T17), screenshots, production checks
deploy/                   nginx config and security headers
scripts/                  verify, contrast check, secret scan
docs/                     design tokens, screenshots
```

## Documents

- [SECURITY.md](SECURITY.md): threat model (STRIDE), cryptography, key management, authorization model, limitations
- [API.md](API.md): every endpoint with examples and error codes
- [TESTING.md](TESTING.md): how to run each suite and what it covers
- [VERIFICATION.md](VERIFICATION.md): the latest gate results and test status
- [DEMO.md](DEMO.md): the demo script, traceability table and likely questions
- [DECISIONS.md](DECISIONS.md): decision log
- [docs/design-tokens.md](docs/design-tokens.md): tokens and contrast table
