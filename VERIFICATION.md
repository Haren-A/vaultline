# Verification report

These are real results, recorded on 2026-12-03 in a Linux container with Node 22, MongoDB 7 (Docker)
and Chromium 1243 (Playwright 1.63). Each excerpt below is copied from the command's own output.
To reproduce everything, run `npm run verify`; [TESTING.md](TESTING.md) explains each suite.

## Quality gates G1–G11

`npm run verify` (G2–G11) finished with **All 19 gate steps passed**, exit code 0.

| Gate             | Command                                                 | Status | Output excerpt                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 Install       | `npm run install:all`                                   | ✅     | Clean install of root, server, client and e2e from a fresh copy of the repository: `install:all exit 0 after 21s` (warm npm cache)                                                          |
| G2 Lint          | `npm run lint`, contrast check, Prettier                | ✅     | `eslint . --max-warnings 0` (server and client, no output); `All pairs meet WCAG 2.2 AA.`; `All matched files use Prettier code style!`                                                     |
| G3 Types         | `npm run typecheck`                                     | ✅     | `tsc --noEmit` clean for server (3.9 s), client (6.0 s) and e2e (2.2 s)                                                                                                                     |
| G4 Tests         | `npm test`                                              | ✅     | Server `Test Suites: 8 passed, 8 total` / `Tests: 114 passed, 114 total`; client `Test Files 8 passed (8)` / `Tests 77 passed (77)`                                                         |
| G5 Coverage      | `npm run test:coverage`                                 | ✅     | Server `All files \| 93.04 \| 75.6 \| 89.87 \| 94.59` (stmts / branch / funcs / lines); client `All files \| 79.61 \| 77.48 \| 60.1 \| 79.61`. All thresholds met                           |
| G6 Security      | `npm run test:security`                                 | ✅     | `Tests: 81 skipped, 33 passed, 114 total` (the 33 server tests named T01–T34; T17 and T30 run in the browser, see below)                                                                    |
| G7 End-to-end    | `playwright test --project=chromium --project=rehearse` | ✅     | `14 passed (1.1m)` with retries off (E1–E12 and E4b, plus E13, the demo rehearsal). An earlier run had one flaky E10; that was fixed (see the note below)                                   |
| G8 Accessibility | `npm run test:a11y`                                     | ✅     | `34 passed (1.1m)`: 17 screens × light/dark, 0 serious or critical axe violations                                                                                                           |
| G9 Build         | `npm run build` + `npm run test:e2e:prod`               | ✅     | Server `tsc` and client `vite build` succeed (`✓ built in 4.71s`). Against the production builds: `48 passed (1.7m)`, no retries, including the CSP / security-header / clean-console check |
| G10 Audit        | `npm run audit:prod`                                    | ✅     | `found 0 vulnerabilities` (server), `found 0 vulnerabilities` (client)                                                                                                                      |
| G11 Secrets      | `npm run check:secrets`                                 | ✅     | `Secret scan: built-in pattern scan (gitleaks not installed locally; CI runs gitleaks)` / `No secrets found. .env is ignored and untracked.`                                                |

**About the E10 flaky result.** In an earlier verify run (with Playwright retries on), E10 (keyboard-only upload) failed once and
passed on Playwright's automatic retry. With retries off, it failed in 2 of 8 repeats, so I
investigated:

- **Cause:** a race in the test, not in the app. Playwright switches on file-chooser interception
  asynchronously when a `filechooser` listener is added. An Enter pressed in the same tick could
  open the native picker instead.
- **Fix:** the listener is now registered before tabbing to the button (`e2e/tests/e10-keyboard.spec.ts`).
- **Result:** 10 of 10 passes with retries off, and every later run passed.

**About the production-build failure that the G9 test caught.** The first run against the
production builds failed the clean-console check:

- **Cause:** Vite had inlined small font subsets as `data:` URIs, and the production CSP
  (`font-src 'self'`) blocked them.
- **Fix:** font inlining is disabled in `client/vite.config.ts`. The CSP was not loosened.
- **Result:** the rerun passed 46/46.

## Section 6.4 full-system steps

| #   | Step                                                                                                               | Result                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fresh copy of the repository (every file git would commit, without `node_modules`, `.env` or storage)              | ✅ `no .env in copy`                                                                                                                                                                   |
| 2   | `cp server/.env.example server/.env`; secrets generated with the README command                                    | ✅                                                                                                                                                                                     |
| 3   | `docker compose up -d`; MongoDB healthy                                                                            | ✅ `mongo: healthy`                                                                                                                                                                    |
| 4   | `npm run install:all`                                                                                              | ✅ `install:all exit 0 after 21s`                                                                                                                                                      |
| 5   | `npm run seed`                                                                                                     | ✅ `Registered 4 accounts (passwords hashed with argon2id)` … `Demo state ready in 1.4 s`; that copy's API booted: `{"status":"ok","database":"up"}`, and Bob's sign-in returned `200` |
| 6   | `npm run verify`                                                                                                   | ✅ `All 19 gate steps passed.`                                                                                                                                                         |
| 7   | Production build + end-to-end suite against it (`E2E_PROD=1`: `node dist/server.js` + `vite preview` with the CSP) | ✅ `48 passed (1.7m)`                                                                                                                                                                  |
| 8   | Restart the server, then download existing files                                                                   | ✅ identical SHA-256 before and after the restart (below)                                                                                                                              |
| 9   | `demo:tamper`, then download                                                                                       | ✅ `422 INTEGRITY_FAILURE`; audit entry written (below)                                                                                                                                |
| 10  | Key rotation, then decrypt every file                                                                              | ✅ `re-wrapped 3, already current 0, failed 0`; every file downloads, byte-identical, under key v2 only (below)                                                                        |

Steps 1–5 together took **23 seconds** with a warm npm cache. The time limit is 10 minutes.

**Step 8: restart.** Alice's files were downloaded through the API before and after restarting
the server. The columns are: name, file id, key version, HTTP status and the first 16 hex digits of
the SHA-256 of the downloaded bytes.

```
before:  Budget-Q4.xlsx           6b115ad474a8b3fd79212ecd  keyVersion=1  200  4e59129298b4a84f
         Research-Draft.docx      6b115ad474a8b3fd79212ec5  keyVersion=1  200  7301feb5b40a41bd
         Exam-Results-2026.pdf    6b115ad474a8b3fd79212ebd  keyVersion=1  200  a7564af5124532a5
[12:06:32.048] INFO: API listening {"service":"secure-file-share","port":4000}
after:   (identical)  →  IDENTICAL
```

**Step 9: tamper.**

```
⚠ Flipped 1 bit of Budget-Q4.xlsx (6b115ad474a8b3fd79212ecd)
  offset 906: 0xdf → 0xde
Budget-Q4.xlsx   …  422  {"error":{"code":"INTEGRITY_FAILURE","message":"This file failed its integrity check and c…
Research-Draft.docx … 200  7301feb5b40a41bd      (other files unaffected)

db.auditlogs.find({action:"INTEGRITY_FAILURE"}):
  { actorEmail: 'alice@demo.test', action: 'INTEGRITY_FAILURE', fileName: 'Budget-Q4.xlsx',
    result: 'DENIED', meta: { source: 'download', reason: 'TAG_MISMATCH' } }
```

Running the command again flipped the bit back (`0xde → 0xdf`).

**Step 10: key rotation.** The rotation ran, then `MASTER_KEY_PREVIOUS` was removed so only the
new key remained, and the server was restarted:

```
Rotating master key v1 → v2 …
✔ re-wrapped 3, already current 0, failed 0
Budget-Q4.xlsx           6b115ad474a8b3fd79212ecd  keyVersion=2  200  4e59129298b4a84f
Research-Draft.docx      6b115ad474a8b3fd79212ec5  keyVersion=2  200  7301feb5b40a41bd
Exam-Results-2026.pdf    6b115ad474a8b3fd79212ebd  keyVersion=2  200  a7564af5124532a5
IDENTICAL BYTES under key v2
```

## Performance (Section 6.3): `npm run perf:check`

```
Check                           Target                     Actual                           Result
50 MB upload + download         < 10 s, identical bytes    0.73 s (up 0.46 s, down 0.26 s)  PASS
20 concurrent downloads         0 errors, identical bytes  20/20 ok in 3.16 s               PASS
Peak memory (server + clients)  < 512 MB                   472 MB RSS                       PASS
```

The memory figure counts the server **and** the 21 HTTP clients, which all run in one process. It
passes, but with little headroom; see the limitations below.

## Attack script (Act 4): `npm run demo:attack`

```
#   Attack                                    Expected          Actual               Result
1   No access token                           401               401                  BLOCKED
2   Forged JWT (wrong secret, role admin)     401               401                  BLOCKED
3   Unsigned JWT (alg: none)                  401               401                  BLOCKED
4   Expired access token                      401               401                  BLOCKED
5   IDOR: Charlie downloads Alice’s file      404, no bytes     404                  BLOCKED
6   IDOR: Charlie reads Alice’s file details  404               404                  BLOCKED
7   Charlie shares Alice’s file with himself  404               404                  BLOCKED
8   Bob (VIEW only) downloads Research-Draft  404               404                  BLOCKED
9   Path traversal name ../../etc/passwd.txt  sanitised         201 as "passwd.txt"  BLOCKED
10  .exe renamed to invoice.pdf               415               415                  BLOCKED
11  NoSQL injection login {"$ne": ""}         400               400                  BLOCKED
12  Register with "role": "admin"             role user, 403    201, role user, 403  BLOCKED
13  Login burst: 8 wrong passwords            429 by attempt 6  429 at attempt 6     BLOCKED
✔ All 13 attacks BLOCKED.
```

## Acceptance tests T01–T34

All 34 pass. Each server test's name starts with its ID (`npm run test:security`).

| ID  | Test                                                                                        | Status |
| --- | ------------------------------------------------------------------------------------------- | ------ |
| T01 | Logs in, calls /me, and rotates the refresh token                                           | ✅     |
| T02 | The sixth wrong password within the window is refused with 429 and the lockout is logged    | ✅     |
| T03 | The stored file is not the plaintext and differs on every upload                            | ✅     |
| T04 | Flipping one byte of the stored ciphertext makes the download fail with INTEGRITY_FAILURE   | ✅     |
| T05 | Bob downloading Alice’s file without a share gets 404 and ACCESS_DENIED is logged           | ✅     |
| T06 | Bob with VIEW can see metadata but downloading gives 404 and is logged                      | ✅     |
| T07 | The owner and a DOWNLOAD grantee get identical bytes (with T26)                             | ✅     |
| T08 | After Alice revokes, Bob’s very next request gets 404                                       | ✅     |
| T09 | A share past its expiry date is denied and logged as SHARE_EXPIRED                          | ✅     |
| T10 | Bob (even with DOWNLOAD access) cannot list, grant, change or revoke shares on Alice’s file | ✅     |
| T11 | A path-traversal filename is sanitised and never used on disk                               | ✅     |
| T12 | Rejects an .exe renamed to .pdf (415) and a file over the size limit (413), and logs both   | ✅     |
| T13 | A NoSQL operator in the login body is rejected with 400                                     | ✅     |
| T14 | An admin trying to download a user’s file gets 404                                          | ✅     |
| T15 | The audit log is append-only                                                                | ✅     |
| T16 | Reusing an old refresh token revokes the whole family and logs TOKEN_REUSE                  | ✅     |
| T17 | Keyboard only: upload, share and revoke without a mouse (Playwright E10 / T17)              | ✅     |
| T18 | Ignores `"role":"admin"` and other server-controlled fields in the body                     | ✅     |
| T19 | A disabled user with a still-valid access token gets 401, and login is denied               | ✅     |
| T20 | Changing the password needs the current one and kills other sessions                        | ✅     |
| T21 | 10,000 encryptions produce 10,000 unique IVs; decryption with the wrong AAD fails           | ✅     |
| T22 | Deleting a file removes ciphertext and permissions but keeps the audit trail                | ✅     |
| T23 | An upload that fails halfway leaves no file, record or used quota                           | ✅     |
| T24 | Uploads past the storage quota get 413 and UPLOAD_REJECTED                                  | ✅     |
| T25 | Unknown email and wrong password give identical responses                                   | ✅     |
| T26 | Safe download headers (`attachment`, `nosniff`, `no-store`) (with T07)                      | ✅     |
| T27 | Hides stack traces in production                                                            | ✅     |
| T28 | After a restart (new app and context, same storage and key) earlier files still download    | ✅     |
| T29 | After master-key rotation every file still downloads, under the new key only                | ✅     |
| T30 | axe: 0 serious/critical violations on 17 screens in both themes (Playwright `a11y.spec.ts`) | ✅     |
| T31 | Bob cannot read or mark Alice’s notification                                                | ✅     |
| T32 | The notification stream needs a valid token                                                 | ✅     |
| T33 | Share, permission change and revoke each create exactly one notification for the grantee    | ✅     |
| T34 | The integrity scan flags exactly the tampered file                                          | ✅     |

## End-to-end flows E1–E13

All 13 pass in Chromium, against both the dev servers and the production builds.

| ID  | Flow                                                                               | Status                                  |
| --- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| E1  | Register, sign in and sign out                                                     | ✅                                      |
| E2  | Alice uploads a PDF and it appears encrypted in My Files                           | ✅                                      |
| E3  | Alice shares with Bob (Download); Bob downloads an identical file                  | ✅                                      |
| E4  | Alice changes Bob to View: his download button is disabled and the URL returns 404 | ✅                                      |
| E5  | Alice revokes: the file leaves Bob’s list and the URL returns 404                  | ✅                                      |
| E6  | Bob opens Alice’s file id directly: 404 page, ACCESS_DENIED in Alice’s activity    | ✅                                      |
| E7  | The admin reviews the global audit log and disables Bob; Bob is signed out         | ✅                                      |
| E8  | A forbidden file type gets a friendly error                                        | ✅                                      |
| E9  | Repeated wrong passwords show the lockout message with a countdown                 | ✅                                      |
| E10 | Keyboard only: upload, share and revoke (T17)                                      | ✅ (after the test fix described above) |
| E11 | Bob’s bell lights up live; Alice is told when Bob downloads                        | ✅                                      |
| E12 | Charlie opens Alice’s file URL: 404 for Charlie, live alert for Alice              | ✅                                      |
| E13 | `npm run demo:rehearse`: the whole demo, Acts 1–8, start to finish                 | ✅ (13.2 s headless)                    |

## Coverage by folder

**Server** (Jest; global thresholds: 85% lines and statements, 80% functions, 70% branches, plus
100% for `src/crypto`, `middleware/auth.ts` and `middleware/fileAccess.ts`).

| Folder                  | Statements | Branches  | Functions | Lines     |
| ----------------------- | ---------- | --------- | --------- | --------- |
| `src` (app, db, server) | 87.14      | 70.58     | 62.50     | 88.23     |
| `src/config`            | 98.18      | 64.70     | 93.75     | 98.03     |
| `src/crypto`            | 100        | 96.00     | 100       | 100       |
| `src/middleware`        | 99.35      | 90.32     | 100       | 100       |
| `src/models`            | 94.73      | 100       | 88.88     | 94.59     |
| `src/routes`            | 94.35      | 70.87     | 95.65     | 95.91     |
| `src/services`          | 89.59      | 77.63     | 77.27     | 92.78     |
| `src/utils`             | 76.19      | 53.65     | 76.92     | 79.27     |
| **All files**           | **92.95**  | **75.66** | **89.79** | **94.51** |

**Client** (Vitest v8; thresholds: 70% lines, statements and branches, 55% functions).

| Folder                   | Statements | Branches  | Functions | Lines     |
| ------------------------ | ---------- | --------- | --------- | --------- |
| `api`                    | 69.63      | 89.56     | 65.82     | 69.63     |
| `components`             | 96.80      | 80.00     | 90.00     | 96.80     |
| `components/charts`      | 92.22      | 83.33     | 63.63     | 92.22     |
| `components/ui`          | 96.44      | 94.39     | 86.66     | 96.44     |
| `features/activity`      | 61.30      | 55.35     | 40.00     | 61.30     |
| `features/admin`         | 46.51      | 44.44     | 37.50     | 46.51     |
| `features/auth`          | 92.10      | 87.73     | 100       | 92.10     |
| `features/files`         | 80.70      | 72.48     | 42.00     | 80.70     |
| `features/notifications` | 54.69      | 80.00     | 50.00     | 54.69     |
| `features/overview`      | 87.74      | 74.28     | 66.66     | 87.74     |
| `features/settings`      | 66.18      | 50.00     | 75.00     | 66.18     |
| `features/shared`        | 88.23      | 81.25     | 37.50     | 88.23     |
| `features/shell`         | 88.00      | 62.96     | 41.37     | 88.00     |
| `lib`                    | 92.07      | 77.30     | 100       | 92.07     |
| `routes`                 | 82.86      | 96.00     | 75.00     | 82.86     |
| **All files**            | **80.08**  | **78.07** | **60.43** | **80.08** |

The lower client folders (admin, notifications, activity, settings) are the screens that the
Playwright flows exercise end to end: E7, E11, E12 and E13 drive the admin pages, live
notifications and the activity log in a real browser. Their component-level unit coverage is lower.

## Screenshots and reports

- **Screenshots:** [docs/screenshots](docs/screenshots) holds 17 screens at 375, 768 and 1440 px, in
  light and dark. They were generated by `npm run screenshots`, which also fails if any screen
  scrolls horizontally. That check caught an overflow on the admin Users page at 375 px (an
  `sr-only` header escaping its scroll container), which is now fixed.
- **Playwright report:** `e2e/playwright-report/index.html` (`npm run report --prefix e2e`). CI
  uploads it as the `playwright-report` artifact.
- **Coverage reports:** `server/coverage/lcov-report/index.html` and `client/coverage/index.html`.
  CI uploads the server report as `server-coverage`.

## Known limitations (stated honestly)

- **Not run locally:**
  - **Firefox:** it isn't installed in this environment. CI installs it and runs every flow with
    `--project=firefox`, but I have not seen that pass.
  - **gitleaks:** the binary couldn't be downloaded here, so G11 used the built-in pattern scan.
    gitleaks runs in the CI `secrets` job.
  - **The CI workflow itself:** the repository has no commits or remote yet, so
    `.github/workflows/ci.yml` hasn't run on GitHub. Every job mirrors a command that passed
    locally.
  - **Docker images:** `docker build` could not finish in this sandbox, because build containers
    have no route to the npm registry. `npm ci` crashed with "Exit handler never called!" and, by an
    npm bug, still exited 0. Two fixes came out of that attempt:
    - both Dockerfiles now fail straight away if the install is incomplete;
    - `.dockerignore` files were added. A probe build of each context showed
      `env files: 0  node_modules dirs: 0  storage: 0`, so secrets and host installs are no longer
      sent to the daemon.

    The CI `build` job builds both images; I have not seen them build.
- **Memory headroom:** the performance check passes at 472 MB against a 512 MB limit. Uploads are
  buffered in memory before encryption (DECISIONS.md D-014). Many concurrent 50 MB uploads would
  need more RAM, or a streaming multipart parser.
- **Branch coverage:** server branches are at 75.7%, above the 70% threshold. Most of the uncovered
  branches are defensive error paths in `src/utils` (storage I/O failures).
- **The rest:** see [SECURITY.md → Known limitations](SECURITY.md#known-limitations). They are
  single-instance rate limits and notification hub, CSP `style-src 'unsafe-inline'`, downloads
  already in progress when access is revoked, and admin visibility of audit metadata.
