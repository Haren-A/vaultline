# API reference

Base path `/api`. JSON in and out, except uploads (multipart), downloads and previews (file bytes), the CSV export,
the integrity scan (NDJSON stream) and notifications (Server-Sent Events). The examples below were
captured from the running server against the demo data (`npm run demo:reset`); tokens are shortened.

## Conventions

**Authentication.** `POST /api/auth/login` returns a 15-minute access token in the body and sets a
7-day refresh token as a cookie: `vl_rt`, `HttpOnly; Secure; SameSite=Strict; Path=/api`. Send the
access token as `Authorization: Bearer <token>`. The client keeps it in memory only. On a 401 it
calls `POST /api/auth/refresh` once and retries. Each refresh rotates the cookie. Reusing an old
refresh token revokes that whole session family.

**Errors.** Every error has the same shape. `requestId` matches the `X-Request-Id` response header
and the audit log.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid",
    "requestId": "e33b885f-…",
    "details": [{ "path": "email", "message": "Enter a valid email address" }]
  }
}
```

| Status | `code`                                               | When                                                                                                                      |
| ------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`                                   | Invalid body/query (zod) with `details`; any `$` or `.` key (NoSQL operators); bad JSON                                   |
| 401    | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `TOKEN_REUSE` | Missing/invalid/expired token or disabled account; wrong email or password (one message for both); reused refresh token   |
| 403    | `FORBIDDEN`                                          | Non-admin on an admin route; origin not in `CORS_ORIGINS`                                                                 |
| 404    | `NOT_FOUND`                                          | Unknown route or id, **and** any file you may not access at the requested level (never 403, so existence is not revealed) |
| 409    | `CONFLICT`                                           | Sharing with someone who already has access                                                                               |
| 413    | `PAYLOAD_TOO_LARGE`                                  | File over `MAX_FILE_SIZE_MB`, upload past the storage quota, JSON body over 100 kB                                        |
| 415    | `UNSUPPORTED_MEDIA_TYPE`                             | File type not allowed, or the extension does not match the real (magic-byte) type                                         |
| 422    | `INTEGRITY_FAILURE`                                  | Stored ciphertext failed its GCM authentication check; nothing was sent                                                   |
| 429    | `ACCOUNT_LOCKED`, `RATE_LIMITED`                     | Sign-in lockout or rate limit. `Retry-After` header and `retryAfterSeconds` in the body                                   |
| 500    | `INTERNAL_ERROR`                                     | Unexpected error. Generic message; no stack trace in production                                                           |

**Rate limits** (per 15 minutes unless noted; all return 429 + `Retry-After` and write a
`RATE_LIMITED` audit entry): every `/api` route 300 per IP (`RATE_LIMIT_GLOBAL_MAX`); failed
sign-ins 5 per IP + email; registration 10 per IP; lookups 30 per IP; uploads 30 per IP per hour.
Five wrong passwords also lock the account for 15 minutes (`ACCOUNT_LOCKED`).

**Ids** are 24-character hex strings. A malformed id is a 404, like an unknown one.

---

## Health

### `GET /api/health`

No authentication. `200 {"status":"ok","database":"up","uptimeSeconds":3559}`, or `503` with
`"database":"down"`.

## Authentication

### `POST /api/auth/register`

```json
{ "email": "dana@demo.test", "password": "Dana-Example-Pass-2026" }
```

`201 {"message":"Account created. You can sign in now."}`. The response is the same when the email
is already registered, so registration cannot be used to discover accounts. Passwords need 12–128
characters and are stored only as argon2id hashes. Extra fields such as `"role":"admin"` are ignored;
every account starts as `user`. Errors: 400, 429.

### `POST /api/auth/login`

```json
{ "email": "alice@demo.test", "password": "Alice-Demo-Pass-2026" }
```

`200`, plus a `Set-Cookie: vl_rt=…; Max-Age=604800; Path=/api; HttpOnly; Secure; SameSite=Strict` header:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs…",
  "expiresIn": 900,
  "user": {
    "id": "6b11277a6b08f612ca2aa5fc",
    "email": "alice@demo.test",
    "role": "user",
    "status": "active",
    "lastLoginAt": "2026-12-03T09:00:38.777Z",
    "storageUsed": 4361,
    "createdAt": "2026-12-03T08:25:30.612Z"
  }
}
```

Errors: `401 INVALID_CREDENTIALS` (the same message for an unknown email or a wrong password,
with the same timing); `400` for `{"email":{"$ne":""}}`; `429 ACCOUNT_LOCKED` once the account is
locked or the per-IP+email limit is hit.

### `POST /api/auth/refresh`

Reads the `vl_rt` cookie. Returns `200 {accessToken, expiresIn, user}` and a **new** cookie. Errors:
`401 UNAUTHORIZED` (missing, expired or revoked); `401 TOKEN_REUSE` (a rotated-out token was
replayed, so the whole family is revoked and audited).

### `POST /api/auth/logout`

Revokes the current session family and clears the cookie. `204`.

### `GET /api/auth/me`

`200 {"user": {…, "quota": 1073741824}}`. Error: 401.

### `POST /api/auth/change-password`

```json
{ "currentPassword": "Alice-Demo-Pass-2026", "newPassword": "Another-Long-Pass-2026" }
```

`200 {accessToken, expiresIn}` plus a new cookie. Every **other** session is signed out. Errors:
`400` with `details[0].path = "currentPassword"` when the current password is wrong, or when the
new password is too short.

## Sessions

### `GET /api/sessions`

The signed-in user's active sessions:
`200 {"items":[{"id","ip","userAgent","lastUsedAt","createdAt","current":true}]}`.

### `DELETE /api/sessions/:id`

Signs that session out everywhere it was used. `204`. Another user's session id gives `404`.

## Files

### `POST /api/files`

`multipart/form-data` with one field `file`. The server checks the size, the quota and the real
file type, then encrypts the file (AES-256-GCM, per-file key wrapped by the master key) in 64 KiB
authenticated chunks. Allowed types: PDF, PNG, JPEG, plain text, DOCX, XLSX, PPTX, ZIP.

`201`:

```json
{
  "file": {
    "id": "6b11358f7920a2eb9d8301ed",
    "owner": "6b11277a6b08f612ca2aa5fc",
    "originalName": "Notes.txt",
    "mimeType": "text/plain",
    "size": 25,
    "encryptedSize": 41,
    "keyVersion": 1,
    "chunkSize": 65536,
    "integrityStatus": "OK",
    "lastIntegrityCheckAt": "2026-12-03T09:25:35.711Z",
    "createdAt": "…",
    "updatedAt": "…",
    "access": "OWNER",
    "sharedWith": []
  }
}
```

Key material (`wrappedKey`, IVs, tags, storage name) is never returned. Errors:

```json
{
  "error": {
    "code": "UNSUPPORTED_MEDIA_TYPE",
    "message": "This file type isn’t allowed. Upload a PDF, image (PNG or JPEG), text, Word, Excel, PowerPoint or ZIP file."
  }
}
```

Also `413 PAYLOAD_TOO_LARGE` (file size or quota) and `429`. Every rejection writes `UPLOAD_REJECTED`.

### `GET /api/files`

Your own files. Query: `q` (name contains, ≤ 100 chars), `sort` (`name`, `size`, `createdAt`, each
optionally prefixed with `-`; default `-createdAt`), `type` (`pdf|image|text|office|zip`),
`page` (default 1), `limit` (1–100, default 20).

`200 {"items":[FileItem…],"total":1,"page":1,"limit":20}`. Each item includes `sharedWith` as
`[{email, level, expiresAt}]`.

### `GET /api/files/shared`

Files shared with you that have not expired:

```json
{
  "items": [
    {
      "id": "6b11358f…",
      "originalName": "Notes-Q4.txt",
      "mimeType": "text/plain",
      "size": 25,
      "integrityStatus": "OK",
      "owner": { "id": "6b11277a…", "email": "alice@demo.test" },
      "permission": {
        "id": "6b11358f…",
        "level": "DOWNLOAD",
        "expiresAt": "2027-01-31T23:59:59.999Z",
        "sharedAt": "…"
      }
    }
  ]
}
```

### `GET /api/files/:id`

Available to the owner, or to anyone with an active VIEW or DOWNLOAD share. Returns
`200 {"file": FileDetail}`, where FileDetail contains:

- `owner {id, email}`
- `access` (`OWNER`, `VIEW` or `DOWNLOAD`)
- `encryption {algorithm:"AES-256-GCM", mode, keyVersion, chunkSize, encryptedSize, integrityStatus, lastIntegrityCheckAt}`
- `permission {level, expiresAt}`, for recipients only

Anyone else gets `404`, which is also written to the audit log as `ACCESS_DENIED`; the owner gets a
live `SECURITY_ALERT`.

### `GET /api/files/:id/download`

Needs ownership or a DOWNLOAD share. The first chunk's tag is verified before any byte is sent.

```
200  Content-Type: text/plain
     Content-Disposition: attachment; filename="Notes-Q4.txt"; filename*=UTF-8''Notes-Q4.txt
     Cache-Control: no-store
     X-Content-Type-Options: nosniff
```

Errors:

- `404`: no access, or VIEW only. Audited as `ACCESS_DENIED` with reason `VIEW_ONLY`, and the owner is alerted.
- `422 INTEGRITY_FAILURE`: the stored file was modified. Audited, the owner is alerted, and the file is flagged.

### `GET /api/files/:id/preview`

Shows the file inside the app. Needs ownership or any unexpired share, VIEW included: this is how a
view-only recipient reads a file. Works for PDF, PNG, JPEG and plain text. Every chunk is verified
exactly as for a download.

```
200  Content-Type: application/pdf
     Content-Disposition: inline
     Cache-Control: no-store
     Content-Security-Policy: sandbox; default-src 'none'
     X-Content-Type-Options: nosniff
```

Audited as `FILE_VIEW` with `meta.access` (`OWNER`, `VIEW` or `DOWNLOAD`). The client draws the
bytes itself (pdf.js on canvases, or an `<img>` / `<pre>`) and offers no save or print control.

Errors:

- `404`: no access. Audited as `ACCESS_DENIED`, and the owner is alerted.
- `415 UNSUPPORTED_MEDIA_TYPE`: the file type can't be previewed (Word, Excel, PowerPoint, ZIP).
- `422 INTEGRITY_FAILURE`: as for a download.

### `PATCH /api/files/:id`

Owner only. Body `{"name":"Notes-Q4.txt"}`. The name is sanitised (path segments, control and
bidirectional characters are removed) and the extension must stay the same. Returns
`200 {"file": FileItem}`. Errors: 400, 404.

### `DELETE /api/files/:id`

Owner only. Removes the record, its shares, its notifications and the ciphertext on disk, and gives
the storage quota back. `204`. Error: 404.

### `GET /api/files/:id/activity`

Owner only. The last 50 audit entries for the file: `200 {"items":[AuditEntry…]}`.

## Sharing (permissions)

Every route here is owner only. Anyone else, including a recipient trying to re-share, gets `404`.

### `GET /api/files/:id/permissions`

```json
{
  "items": [
    {
      "id": "6b11358f7920a2eb9d830219",
      "level": "VIEW",
      "expiresAt": null,
      "expired": false,
      "createdAt": "…",
      "updatedAt": "…",
      "grantee": { "id": "6b11277a6b08f612ca2aa601", "email": "bob@demo.test" }
    }
  ]
}
```

### `POST /api/files/:id/permissions`

```json
{ "email": "bob@demo.test", "level": "VIEW", "expiresAt": null }
```

`level` is `VIEW` or `DOWNLOAD`. `expiresAt` is optional and must be a future ISO date. Returns
`201 {"permission": {…}}`. The recipient gets a `SHARE_RECEIVED` notification. Errors:

- `400`: unknown or inactive email, or yourself.
- `409`: the person already has access:

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "bob@demo.test already has access. Change their permission instead."
  }
}
```

### `PATCH /api/files/:id/permissions/:pid`

```json
{ "level": "DOWNLOAD", "expiresAt": "2027-01-31T23:59:59.999Z" }
```

`200 {"permission": {…}}`. The recipient gets `PERMISSION_CHANGED`. The change applies on their
very next request, because permissions are read from the database every time and never stored in the token.

### `DELETE /api/files/:id/permissions/:pid`

`204`. Access ends immediately: the next request for the file returns `404`. A download that has already started is not cut off. The recipient
gets `ACCESS_REVOKED`.

## Users

### `GET /api/users/lookup?email=bob%40demo.test`

Used by the share dialog. `200 {"user":{"id":"6b11277a…","email":"bob@demo.test","self":false}}`;
`404` when there is no active account with that email. Rate limited to 30 per 15 minutes.

## Notifications

### `GET /api/notifications?limit=50&page=1`

```json
{
  "items": [
    {
      "id": "6b11358f…",
      "type": "PERMISSION_CHANGED",
      "file": "6b11358f…",
      "actor": "6b11277a…",
      "message": "alice@demo.test changed your access to Notes-Q4.txt: you can download until 2027-01-31",
      "readAt": null,
      "createdAt": "…",
      "recipient": "6b11277a…"
    }
  ],
  "total": 3,
  "unreadCount": 2,
  "page": 1,
  "limit": 2
}
```

`type` is one of `SHARE_RECEIVED`, `PERMISSION_CHANGED`, `ACCESS_REVOKED`, `SHARE_EXPIRING`,
`FILE_DOWNLOADED` or `SECURITY_ALERT`.

### `PATCH /api/notifications/:id/read`

`200 {"notification": {…}}`. Someone else's notification gives `404`.

### `POST /api/notifications/read-all`

`200 {"updated": 2}`.

### `GET /api/notifications/stream`

A Server-Sent Events stream, authenticated with the `Authorization` header. The client reads it
with `fetch`, because `EventSource` can't send headers. Without a valid token it returns `401`.

```
retry: 3000

event: ready
data: {"at":"2026-12-03T09:25:35.000Z"}

event: notification
data: {"id":"…","type":"SHARE_RECEIVED","message":"alice@demo.test shared Notes-Q4.txt with you (can view)",…}

: keep-alive            (every 25 s)

event: signed-out       (the account was disabled or its sessions revoked; the stream then closes)
data: {}
```

## Activity and dashboard

### `GET /api/audit`

Your own activity: entries where you are the actor, the file owner or the target. Query:

- `action`: any audit action
- `result`: `ALLOWED` or `DENIED`
- `from` and `to`: dates
- `user`: email contains
- `page` and `limit` (default 25, maximum 100)

```json
{
  "items": [
    {
      "id": "6b11358f…",
      "action": "ACCESS_DENIED",
      "result": "DENIED",
      "actor": "6b11277a…",
      "actorEmail": "bob@demo.test",
      "file": "6b11358f…",
      "fileName": "Notes-Q4.txt",
      "fileOwner": "6b11277a…",
      "targetUser": null,
      "targetEmail": null,
      "ip": "127.0.0.1",
      "userAgent": "Mozilla/5.0 …",
      "meta": { "reason": "VIEW_ONLY", "method": "GET", "path": "/api/files/6b11358f…/download" },
      "requestId": "587ae6b5-…",
      "createdAt": "2026-12-03T09:25:35.808Z"
    }
  ],
  "total": 2,
  "page": 1,
  "limit": 2
}
```

### `GET /api/stats`

Overview figures for the signed-in user, all computed from real records:

- `files`, `outgoingShares`, `sharedWithMe`, `securityEvents7d`: each `{count, trend[7]}`
- `storage {used, quota}`
- `recentActivity[8]`, `recentlyShared[5]`, `deniedAttempts[5]`

## Admin (role `admin`; anyone else gets `403 FORBIDDEN`, audited)

### `GET /api/admin/users?q=&page=&limit=`

`200 {"items":[{…User, "locked": false, "fileCount": 3}],"total","page","limit"}`.

### `PATCH /api/admin/users/:id`

Body `{"status":"disabled"}` or `{"status":"active"}`. Disabling revokes every refresh token and
closes the user's live stream, which receives `signed-out`. Their still-valid access token stops
working on the next request, because `requireAuth` reloads the status every time. Enabling also
clears a lockout. Returns `200 {"user": {…}}`. Changing your own status is `400`.

### `GET /api/admin/audit`

The global audit log, with the same filters as `/api/audit`. With `format=csv` it returns
`text/csv` as an attachment (`audit-log-YYYY-MM-DD.csv`), up to 10,000 rows:

```
createdAt,action,result,actorEmail,fileName,targetEmail,ip,userAgent,requestId,meta
"2026-12-03T09:25:35.913Z","ACCESS_DENIED","DENIED","alice@demo.test","","","127.0.0.1","node","3e0e758f-…","{""reason"":""ROLE"",""path"":""/api/admin/users""}"
```

Cells that start with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets don't run them as formulas.

### `GET /api/admin/traces`

The crypto log, admin only: a step-by-step record of what the security machinery did for every
account. Regular users have no route to it (`/api/traces` does not exist) and get `403` here.
Traces expire after 7 days. Read-only; `Cache-Control: no-store`. Query:

- `kind`: `PASSWORD_HASHED`, `SIGNED_IN`, `SIGN_IN_FAILED`, `SESSION_ROTATED`,
  `TOKEN_REUSE_DETECTED`, `FILE_ENCRYPTED`, `FILE_DECRYPTED`, `INTEGRITY_FAILED`,
  `ACCESS_CHECK_FAILED`, `UPLOAD_REJECTED`, `SHARE_GRANTED`, `SHARE_CHANGED`, `SHARE_REVOKED`,
  `TOKEN_REJECTED`, `ROLE_CHECK_FAILED` or `INPUT_REJECTED`
- `file`: a file id
- `user`: an email or user id; matches the actor or the file owner
- `page` and `limit` (default 20, maximum 100)

```json
{
  "items": [
    {
      "id": "6b1140aa…",
      "kind": "FILE_ENCRYPTED",
      "title": "Encrypted Thesis-Final-2026.pdf",
      "actor": "6b11277a…",
      "actorEmail": "alice@demo.test",
      "file": "6b11358f…",
      "fileName": "Thesis-Final-2026.pdf",
      "fileOwner": "6b11277a…",
      "steps": [
        {
          "label": "1. Data key (DEK) generated",
          "value": "256-bit random key from the OS CSPRNG (crypto.randomBytes(32)). Fingerprint 3f9a 0c12 77de 41b8",
          "note": "New key for this file only. The fingerprint is SHA-256(key), first 8 bytes: it identifies the key without revealing it."
        }
      ],
      "durationMs": 6.4,
      "requestId": "587ae6b5-…",
      "ip": "127.0.0.1",
      "createdAt": "2026-12-04T09:25:35.808Z"
    }
  ],
  "total": 14,
  "page": 1,
  "limit": 20
}
```

Traces contain only public values; see [SECURITY.md](SECURITY.md#crypto-log).

Traces with no actor are included: `TOKEN_REJECTED` (a forged, unsigned or tampered access token)
and `INPUT_REJECTED` (NoSQL operator keys). The identity claimed inside an unverified token is
never used to attribute a trace.

### `GET /api/admin/security`

```json
{ "tiles": { "blockedToday": 8, "failedLoginsToday": 6, "lockedAccounts": 0, "failedIntegrity": 1, "totalFiles": 4, "users": 6 },
  "deniedSeries": [ { "day": "2026-12-03", "denied": 14, "failedLogins": 6 } ],
  "mostTargeted": [ { "fileId": "…", "fileName": "Exam-Results-2026.pdf", "count": 5, "lastAttemptAt": "…", "ownerEmail": "alice@demo.test" } ],
  "recentDenied": [ AuditEntry… ] }
```

`deniedSeries` always covers the last 14 days.

### `POST /api/admin/integrity-scan`

Streams NDJSON while it re-verifies every chunk tag of every stored file. Nothing is decrypted to
disk, and nothing is sent to the admin.

```
{"type":"progress","done":1,"total":4}
…
{"type":"result","scanned":4,"ok":3,"failed":[{"id":"…","name":"Budget-Q4.xlsx","ownerEmail":"alice@demo.test","reason":"TAG_MISMATCH"}],"durationMs":41}
```

`reason` is `TAG_MISMATCH`, `MISSING` or `KEY_UNAVAILABLE`. Each failure is written as an
`INTEGRITY_FAILURE` audit entry, and the file is flagged.
