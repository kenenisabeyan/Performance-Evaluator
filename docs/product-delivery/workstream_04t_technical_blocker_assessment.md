# ASTU-EPMS — Workstream 04T.1 Detailed Technical Blocker Assessment & Remediation Design

**Document ID:** `ASTU-EPMS-WS04T-ASSESSMENT`  
**Date Updated:** 2026-12-23  
**Git Baseline:** `main` HEAD `87f78c7fe3a25dd58c481e949098913109914989` (`1c75e5f` WS04T baseline) | Frozen App Baseline: `6696093`  
**Execution Mode:** Strictly Read-Only Engineering Design (zero source edits, zero test modifications, zero dependency changes, zero DB connections or provisioning executed)

---

## 1. `WS04-003` + `WS04T-008` — Profile Storage & Transactional Integrity

### 1.1 Complete 9-Step Profile-Image Lifecycle Trace (Verified Source)
1. **Upload Validation ([lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js#L37-L63)):** `saveProfileImage(file)` rejects files `> 2MB` (`MAX_IMAGE_BYTES = 2 * 1024 * 1024`, `L53`), non-allowlisted MIME (`image/jpeg`, `image/png`, `image/webp`, `L58`), or mismatched magic bytes (`detectImageExtension`, `L13-35`).
2. **Physical File Creation (`lib/upload.js` `L65-77`):** Creates `<cwd>/public/uploads/profiles` via `fs.mkdir(..., { recursive: true })` and writes `<crypto.randomUUID()>.<ext>` locally, returning `/api/uploads/profiles/<uuid>.<ext>`.
3. **User Creation ([app/api/new-user/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/new-user/route.js#L160-L165)):** Calls `saveProfileImage(photo)` at `L163` **prior** to opening the MongoDB transaction.
4. **Database Transaction Start (`app/api/new-user/route.js` `L185`):** Enters `withTransaction(async (session) => ...)` ([lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js#L45-L86)).
5. **Transaction Commit & Rollback (`L185-274`):** Commits `User`, `Department`, `EmploymentAssignment`, `Team`, and `AuditLog`. **Verified Defect (`WS04T-008`):** On rollback/error (e.g., unique key conflict or validation abort inside transaction), zero compensating `fs.unlink` runs — leaving an orphaned file on disk.
6. **Profile-Image Retrieval ([app/api/uploads/profiles/[filename]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/uploads/profiles/%5Bfilename%5D/route.js#L13-L54)):** Requires `requireAuth()` (any authenticated staff member), validates `UUID_FILE_REGEX`, checks `path.resolve` containment under `public/uploads/profiles`, and serves `X-Content-Type-Options: nosniff` + `Cache-Control: private, max-age=3600`.
7. **Profile-Image Replacement ([app/api/employee/profile/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/profile/route.js#L158-L161)):** `PUT /api/employee/profile` calls `saveProfileImage(input.photo)` and sets `updateData.profileImage` before `User.findByIdAndUpdate` (`L255-261`). **Verified Leaks:** Old `user.profileImage` is never unlinked after update, and DB update failures leave the newly written file orphaned. *(Note: `PUT /api/admin/profile` `L80-86` only permits static `/image/*` string paths.)*
8. **User Deletion ([app/api/users/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/users/%5Bid%5D/route.js#L268-L298)):** `DELETE /api/users/[id]` calls `User.findByIdAndDelete(id)` and pulls references from `Department` / `Team`, **leaving `deletedUser.profileImage` orphaned on disk permanently**.
9. **Backup & Recovery:** MongoDB Atlas/`mongodump` snapshots do not capture `<cwd>/public/uploads/profiles`; restores produce broken image links unless host filesystem backups or S3 bucket versioning/replication are coordinated cleanly.

### 1.2 Why Filesystem/Object Writes Cannot Join MongoDB ACID Transactions
Local POSIX writes (`fs.writeFile`) and S3 `PUT` calls execute outside MongoDB's wiredTiger/oplog transaction boundary; rolling back a MongoDB `ClientSession` **never** rolls back external files/objects. Reliability requires the **Compensating Cleanup Pattern** already used in [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js#L315-L318): write object -> persist DB tx -> `catch` deletes newly uploaded object -> post-commit best-effort delete of replaced/deleted prior object -> periodic idempotent sweep.

### 1.3 Storage Architecture Trade-Off Evaluation (`3` Options)

| Criterion | Option 1: Shared Persistent POSIX Volume (`SBR-B5`) | Option 2: S3-Compatible Object Storage (**Recommended Design**) | Option 3: Database-Backed (`GridFS` / Binary BSON) |
|---|---|---|---|
| **Multi-instance consistency** | Works only if ICT mounts synchronized RWX NFS/Gluster volume across every container | Native multi-node consistency across any number of stateless app pods | Multi-node consistent via MongoDB replica set |
| **Transaction coordination** | Requires explicit compensating `unlink` on tx abort; no native two-phase commit | Requires explicit compensating `deleteObject` on tx abort (same contract as evidence storage) | Same DB, yet `GridFS` splits `files`/`chunks` across non-trivial streaming hooks |
| **Orphan cleanup** | Requires shared mount scan + manual sweep across instances | Centralized bucket prefix (`profiles/`) sweep via existing `S3ObjectStorageAdapter` | Complex chunk garbage collection on aborted multi-chunk uploads |
| **Crash recovery** | Risk of partial local file/stale NFS locks if pod crashes mid-write | Atomic `PUT` semantics on S3/MinIO (`S3ObjectStorageAdapter.putObject`) | Safe at DB level but inflates journal & oplog replication lag |
| **Access control** | Auth via `/api/uploads/profiles/[filename]` (`requireAuth`) + host dir perms | Private bucket (`x-amz-acl: private`, zero public URLs) + `/api/uploads/profiles/[filename]` proxy | Same app route auth, mixed PII/binary inside primary DB |
| **Backup & restoration** | Requires separate PVC/host filesystem snapshot synchronized with DB backup | Native S3 bucket versioning/lifecycle/snapshot separate from MongoDB | Bloats MongoDB dumps, RAM cache, and `IAT-03` restore RTO |
| **Deployment complexity** | High operational coupling (RWX storage class + sticky volume mounts) | Low incremental complexity (reuses provisioned `ACT-02` S3 bucket & `S3ObjectStorageAdapter`) | Moderate code rewrite + unapproved schema/collection additions |
| **Operational cost** | Dedicated RWX block/NFS storage overhead | Reuses mandatory private S3 bucket (`SBR-B4`) | Expensive primary SSD/Atlas storage & bandwidth |
| **Failure behavior** | Silent split-brain `404` if any container misses mount | Explicit HTTP failure (`5xx` / handled error) before DB commit; zero split-brain | Primary DB connection pool exhaustion under concurrent image streams |

### 1.4 Recommended Design & Idempotent Reconciliation Strategy (`Not Yet Implemented`)
- **Recommended Choice (`Option 2`):** Route profile storage via a thin provider helper reusing `S3ObjectStorageAdapter` with `profiles/<uuid>.<ext>` when `PROFILE_STORAGE_PROVIDER=object_storage` (keeping POSIX fallback behind `local_private` for local dev / single-host `Option 1`).
- **Lifecycle Hardening (`WS04-003` + `WS04T-008`):** Capture `previousImage = user.profileImage`; upload new key; run DB `withTransaction`/`findByIdAndUpdate`; in `catch`, invoke `compensateDelete(newKey)`; **only after DB commit**, best-effort delete `previousImage` (if it matches `/api/uploads/profiles/<uuid>.<ext>`). Same post-commit cleanup on `DELETE /api/users/[id]`.
- **Idempotent Sweep (Reconciliation Job / CLI Script):** List all keys under `profiles/` (or `public/uploads/profiles`), query `User.distinct('profileImage')`, normalize active filenames, and skip any object younger than a **24-hour grace window** (`mtime`/`LastModified < now - 24h`) before idempotent `deleteObject`/`unlink`. Re-running is safe and avoids racing in-flight uploads.

---

## 2. `WS04-004` — Unified Distributed Rate Limiting Design

### 2.1 Sensitive Authentication Endpoint Inventory (Verified Source)

| Endpoint | Current Limiter | Identifier Strategy | IP Handling | Account Normalization | Distributed Consistency | Fail-Open / Fail-Closed | Existing Test Coverage |
|---|---|---|---|---|---|---|---|
| **`POST /api/auth/[...nextauth]`** (`/callback/credentials`, `L46-81`) | `checkDistributedRateLimit` | IP (`auth:login:<ip>`) + SHA-256 Email (`auth:login:acct:<sha256>`) | `extractTrustedClientIp()` (`TRUST_PROXY` / `TRUSTED_PROXY_COUNT`) | `trim().toLowerCase()` (`L22`, `L27`, `L33`) + SHA-256 | **Consistent (Redis `/pipeline`)** | **Fail-Closed (`429`)** if `REDIS_STRICT_MODE=true` in prod | Covered in `tests/phase04e-infra-security.test.mjs` (`#5`) |
| **`POST /api/auth/forgot-password`** (`L25-60`) | `checkDistributedRateLimit` | IP (`auth:forgot:<ip>`) + SHA-256 Email (`auth:forgot:acct:<sha256>`) | `extractTrustedClientIp()` | `trim().toLowerCase()` (`L38`) + SHA-256 (`L49`) | **Consistent (Redis `/pipeline`)** | **Fail-Closed (`429`)** if `REDIS_STRICT_MODE=true` in prod | Covered in `tests/phase04e-infra-security.test.mjs` (`#6`) |
| **`POST /api/auth/reset-password`** (`L12-21`) | `checkDistributedRateLimit` | IP (`auth:reset:<ip>`) | `extractTrustedClientIp()` | N/A (single-use 64-hex token claimed atomically via `findOneAndUpdate`) | **Consistent (Redis `/pipeline`)** | **Fail-Closed (`429`)** if `REDIS_STRICT_MODE=true` in prod | Functional coverage in `tests/phase04e-infra-security.test.mjs` (`#7`) |
| **`POST /api/auth/register`** (`L23-29`) | **Defect: `checkRateLimit` (sync)** | IP only (`register:<ip>`) | `extractTrustedClientIp()` (via `getClientKey`) | `sanitizeString(...).toLowerCase()` AFTER limiter (`L39`) — **none in limiter** | **Defect: Single-node `Map` only** (`1/N` per instance) | **Defect: Fail-open wrt Redis** (ignores `REDIS_STRICT_MODE`) | Functional tests in `security-auth.test.mjs` (`#6`); **0** rate-limit tests |
| **`POST /api/auth/change-password`** (`L13-22`) | **Defect: `checkRateLimit` (sync)** | User ID + IP (`chgpw:<userId>:<ip>`) | `extractTrustedClientIp()` (via `getClientKey`) | Authenticated `auth.user._id` | **Defect: Single-node `Map` only** | **Defect: Fail-open wrt Redis** (ignores `REDIS_STRICT_MODE`) | Functional password change in `security-auth.test.mjs` (`#8`); **0** rate-limit tests |

### 2.2 Unified Distributed Strategy (`Proposed Design Only`)
- **Uniform Adapter:** Migrate `/register` and `/change-password` to `await checkDistributedRateLimit(...)` (`lib/rateLimit.js`).
- **Dual-Key & Privacy Controls:**
  - `/register`: Apply IP key (`auth:register:<ip>`, `max: AUTH_REGISTER_MAX_ATTEMPTS || 10`, `15m` or `1m` window aligned cleanly) **plus** SHA-256 `getAccountRateLimitKey('auth:register', email)` **after** email format validation so raw emails never appear in Redis keys. Return generic `429` without leaking account existence.
  - `/change-password`: Keep `requireAuth()` guard first (prevents unauthenticated DB lookups), then enforce distributed IP + user ID throttle (`auth:chgpw:<userId>:<ip>` and `getAccountRateLimitKey('auth:chgpw', auth.user._id.toString())`) so compromised tokens cannot brute-force `currentPassword` across multiple pods.
- **Atomicity & Key Expiry ([lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js#L85-L127)):** Retain single-round-trip Redis HTTP `/pipeline` executing `['INCR', redisKey]`, `['PEXPIRE', redisKey, String(windowMs), 'NX']`, and `['PTTL', redisKey]` (`NX` guarantees TTL is never reset infinitely on retries; `Retry-After` uses `Math.max(1, Math.ceil(pttl / 1000))`).
- **Proxy Trust & Outage:** Strictly follow `TRUST_PROXY=true` + `TRUSTED_PROXY_COUNT` (`extractTrustedClientIp`, `L149-165`), assuming ICT Nginx/LB overwrites spoofed client headers. Under Redis outage or unconfigured credentials in `NODE_ENV=production` + `REDIS_STRICT_MODE=true`, fail closed with `429` (`Retry-After`).
- **Required Tests:** Concurrent `Promise.all` burst tests on `/register` & `/change-password`; multi-hop `X-Forwarded-For` spoof bypass test; Redis HTTP `503`/network failure + `REDIS_STRICT_MODE=true` outage test; IP/email enumeration consistency test.

---

## 3. `WS04-005` — S3 Endpoint Validation ([lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js))

- **Callers Inspected:** `validateAndParseS3Endpoint()` (`L24-69`) is called by `buildSignedS3Request()` (`L97`) and `S3ObjectStorageAdapter` constructor (`L191`); `S3ObjectStorageAdapter` is instantiated by `getEvidenceStorageProvider()` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L326)).
- **Root Cause & Failure Condition:** `new URL(...)` accepts invalid percent sequences in `parsed.pathname` (e.g., `https://s3.astu.local/bad%ZZ` or `/minio/%2`). Line `58` runs `.map((seg) => encodeRfc3986(decodeURIComponent(seg)))` with zero error trapping, throwing an uncaught `URIError: URI malformed`.
- **Proposed Safe Design (`Not Implemented`):**
  1. Preserve HTTPS enforcement (`L34-37`), host check (`L39-41`), embedded credential ban (`L42-44`), query/fragment ban (`L45-47`), traversal ban (`..`, `\`, `L50-52`), and valid base-path segment normalization (e.g. `/minio/epms/` -> `/minio/epms`).
  2. Wrap `decodeURIComponent(seg)` inside `try { decoded = decodeURIComponent(seg); } catch { throw new Error('S3 endpoint base path contains invalid percent-encoding'); }`.
  3. **Error Normalization & Secret Redaction:** Reject embedded `username`/`password` cleanly before path decoding, and ensure thrown `Error` messages contain **only** static diagnostic strings (`'Invalid S3 endpoint URL'`, `'S3 endpoint base path contains invalid percent-encoding'`) — never echoing the raw `endpoint` URL or credentials.
  4. **Regression Tests (`tests/phase04e-infra-security.test.mjs`):** Malformed `%ZZ` & truncated `%2`; valid multi-segment base path (`/minio/astu%20epms/` -> `/minio/astu%20epms`); traversal (`..`, `\`); embedded credentials redaction assertion (`!err.message.includes('secret')`).

---

## 4. `WS04-006` — Database Index Inventory & Documentation Consistency

- **Schema-Declared vs. Actually Deployed:** At `6696093` / `87f78c7`, all `14` Mongoose models programmatically declare **`69` schema indexes** (`AuditLog:6`, `Department:5`, `EmploymentAssignment:3`, `Evaluation:10`, `EvaluationAppeal:4`, `EvaluationAssignment:4`, `EvaluationCycle:4`, `EvaluationEvidence:5`, `EvaluationTemplate:4`, `Notification:2`, `PasswordResetToken:4`, `Task:5`, `Team:5`, `User:8`). Because `lib/mongodb.js` enforces `autoIndex: false` in production (`L24`) and `DEC-02` blocks production access, **declared schema indexes (`69`) are design targets ONLY — zero deployed indexes exist/are verified in production/staging Atlas**. Never run `syncIndexes()` (would drop unknown legacy production indexes).
- **Exact Editorial Amendment Target (`DOCUMENTATION-ONLY`):** Update line `43` (`DBA-11`) in [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md#L43) from `` `62` declared schema indexes `` -> `` `69` declared schema indexes `` (citing [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md)). Do NOT touch closed Phase 04E reports or `models/*.js`. Reconcile `WS04-006` ([staging_defect_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_defect_register.md)) & `SBR-E4` ([workstream_04s_decision_and_assignment_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_decision_and_assignment_register.md)) only after verification passes.

---

## 5. `WS04-007` — Dependency Compatibility & Connected Audit Procedure

- **Peer Mismatch Analysis:** `package.json` specifies `"next-auth": "^4.24.15"` and `"nodemailer": "^10.6.7"`. `package-lock.json` records `next-auth@4.24.15` requesting `"nodemailer": "^7.0.7"` in `peerDependencies` marked `"optional": true` in `peerDependenciesMeta` solely for `EmailProvider`.
- **Relevance & Runtime Defect Check:** Inspected [lib/authOptions.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js#L1-L16) (`CredentialsProvider` only; `EmailProvider` is unused) and [lib/notifications/emailAdapter.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/emailAdapter.js#L1-L47) (`nodemailer.createTransport`). **Zero runtime defect exists.**
- **Change Decision:** Downgrading `nodemailer` to `7.x` to silence `npm ls` is **rejected** (reintroduces patched `nodemailer` CVEs); removing `next-auth` or `nodemailer` is **rejected** (breaks authentication and password-reset delivery). Keep `package.json` & `package-lock.json` unchanged unless a connected `npm audit --omit=dev` reveals an actual vulnerability.
- **Connected Registry Audit Specification (`WS04T-009`):** Because offline audit failed (`ENOTFOUND registry.npmjs.org`), live status **is NOT claimed**. On the connected ICT staging CI/build runner (before staging promotion), execute `npm ci --ignore-scripts && npm audit --omit=dev` cleanly against frozen `package-lock.json`, archiving full JSON/text audit output proving `0` Critical/High production advisories.
