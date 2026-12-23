# ASTU-EPMS — Workstream 04T Technical Blocker & Caveat Assessment

**Document ID:** `ASTU-EPMS-WS04T-ASSESSMENT`  
**Date Prepared:** 2026-12-23  
**Git Baseline:** `main` HEAD `6e3a1f8f8fd35f65b15bc91c0efb7ae0d858341a` | Frozen App Baseline: `6696093`  
**Audit Method:** Direct source, lockfile, schema, and non-destructive CLI inspection (zero code/DB modifications, zero production connections)

---

## 1. `WS04-003` — Profile Image Storage ([lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js), [app/api/uploads/profiles/[filename]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/uploads/profiles/%5Bfilename%5D/route.js), [app/api/new-user/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/new-user/route.js))

- **Observed Implementation:**
  - `saveProfileImage(file)` validates `file.size <= 2 * 1024 * 1024` (`2MB`), allowed MIME (`image/jpeg`, `image/png`, `image/webp`), and matching magic bytes (`FF D8 FF`, `89 50 4E 47`, `RIFF....WEBP`), then writes `<crypto.randomUUID()>.<ext>` locally to `path.join(process.cwd(), 'public', 'uploads', 'profiles')` and returns `/api/uploads/profiles/<uuid>.<ext>`.
  - Only `POST /api/new-user` calls `saveProfileImage(photo)` (`L163`). `GET /api/uploads/profiles/[filename]` requires `requireAuth()`, validates `UUID_FILE_REGEX`, checks `path.resolve` containment under `public/uploads/profiles`, reads from local disk, and sets `X-Content-Type-Options: nosniff` + `Cache-Control: private, max-age=3600`.
- **Technical Assessment:**
  - **Multi-Instance & Staging Suitability:** Unsuitable for ephemeral container deployments or multi-instance staging/production unless backed by a shared RWX POSIX volume across every container (`SBR-B5`). Without shared storage, avatars uploaded on instance A return `404` from instance B and vanish on container replacement.
  - **Auth, Validation, Deletion & Backup:** Magic-byte validation, `2MB` cap, and path-traversal guards are solid. However: (1) any authenticated user knowing a UUID URL can read the photo; (2) no avatar delete/update endpoint exists; (3) MongoDB backups (`mongodump` / Atlas snapshots) exclude local filesystem avatars unless paired with filesystem/PVC snapshots or migrated to S3.
  - **Newly Observed Gap (`WS04T-008`):** `app/api/new-user/route.js` calls `saveProfileImage(photo)` at `L163` *before* `withTransaction` (`L183`) persists the `User` and `EmploymentAssignment` documents, with no rollback `fs.unlink` on transaction failure — risking orphaned disk files.
- **Change Options (Awaiting Decision C):** Option A (no code change): ICT supplies RWX persistent POSIX mount + volume backups at `public/uploads/profiles`. Option B (authorized PR): extend storage adapter (`S3ObjectStorageAdapter` with `profiles/` prefix, streaming `GET`, orphan rollback on tx fail, optional delete hook).

---

## 2. `WS04-004` — Authentication Rate Limiting ([lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js), [app/api/auth/register/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/register/route.js), [app/api/auth/change-password/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/change-password/route.js))

- **Observed Implementation:**
  - `/api/auth/[...nextauth]` (`/callback/credentials`), `/api/auth/forgot-password`, and `/api/auth/reset-password` call `await checkDistributedRateLimit(...)`, which issues an atomic single-round-trip Redis HTTP `/pipeline` (`INCR`, `PEXPIRE ... NX`, `PTTL`) keyed by `extractTrustedClientIp()` (`TRUST_PROXY` / `TRUSTED_PROXY_COUNT`) and SHA-256 `getAccountRateLimitKey()`, and **fails closed** (`429`) when `REDIS_STRICT_MODE=true` in `NODE_ENV=production` if Redis is unconfigured or unreachable.
  - **Defects Confirmed:** `app/api/auth/register/route.js` (`L23`) and `app/api/auth/change-password/route.js` (`L13`) still call synchronous in-memory `checkRateLimit(...)` (`buckets` `Map`, max `10000` keys). Moreover, `/register` throttles strictly by IP (`getClientKey(request, 'register')`) with no normalized account/email hash key, whereas `/change-password` runs `await requireAuth()` before rate checking (`chgpw:${auth.user._id}`).
  - **Test Coverage Check (`tests/security-auth.test.mjs`, `phase04e-infra-security.test.mjs`):** `phase04e-infra-security.test.mjs` exercises `checkDistributedRateLimit`, `extractTrustedClientIp`, `TRUST_PROXY`, Redis-down fail-closed, and `/callback/credentials` + `/forgot-password` limits; `security-auth.test.mjs` tests `/register` and `/change-password` functionally, with **zero** tests for distributed throttling, concurrent bursts, or Redis outage fail-closed behavior on `/register` or `/change-password`.
- **Technical Recommendation (Awaiting Decision D):** Authorize a bounded maintenance PR switching both routes to `await checkDistributedRateLimit(...)` (adding normalized SHA-256 account-email throttling on `/register` plus concurrent burst, header-spoof, and `REDIS_STRICT_MODE=true` fail-closed tests) unless Owner explicitly accepts single-node/sticky staging triage risk temporarily.

---

## 3. `WS04-005` — S3 Endpoint Parsing & URI Decoding ([lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js))

- **Observed Implementation:** `validateAndParseS3Endpoint()` (`L24-69`) verifies `new URL(...)`, enforces HTTPS (unless loopback or `S3_ALLOW_INSECURE_HTTP=true`), forbids embedded credentials (`parsed.username`/`password`), query parameters, hash fragments, and path traversal (`..` / `\`), then parses `normalizedBasePath` via:
  ```js
  .map((seg) => encodeRfc3986(decodeURIComponent(seg)))
  ```
- **Vulnerability Analysis:** Malformed percent sequences (e.g., `https://s3.astu.local/bad%ZZ`) pass Node's WHATWG `new URL(...)` parser cleanly and subsequently trigger an **uncaught `URIError: URI malformed`** inside `decodeURIComponent(seg)`, throwing a raw `URIError` from `S3ObjectStorageAdapter` construction / `buildSignedS3Request()`. Embedded credentials are rejected earlier (`L43`) and secrets are not appended to error messages; however, unhandled `URIError` inside runtime route calls degrades cleanly only via generic 500 error trapping rather than explicit config validation.
- **Specified Remediation (Awaiting Decision E):** Option A: enforce valid `S3_ENDPOINT` syntax during staging preflight. Option B (authorized PR): wrap `decodeURIComponent(seg)` in `try/catch` throwing a controlled sanitized `Error('S3 endpoint base path contains invalid percent-encoding')` (never echoing raw secrets/credentials) and add unit tests in `tests/phase04e-infra-security.test.mjs` covering `%ZZ`, `..`, `\`, embedded creds, and non-HTTPS rejection.

---

## 4. `WS04-006` — Database Index Inventory & DBA-11 Discrepancy ([models/*.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models), [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md))

- **Verified Model Schema Index Count (Zero-DB ESM Inspection at `6e3a1f8`):**
  - `AuditLog`: `6` | `Department`: `5` | `EmploymentAssignment`: `3` | `Evaluation`: `10` | `EvaluationAppeal`: `4` | `EvaluationAssignment`: `4` | `EvaluationCycle`: `4` | `EvaluationEvidence`: `5` | `EvaluationTemplate`: `4` | `Notification`: `2` | `PasswordResetToken`: `4` | `Task`: `5` | `Team`: `5` | `User`: `8`
  - **Programmatic Total:** **`14` models, `69` schema-declared indexes** (matching [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md#L12) and [workstream_02_execution_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_02_execution_report.md#L13)).
- **Discrepancy Confirmed:** [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md#L43) (`DBA-11`, `L43`) still reads `` `62` declared schema indexes ``.
- **Controlled Amendment:** Update `DBA-11` (`L43`) `62` -> `69` after doc approval without modifying closed Phase 04E files, `models/*.js`, or running `syncIndexes()`.

---

## 5. `WS04-007` — Dependency Graph, Lint & Production Configuration Safeguards

- **Dependency Graph (`package.json`, `package-lock.json`, `npm ls next-auth nodemailer --omit=dev`):**
  - `next-auth@4.24.15` declares optional peer `"nodemailer": "^7.0.7"` (`"optional": true` in `package-lock.json`), conflicting only in `npm ls` (`ELSPROBLEMS`) with explicitly upgraded `nodemailer@10.6.7`. Since [lib/authOptions.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js) registers only `CredentialsProvider` (`EmailProvider` is not imported), runtime impact is zero while keeping email CVE fixes intact.
  - **Audit Boundary (`WS04T-009`):** `npm audit --omit=dev` failed DNS lookup in this offline sandbox (`ENOTFOUND registry.npmjs.org`); live `0 vulnerabilities` certification **must** execute cleanly during connected staging container builds.
- **Lint Status (`npm run lint`):** Exited `0` with `0` errors and `1` pre-existing warning at `components/ui/select.jsx:10:9` (`const items = []` recreated each render inside `Select` triggering `react-hooks/exhaustive-deps` at `L23`). Justification: low-risk pre-existing UI component behavior preserved under frozen `6696093`; fixable cleanly with `useMemo` if UI maintenance PR is ever opened.
- **Production Safeguards Inspected ([lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js), [app/api/health/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/health/route.js), [next.config.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs)):**
  - `getMongoConnectOptions()` strictly enforces `autoIndex: false` in `NODE_ENV=production`, IPv4 (`family: 4`), and `15000ms` timeout; `withTransaction()` falls back cleanly on standalone dev while requiring Replica Set for production/staging ACID guarantees.
  - `/api/health` restricts public callers to minimal `{ status, timestamp }` and gates `?detail=full` behind timing-safe `x-health-token` (`HEALTH_CHECK_TOKEN`) or `admin` session auth.
  - `next.config.mjs` configures `serverExternalPackages: ['pdfkit']`, `outputFileTracingIncludes` (`./assets/fonts/**`), CSP/frame/nosniff/referrer/permissions headers, and conditional `Strict-Transport-Security` (`ENABLE_HSTS === 'true'`).
