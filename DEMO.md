# Live demo playbook

About 12 minutes. Every step happens in the real application, with real accounts, the real API and
real encrypted storage. Nothing is faked or pre-recorded. The whole script is also automated as
Playwright test E13 (`npm run demo:rehearse`), which asserts every step and so proves that the
live demo will work.

## Before the presentation (5 minutes)

1. Start MongoDB, the API and the client:

   ```bash
   docker compose up -d
   ```

   ```bash
   npm run dev
   ```

2. Reset to the clean demo state:

   ```bash
   npm run demo:reset
   ```

   This takes about 1.5 s. It prints the four accounts, their passwords and Alice's file ids. It
   also writes `demo-files/Thesis-Final-2026.pdf`, a fresh file to drag in during Act 2.

3. Rehearse once:

   ```bash
   npm run demo:rehearse
   ```

   This plays Acts 1–8 in visible browser windows. If it is green, the live demo works. Run
   `npm run demo:reset` again afterwards.

### Cast

| Account             | Password                 | Plays             | Used to prove                                                |
| ------------------- | ------------------------ | ----------------- | ------------------------------------------------------------ |
| `alice@demo.test`   | `Alice-Demo-Pass-2026`   | Owner / sender    | Encrypted upload, sharing, permission changes, revocation    |
| `bob@demo.test`     | `Bob-Demo-Pass-2026`     | Recipient         | Authorized access, VIEW vs DOWNLOAD, instant loss of access  |
| `charlie@demo.test` | `Charlie-Demo-Pass-2026` | Unauthorized user | Rejected access attempts, account lockout                    |
| `admin@demo.test`   | `Admin-Demo-Pass-2026`   | Security auditor  | Audit log, Security Center, integrity scan, disabling a user |

Alice starts with three files: `Exam-Results-2026.pdf`, `Research-Draft.docx` and `Budget-Q4.xlsx`.
They were uploaded through the real API, so they are really encrypted. `Research-Draft.docx` is
already shared with Bob at VIEW level, so his _Shared with me_ page isn't empty.

### Screen setup

- **Left half:** a normal Chrome window, signed in as Alice.
- **Right half:** an Incognito window (or Firefox), signed in as Bob. Use separate windows, not
  tabs, because the session lives in the browser's cookies.
- **Third window** (another private window or browser): for Charlie, and later the Admin.
- **Terminal along the bottom**, in the project folder, for the demo scripts.
- **Settings:** zoom 110–125%. Everything runs on localhost, so no Wi-Fi is needed.

## The script (9.4)

| Act                                | Do                                                                                                                                                                                                                                                                                                                                                                                 | The examiner sees (and it proves)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Secure accounts** (1 min)     | Third window, `/sign-up`: register `examiner@demo.test` live with a weak password, then a strong one. Open MongoDB Compass (or run `docker exec -it securefiles-mongo mongosh securefiles --eval 'db.users.findOne({email:"examiner@demo.test"},{passwordHash:1})'`) to show the record. Then, in Charlie's window, sign in as `examiner@demo.test` with a wrong password 5 times. | The strength meter goes from _Too short_ to _Strong_, and the fields validate inline. The record holds only `$argon2id$v=19$m=65536,t=3,p=1$…`. After the 5th failure: _Too many sign-in attempts. For your security, sign-in is paused. Try again in 14:59_, with a live countdown. **Proves secure registration and login.**                                                                                                                                                                                                                                                                                          |
| **2. Encrypted upload** (2 min)    | Alice drags `demo-files/Thesis-Final-2026.pdf` onto _My files_. Open it and point at the **Encryption** card. In the terminal run `npm run demo:show-encrypted <id>` (copy the id from the URL). In the Admin window, open **Crypto log** (under Admin in the sidebar).                                                                                                            | The row moves through _Uploading → Encrypting → Secured_. The card shows AES-256-GCM, envelope keys, key version and a 64 KiB chunk size. The terminal shows the readable `%PDF-1.4` bytes next to unreadable ciphertext, the DB record with `wrappedKey: [wrapped]`, and "Master key not found in the database". The crypto log shows the 7 encryption steps for this upload: data-key fingerprint, base IV, chunking, chunk 0's nonce, AAD and tag, `%PDF` turning into random bytes, the data key wrapped under the master key, and where each part is stored. **Proves AES-256-GCM encryption and key management.** |
| **3. Controlled sharing** (2 min)  | Alice: **Share** → `bob@demo.test` → _Can view_ → Share. Bob opens _Shared with me_ and clicks **Open**: the PDF opens inside the app, with no Download. Alice changes Bob to _Can download_ in the access list. Bob clicks **Download** and opens the PDF.                                                                                                                        | Bob's bell shows a red count within a second, with no reload. His Download button is disabled at VIEW, with the tooltip "not allowed: view only". After the upgrade he gets the identical PDF. Alice sees "bob@demo.test downloaded Thesis-Final-2026.pdf". **Proves user-to-user sharing and fine-grained permissions.**                                                                                                                                                                                                                                                                                               |
| **4. Unauthorized access** (2 min) | Copy the file's URL (`/files/<id>`) from Alice's window. Sign in as Charlie and paste it. Then run `npm run demo:attack` in the terminal.                                                                                                                                                                                                                                          | Charlie gets _This page isn't available_, a 404 that doesn't confirm the file exists. Alice instantly gets a rose _Blocked: charlie@demo.test tried to open …_ alert. The terminal table lists 13 attacks: no token, forged and unsigned JWTs, expired token, IDOR, VIEW user downloading, path traversal, `.exe` renamed `.pdf`, NoSQL injection, `"role":"admin"` registration and a login burst. Every row reads **BLOCKED**. **Proves rejection of unauthorized access, IDOR and path-traversal protection, validation and rate limiting.**                                                                         |
| **5. Instant revocation** (1 min)  | Bob opens the file's details. Alice clicks **Revoke** next to Bob and confirms. Bob clicks **Download**.                                                                                                                                                                                                                                                                           | Bob gets _You no longer have access to this file_ on his very next click. The file disappears from his list, and his bell shows *alice@demo.test revoked your access to Thesis-Final-2026.pdf*. **Proves immediate revocation.**                                                                                                                                                                                                                                                                                                                                                                                        |
| **6. Tamper detection** (1 min)    | Run `npm run demo:tamper <Budget-Q4.xlsx id>` (the id is printed by `demo:reset`). Alice downloads Budget-Q4.xlsx. As Admin, open **Security Center** and click **Run integrity scan**. Afterwards, run the tamper command again to flip the byte back.                                                                                                                            | The download is refused with _Integrity check failed_, and no bytes are sent. The scan reports "1 of N files failed verification" and lists exactly Budget-Q4.xlsx in red. **Proves that authenticated encryption detects tampering.**                                                                                                                                                                                                                                                                                                                                                                                  |
| **7. Audit & monitoring** (2 min)  | As Admin: **Security Center** (tiles, 14-day chart with table view, most-targeted files), then **Activity** → _All users_ → Result = _Denied_. Click **Export CSV**. Finally open **Crypto log**.                                                                                                                                                                                  | Every action from the demo appears in order, with user, IP, user agent, result and request id. Blocked attempts are highlighted. The CSV opens in a spreadsheet. The crypto log shows _why_ each attack failed: the forged JWT's claims next to "invalid signature", Charlie's two database queries that found no match, the `{"$ne": ""}` keys that were refused, and the tampered chunk whose GCM tag didn't verify. **Proves security audit logging and monitoring.**                                                                                                                                                |
| **8. Quality proof** (1 min)       | Show `npm run verify` output (or the green CI run), `server/coverage/lcov-report/index.html` and `npm run report --prefix e2e`.                                                                                                                                                                                                                                                    | 231 passing tests: 111 server, 75 client, 13 browser flows and 32 accessibility scans, including the 34 security tests (T01–T34). Coverage above the thresholds. **Proves it is engineered and tested, not just demoed.**                                                                                                                                                                                                                                                                                                                                                                                               |

## Requirement traceability (9.5)

| Objective from the brief                | Demo act | Automated proof                       |
| --------------------------------------- | -------- | ------------------------------------- |
| Secure registration and authentication  | 1        | T01, T02, T16, T18–T20, T25, E1, E9   |
| Secure upload and storage               | 2        | T03, T12, T22–T24, E2, E8             |
| AES-256-GCM encryption                  | 2, 6     | T03, T04, T21, T28, T29, T34          |
| Sharing with specific users             | 3        | T07, T33, E3, E11                     |
| Fine-grained permissions                | 3        | T06, T09, T10, E4                     |
| Grant and revoke access                 | 3, 5     | T08, E5                               |
| Block unauthorized access and downloads | 4        | T05, T11, T13, T14, T31, T32, E6, E12 |
| Security audit logs                     | 7        | T15, E7                               |

The test names start with these IDs, so `npm run test:security -- -t T08` runs exactly one of them.
Accessibility (T30) and keyboard use (T17) are covered by `npm run test:a11y` and E10.

## Examiner questions: prepared answers (9.6)

**Q1. Why AES-256-GCM rather than AES-CBC?**
GCM is authenticated encryption. It hides the content _and_ detects any change to it. CBC only
hides it: a modified CBC ciphertext still decrypts to (corrupted) plaintext, and padding errors open
the door to padding-oracle attacks.

- We encrypt in 64 KiB chunks, each with its own 16-byte tag (`server/src/crypto/fileCipher.ts`).
- The AAD binds the file id, chunk index and last-chunk flag, so chunks cannot be edited, reordered,
  truncated or swapped between files.
- Every tag is checked before the first byte is sent (`openVerifiedPlaintext` in
  `services/files.ts`). Act 6 and T04/T34 show this.

**Q2. Where is the encryption key, and what happens if the database is stolen?**

- Each file has its own random 256-bit key (`generateDek`, `crypto/envelope.ts:33`).
- That key is stored only _wrapped_, with AES-256-GCM under the master key (`wrapKey`, line 40).
- The master key exists only in the server's environment (`MASTER_KEY`). It is never in the
  database, the code, Git or the logs, and it is validated at startup in `config/env.ts`.
- A stolen database therefore holds only wrapped keys, and a stolen disk holds only ciphertext;
  together they still can't be decrypted. `demo:show-encrypted` demonstrates this.
- `npm run key:rotate` re-wraps every key under a new master key without re-encrypting the files
  (T29).

**Q3. How is revocation immediate when tokens last 15 minutes?**
The token only says _who_ you are, not what you may access. Every file request goes through
`loadFileWithAccess` (`middleware/fileAccess.ts:63`), which looks up an unexpired `Permission` in
the database at that moment. Revoking deletes the permission, so the very next request fails
(T08, E5, Act 5). Disabling an account works the same way: `requireAuth` reloads the user's status
on every request (`middleware/auth.ts:13`, T19).

**Q4. Why return 404 instead of 403 for someone else's file?**
A 403 would confirm that the id belongs to a real file, which tells an attacker something. Our 404
is byte-for-byte the same as for a file that doesn't exist. The real reason (`NO_PERMISSION`,
`VIEW_ONLY` or `SHARE_EXPIRED`) is recorded only in the audit log, and the owner is alerted. Admin
routes return 403, because those routes are public knowledge.

**Q5. How do you prevent IDOR?**
The access condition is _inside the database query_, never applied afterwards:

- the owner query is `FileModel.findOne({ _id, owner: userId })`;
- a grantee query is `Permission.findOne({ file, grantee: userId, level: {$in: …}, $or: [no expiry, expiresAt > now] })`
  (`middleware/fileAccess.ts:68–81`).

There is no code path that loads a file by id alone and checks afterwards. Admins get no bypass.
Malformed ids are 404 too. Tests: T05, T10, E6, E12, and the IDOR row of `demo:attack`.

**Q6. How are passwords stored, and how is brute force stopped?**

- **Storage:** argon2id with 64 MiB memory, t=3, p=1 (`services/auth.ts:11`), which is above the
  OWASP minimum.
- **Unknown emails:** checked against a dummy hash, so their response time matches a real account's.
- **Rate limit:** failed sign-ins are limited to 5 per 15 minutes per IP + email
  (`middleware/rateLimit.ts`).
- **Lockout:** after 5 failures the account is locked for 15 minutes, which returns
  `429 ACCOUNT_LOCKED` with `Retry-After`, and the lock is audited (T02, E9, Act 1).
- **Messages:** errors never say whether the email exists (T25).

**Q7. Can the admin read users' files?**
No. Admins can disable accounts, read the audit log and run the integrity scan, which checks GCM
tags without returning any content. `loadFileWithAccess` has no admin bypass, so an admin
requesting a user's file gets the same 404 as anyone else, and the attempt is audited (T14).

**Q8. How do you know it works?**

- `npm run verify` runs every quality gate: lint, types, all tests, coverage, the 34 security tests,
  13 browser flows, axe on every screen in both themes, builds, the dependency audit and the secret
  scan.
- The results, with real output, are in [VERIFICATION.md](VERIFICATION.md), and CI runs the same
  gates on every push.
- This whole demo is itself a test (E13).

## Fail-safes (9.7)

- **Reset:** `npm run demo:reset` restores a clean demo state in about 1.5 s at any point. Then
  sign the windows in again.
- **Automatic run:** `npm run demo:rehearse` runs the whole demo in visible windows if a live step
  fails.
- **Backup video:** record a full run before the presentation. Run
  `npm run demo:rehearse` with screen recording on, or play `e2e/test-results/**/video.webm` after
  `npx playwright test --project=rehearse --video=on`.
- **Offline:** everything runs on localhost (Docker MongoDB, self-hosted fonts, no CDN), so the demo
  doesn't depend on Wi-Fi.
- **Rate limits:** if four windows plus the scripts hit the global limit, check that `server/.env`
  has `RATE_LIMIT_GLOBAL_MAX=3000`, which is the `.env.example` value, and restart the API.
- **A stuck lockout:** Act 1 deliberately locks the account you registered live, not Charlie, so
  Charlie can still sign in for Act 4. If the wrong account gets locked, wait 15 minutes or run
  `npm run demo:reset`.
