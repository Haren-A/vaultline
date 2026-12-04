# Security

This document is the threat model and security design for the system. Every control in the code
traces back to a row in the STRIDE table below (the **ID** column).

## Assets

| Asset                | Why it matters                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **A1 File contents** | Confidential user documents. Must be unreadable at rest and only reachable by the owner and authorised grantees.    |
| **A2 Keys**          | The master key (KEK) and per-file data keys (DEKs). Whoever holds the KEK plus the database can decrypt everything. |
| **A3 Sessions**      | Access tokens (JWT, 15 min) and refresh tokens (7 days). A stolen token is a stolen identity.                       |
| **A4 Credentials**   | Passwords and their hashes.                                                                                         |
| **A5 Permissions**   | Who may view or download which file. Tampering here is a silent breach.                                             |
| **A6 Audit log**     | Evidence of what happened. Must be complete and unalterable.                                                        |
| **A7 Availability**  | API, database and storage under abuse (brute force, floods, disk exhaustion).                                       |

## Trust boundaries

1. Browser ↔ API (untrusted client; everything is re-validated on the server).
2. API ↔ MongoDB (the database is assumed stealable: it never holds a usable key).
3. API ↔ storage directory (ciphertext only; filenames are server-generated UUIDs).
4. Environment ↔ process (the KEK and JWT secrets live only in environment configuration).

## STRIDE threat model

Every row is implemented. The **Proof** column names the tests that fail if the control is removed
(T = server security tests, E = Playwright flows; see TESTING.md).

| ID  | STRIDE          | Threat                                                     | Asset      | Control                                                                                                                                                                                    | Proof                             |
| --- | --------------- | ---------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| S1  | Spoofing        | Password guessing / credential stuffing                    | A3, A4     | argon2id hashing; failed sign-ins limited to 5 / 15 min per IP + email; account locked 15 min after 5 failures; `ACCOUNT_LOCKED` audit                                                     | T02, E9, attack script            |
| S2  | Spoofing        | Forged or tampered JWT                                     | A3         | HS256 with ≥64-char secret, explicit `algorithms`, `audience` and `issuer` checks, 15-min lifetime                                                                                         | T01, attack script (forged token) |
| S3  | Spoofing        | Stolen refresh token replayed                              | A3         | httpOnly + Secure + SameSite=Strict cookie scoped to `/api`; stored as SHA-256 hash; rotated on every use; reuse revokes the whole family (`TOKEN_REUSE`)                                  | T01, T16                          |
| S4  | Spoofing        | Disabled user keeps using a valid access token             | A3         | `requireAuth` reloads the user and checks `status: active` on every request; disabling revokes all refresh tokens and closes the live stream                                               | T19, E7                           |
| S5  | Spoofing        | User enumeration via login/register responses or timing    | A4         | One message for unknown email and wrong password; argon2 verify against a dummy hash for unknown emails; register answers the same for existing emails; `timingSafeEqual` for token hashes | T25                               |
| T1  | Tampering       | Stored ciphertext modified on disk                         | A1         | AES-256-GCM per 64 KiB chunk; every tag verified **before** the first plaintext byte is sent; failure → 422 `INTEGRITY_FAILURE` audit + owner alert + file flagged; admin integrity scan   | T04, T34, E8, demo Act 6          |
| T2  | Tampering       | Ciphertext swapped, reordered or truncated                 | A1         | File id, chunk index and last-chunk flag bound as GCM AAD                                                                                                                                  | T21, unit crypto tests            |
| T3  | Tampering       | Mass assignment (`"role":"admin"`, `storageUsed`, `owner`) | A5         | Documents built from explicit allow-lists; zod schemas strip unknown keys; Mongoose `strict: 'throw'`                                                                                      | T18                               |
| T4  | Tampering       | NoSQL operator injection (`{"$ne": ""}`)                   | A4, A5     | Reject any `$`/`.` key in body, query and params; flat `simple` query parser; zod types on every input                                                                                     | T13, attack script                |
| T5  | Tampering       | Audit entries edited or deleted                            | A6         | No update/delete routes; Mongoose hooks block every update/delete path on `AuditLog`                                                                                                       | T15, T22                          |
| T6  | Tampering       | Path traversal via filename (`../../etc/passwd`)           | A1         | Disk name is `<uuid>.enc`; resolved path asserted inside `STORAGE_DIR`; display name sanitised (path segments, control and bidi characters)                                                | T11                               |
| R1  | Repudiation     | User denies an action; attacker hides tracks               | A6         | Append-only audit log of every security event with actor, file, target, result, IP, user agent, request id; CSV export                                                                     | T05, T06, T09, E12, demo Act 7    |
| R2  | Repudiation     | Wrong IP recorded behind a proxy                           | A6         | Explicit `trust proxy` hop count from config (default 0, `1` behind nginx)                                                                                                                 | config tests                      |
| I1  | Info disclosure | Database stolen                                            | A1, A2     | Envelope encryption: per-file DEKs stored only wrapped by the KEK; KEK never in DB, code, Git or logs                                                                                      | T03, T29, `demo:show-encrypted`   |
| I2  | Info disclosure | IDOR: requesting another user's file id                    | A1, A5     | Access condition inside the DB query (owner, or an unexpired permission); 404 not 403 so existence isn't revealed; `ACCESS_DENIED` audit and owner alert                                   | T05, E6, attack script            |
| I3  | Info disclosure | Admin reads user files                                     | A1         | No admin bypass in `loadFileWithAccess`; admins audit, never decrypt; the integrity scan checks tags without returning data                                                                | T14                               |
| I4  | Info disclosure | Secrets or tokens in logs / error responses                | A2, A3, A4 | pino redaction of auth headers, cookies, passwords, tokens, keys; secrets non-enumerable in config; generic 500s, no stack traces in production; env errors never print values             | T27, env tests                    |
| I5  | Info disclosure | Key material or cipher params sent to client               | A2         | `select: false` on key fields and a `toJSON` transform that strips them                                                                                                                    | T07, API tests                    |
| I6  | Info disclosure | XSS steals the access token                                | A3         | Access token in memory only (never localStorage); no `dangerouslySetInnerHTML` (lint-enforced); strict CSP with `script-src 'self'`; filenames rendered as text                            | G9 production test (CSP header)   |
| I7  | Info disclosure | Browser caches or sniffs a download                        | A1         | `Content-Disposition: attachment` (RFC 5987), `nosniff`, `Cache-Control: no-store`                                                                                                         | T26                               |
| I8  | Info disclosure | Cross-origin reads of the API                              | A3         | CORS allow-list from config, credentials only for listed origins; others get 403                                                                                                           | app tests                         |
| D1  | DoS             | Request floods                                             | A7         | Global limit per IP (`RATE_LIMIT_GLOBAL_MAX`, 300 / 15 min); 429 with `Retry-After`; `RATE_LIMITED` audit                                                                                  | T02                               |
| D2  | DoS             | Huge uploads or disk exhaustion                            | A7         | 50 MB per file (multer + server check); 1 GB quota per user → 413; 30 uploads / hour per IP                                                                                                | T12, T24                          |
| D3  | DoS             | Oversized / deeply nested JSON                             | A7         | 100 kB body limit (413); nesting depth cap in operator check                                                                                                                               | unit tests                        |
| D4  | DoS             | Orphaned files after crashes                               | A7         | Encrypt to `STORAGE_DIR/tmp`, rename into place after the DB write, roll back on failure; startup cleanup of orphans; `npm run storage:cleanup`                                            | T23                               |
| E1  | Elevation       | User reaches admin routes                                  | A5         | `requireRole('admin')` on every admin route; role never accepted from input; denial audited                                                                                                | T18, E7                           |
| E2  | Elevation       | VIEW grantee downloads, or grantee shares/revokes          | A5         | `loadFileWithAccess('DOWNLOAD')`; owner-only permission routes; expiry checked in the query                                                                                                | T06, T09, T10, E4                 |
| E3  | Elevation       | Revoked user keeps access until token expiry               | A5         | Permissions read from the DB on every request, never embedded in the token                                                                                                                 | T08, E5, demo Act 5               |
| E4  | Elevation       | Malicious file type (e.g. `.exe` renamed `.pdf`)           | A1, A7     | Allow-list checked against magic bytes (`file-type`); extension must match detected type → 415                                                                                             | T12                               |

## Cryptographic design

- **Algorithm:** AES-256-GCM for file data and for key wrapping, from `node:crypto` only. Tags are
  16 bytes. IVs are 12 bytes and random, and a nonce is never reused with the same key: T21 checks
  10,000 encryptions.
- **Envelope:** each file gets its own fresh 32-byte data key (DEK) from `crypto.randomBytes(32)`.
  The DEK is wrapped with the master key (KEK) using AES-256-GCM. Only `wrappedKey`, `wrapIv`,
  `wrapTag` and `keyVersion` are stored, and all of them are `select: false`. Key buffers are zeroed
  after use.
- **File encryption format** (`server/src/crypto/fileCipher.ts`):
  - The file is split into 64 KiB chunks, and each chunk is stored as `ciphertext || tag`.
  - Chunk _i_ uses `nonce_i = baseIv XOR i` (last 4 bytes) and `aad_i = "file:<id>:<i>:<isLast>"`.
  - Chunks therefore cannot be modified, reordered, dropped, truncated or moved to another file
    without failing authentication.
- **Download path:** every chunk's tag is verified first, and only then is plaintext streamed to the
  client. A tampered file never sends a single byte. The response is a 422 instead, the event is
  audited, and the owner is alerted.
- **Upload path:** multer keeps the upload in memory, so plaintext never touches the disk.
  1. The upload is encrypted to `STORAGE_DIR/tmp/<uuid>`.
  2. The database record is written.
  3. The file is renamed to `STORAGE_DIR/<uuid>.enc`.
  4. Any failure rolls back the file, the record and the quota (T23).

## Key management and rotation

- **Location:** the KEK is `MASTER_KEY` (base64, exactly 32 bytes) in the environment only. It
  is not in the database, code, Git or logs. The server refuses to start if the key is missing or
  malformed. The config object holds it as a non-enumerable property, so serialising the config
  can't print it.
- **Breach impact:** a stolen database alone, or the storage directory alone, reveals nothing.
  `npm run demo:show-encrypted` demonstrates this: without the KEK the wrapped key can't be opened.
- **Rotation:** run `npm run key:rotate` (add `--write-env` to update `.env`).
  - It re-wraps every DEK under a new KEK and bumps `MASTER_KEY_VERSION`. File contents are not
    re-encrypted.
  - Each file is updated atomically, and only if its `keyVersion` is unchanged, so the script is
    safe to re-run.
  - During a rotation, the old key is kept as `MASTER_KEY_PREVIOUS`. Remove it once the script
    reports `failed 0`.
  - T29 proves that every file still downloads afterwards, under the new key only.
- **Production:** load the KEK from a secrets manager or KMS into the environment. Never bake it
  into an image; `docker-compose.prod.yml` reads it from an untracked `.env`.

## Authorization model

| Role / relation              | Metadata                         | Open in the app (preview) | Download                  | Share / change / revoke | Rename / delete | Admin pages |
| ---------------------------- | -------------------------------- | ------------------------- | ------------------------- | ----------------------- | --------------- | ----------- |
| Owner                        | ✅                               | ✅                        | ✅                        | ✅                      | ✅              | —           |
| Grantee, DOWNLOAD, unexpired | ✅                               | ✅                        | ✅                        | 404                     | 404             | —           |
| Grantee, VIEW, unexpired     | ✅                               | ✅                        | 404 (audited `VIEW_ONLY`) | 404                     | 404             | —           |
| Expired / revoked grantee    | 404 (audited)                    | 404                       | 404                       | 404                     | 404             | —           |
| Any other user               | 404 (audited, owner alerted)     | 404                       | 404                       | 404                     | 404             | 403         |
| Admin (role)                 | Same as any other user for files |                           |                           |                         |                 | ✅          |

- `loadFileWithAccess(level)` puts the access condition inside the database query, so there is no
  window between "check" and "use".
- Unauthorized file requests answer 404 (never 403), so a file's existence is not revealed.
- Roles come only from the database. The token carries the user id; `requireAuth` reloads the role
  and status on every request.

## Crypto log

The crypto log (admin only: the `/admin/crypto-log` page and `GET /api/admin/traces`) records step by step
what the security machinery did on each important request: Argon2id hashing and verification,
token issuing and rotation, file encryption and decryption, permission checks, sharing changes and
refused attacks (forged tokens, NoSQL injection, renamed executables, admin routes).

- **What a trace may contain:** algorithm names and parameters, IVs and nonces, salts, GCM tags,
  wrapped (encrypted) keys, the first 4 bytes of a file (its format signature) and the first 16
  bytes of ciphertext, and key _fingerprints_ (the first 8 bytes of SHA-256 of the key), which
  identify a key without revealing it.
- **What it never contains:** a data key or the master key, a password, a full access or refresh
  token, a JWT signature, or file contents. T35 checks the whole admin log for the master key, the
  file's data key, the password and both tokens.
- **Who sees it:** admins only. It is a monitoring tool, so regular users have no page and no API
  route for it (the admin route answers `403`, audited). Admins still cannot decrypt or download
  any file.
- **Unverified identity is never trusted:** a rejected token's claims are shown as sent, marked
  untrusted, and the trace is not attributed to the user the token claims to be.
- **Noise and abuse:** routine expiry of an access token (every 15 minutes) writes no trace.
  Anonymous traces are bounded by the global rate limit, and every trace expires after 7 days.

## Known limitations

- **In-memory upload buffering:** multer buffers each upload (≤ 50 MB) in memory before encryption,
  so that plaintext never touches disk. Concurrent large uploads therefore cost RAM; upload rate
  limits bound this. `npm run perf:check` measured 472 MB peak RSS for one 50 MB round trip plus 20
  concurrent downloads, and that figure includes the 21 test clients in the same process.
- **CSP `style-src 'unsafe-inline'`:** Radix UI and Framer Motion set inline `style` attributes for
  positioning and animation. Scripts are still `'self'` only, which is what blocks token theft
  through XSS.
- **Downloads in progress:** a revoke blocks every new request at once. A download whose verified
  stream has already started finishes.
- **View only is not copy protection:** a VIEW recipient can read the file in the app, so they can
  also photograph or screen-capture it, or pull the decrypted bytes out of the browser's developer
  tools. View only removes the download button and the download endpoint, draws PDFs on canvases
  with no text layer, and turns off the context menu and printing of the viewer. It stops casual
  saving and forwarding, not a determined recipient. Every open is audited as `FILE_VIEW`.
- **Single instance:** rate-limit counters and the live notification hub are in process memory. To
  run several API instances, use a shared store (e.g. Redis) for both.
- **Secret scanning:** gitleaks runs in CI (`secrets` job). In the development sandbox the gitleaks
  binary could not be downloaded, so `npm run check:secrets` fell back to its built-in pattern scan
  there.
- **Admin trust:** admins can disable accounts and read audit metadata (emails, file names, IPs),
  but they can't decrypt files. Someone with server shell access and the KEK can decrypt; that is
  inherent to server-side encryption. End-to-end (client-side) encryption is out of scope.
- **Dev-tool advisories (client):** `npm audit` reports advisories in Vitest 3's dependency tree,
  which affect the local test runner only. Production dependencies audit clean
  (`npm run audit:prod`, gate G10). See DECISIONS.md D-008.
