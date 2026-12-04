# Testing

There are four layers of tests: server (Jest + Supertest), client (Vitest + Testing Library + MSW),
end-to-end (Playwright, Chromium and Firefox) and accessibility (axe in Playwright and Vitest).
`npm run verify` runs all of them as gates G2–G11. The latest results are in
[VERIFICATION.md](VERIFICATION.md).

## Quick reference

| Suite                         | Command                    | Needs                         | Time   |
| ----------------------------- | -------------------------- | ----------------------------- | ------ |
| Everything (G2–G11)           | `npm run verify`           | Docker Mongo running          | ~6 min |
| Server unit + integration     | `npm test --prefix server` | nothing (in-memory MongoDB)   | ~40 s  |
| Server security tests T01–T34 | `npm run test:security`    | nothing                       | ~30 s  |
| Client                        | `npm test --prefix client` | nothing                       | ~20 s  |
| Coverage (both)               | `npm run test:coverage`    | nothing                       | ~1 min |
| End-to-end E1–E12             | `npm run test:e2e`         | Docker Mongo running          | ~2 min |
| Demo rehearsal E13            | `npm run demo:rehearse`    | the dev stack (`npm run dev`) | ~1 min |
| Accessibility T30             | `npm run test:a11y`        | Docker Mongo running          | ~2 min |
| Against production builds     | `npm run test:e2e:prod`    | Docker Mongo running          | ~3 min |
| Performance (Section 6.3)     | `npm run perf:check`       | Docker Mongo + `server/.env`  | ~10 s  |

Reports:

- Server coverage: `server/coverage/lcov-report/index.html`
- Client coverage: `client/coverage/index.html`
- Playwright: `e2e/playwright-report/index.html` (open it with `npm run report --prefix e2e`)

## Server (`server/tests`)

- **Unit tests** (`tests/unit`):
  - crypto: AES-GCM round trips, unique IVs, wrong-AAD and wrong-key failures, chunk tampering,
    reordering and truncation, key wrapping;
  - environment validation: every rule, and errors never print values;
  - NoSQL operator rejection.
- **Integration tests** (`tests/integration`) drive the real Express app through Supertest against
  a real MongoDB and a temporary storage directory. They cover every route in [API.md](API.md),
  including the error codes.
- **Security tests T01–T34:** each test's name starts with its ID, for example
  `T05: Bob downloading Alice’s file without a share gets 404 and ACCESS_DENIED is logged`.
  `npm run test:security` runs exactly these (`jest -t "T[0-3][0-9]"`). Two IDs are proved in
  the browser instead, because they are about the interface: T17 (keyboard) is the Playwright test
  `E10 / T17`, and T30 (axe) is `a11y.spec.ts`.
- **Test data:**
  - `tests/fixtures.ts` builds users and files through the real API. Users are registered, signed
    in and upload real files, so tests exercise the same paths as production.
  - Each test file starts from an empty database.
  - The KEK and JWT secrets are random per run (`tests/setupEnv.ts`).
- **Database:** `tests/globalSetup.ts` starts `mongodb-memory-server`, unless `MONGODB_URI_TEST`
  is set. CI sets it to a `mongo:7` service container.

## Client (`client/tests`)

| File                                              | Covers                                                                                                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth-flow.test.tsx`                              | Route guards, sign-in validation, wrong password, lockout countdown, safe return path (off-site `next` ignored), sign-up strength and mismatch, the refresh interceptor (retry once, end session, keep return path)                              |
| `files-flow.test.tsx`                             | Upload to _Secured_, upload error and retry, share dialog validation and submit, revoke confirmation, VIEW-only download disabled, VIEW-only **Open** shows the file in the viewer (disabled for Word), empty and error states, Activity filters |
| `dashboards.test.tsx`                             | Overview figures, the overview error state, Security Center chart ↔ table view                                                                                                                                                                   |
| `components.test.tsx`                             | Design-system primitives: button, form field, password toggle, confirm dialog, avatar group, progress, disabled tooltip                                                                                                                          |
| `a11y.test.tsx`                                   | axe on rendered components                                                                                                                                                                                                                       |
| `lib.test.ts`, `format.test.ts`, `theme.test.tsx` | Audit descriptions, return-path safety, share summaries, `Content-Disposition` parsing, password strength, SSE parser, notification links, formatters, theme persistence                                                                         |

- **Test data:** `tests/msw.tsx` defines the MSW request handlers and fixture factories
  (`fileItem()`, `sharedFile()`, `paged()`). Unhandled requests fail the test.
- **Rendering:** `renderApp(path)` renders the real route tree with every provider, so the tests go
  through real routing, guards and React Query.
- **Upload mock:** one exception, explained in DECISIONS.md D-021. `uploadFile` is replaced by a
  fetch-based fake, because MSW cannot intercept XHR with a `FormData` body in jsdom.

## End-to-end (`e2e/`)

Playwright starts an isolated stack:

- API on :4100 and client on :5174;
- database `vaultline_e2e` and `storage-e2e/`;
- secrets derived just for tests.

`global-setup.ts` then runs `demo:reset` on that stack, so every run starts from the same demo
state as the live demo. Your dev database is never touched.

| Test                     | Flow                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e01-auth` E1, E9        | Register → sign in → sign out; brute force → lockout message with countdown                                                                              |
| `e02-upload` E2, E8      | Upload a PDF → appears in My Files marked encrypted; a forbidden file type → friendly error                                                              |
| `e03-sharing` E3–E5      | Share DOWNLOAD → Bob gets identical bytes; change to VIEW → button disabled, URL 404, but **Open** draws the PDF in the viewer (E4b); revoke → gone, 404 |
| `e06-idor` E6, E12       | Bob opens Alice's file id → 404 page, `ACCESS_DENIED` in Alice's activity; Charlie tries → Alice gets a live alert                                       |
| `e07-admin` E7           | Admin reviews the global audit log, disables Bob → Bob is signed out → re-enabled                                                                        |
| `e10-keyboard` E10 / T17 | Upload, share and revoke with the keyboard only                                                                                                          |
| `e11-live` E11           | Bob's bell lights up without a reload; Alice is told live when Bob downloads                                                                             |
| `rehearse` E13           | The whole demo, Acts 1–8, in four browser windows, with the real demo scripts                                                                            |
| `a11y` T30               | axe (WCAG 2.0/2.1 A + AA) on 17 screens in light and dark; fails on serious/critical                                                                     |
| `production` (G9)        | Production builds: CSP and security headers present, no console errors                                                                                   |
| `screenshots`            | Every screen at 375/768/1440 px in both themes; fails on horizontal overflow                                                                             |

Modes:

- **Default:** dev servers (`tsx`, `vite`).
- **`E2E_PROD=1`:** `npm run build`, then `node dist/server.js` and `vite preview`, with the
  production CSP. CI uses this mode.
- **`E2E_EXTERNAL=1`:** uses the already-running dev stack (5173/4000). `demo:rehearse` uses this.
- **`E2E_SKIP_RESET=1`:** keeps the current data.

Firefox: CI installs it and runs the same flows with `--project=firefox`. Locally, run
`npx playwright install firefox` and then `npm run test:all-browsers --prefix e2e`.

## Writing a new test

- **Server security behaviour:** add an `it('Txx: …')` in the matching integration file. Use the
  helpers in `tests/fixtures.ts`.
- **Client behaviour:** use `renderApp('/path')` from `tests/msw.tsx`, and override one handler with
  `server.use(...)`.
- **A user journey:** add a spec in `e2e/tests`. Use `openAs(browser, 'alice', '/files')` for a
  signed-in window, and finish with `expectAccessible(page, label)` when the test shows a new screen.
