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


---

## 7. Independent Red-Team Review (`Workstream 04T.2` — Repository HEAD `7e960de`)

**Independent Verdict:** **`C — SIGNIFICANT DESIGN WEAKNESSES IDENTIFIED`**  
*(Zero implementation, dependency, or database changes were performed during this review. The findings below expose material distributed-systems, security, test, and rollback flaws in the Workstream 04T.1 design that **must** be corrected before formal implementation authorization.)*

### 7.1 Review 1 — Profile Storage Distributed Consistency (`WS04-003` + `WS04T-008`)

- **Why WS04T.1's Proposal Fails Under Distributed Failure Modes:**
  1. **MongoDB commit succeeds, object upload fails:** Putting upload *before* DB commit avoids dead pointers on initial fail, **except** any failure of `S3 PUT` must deterministically abort prior to `User` commit; doing `S3 PUT` post-commit would strand `User.profileImage` on `404`.
  2. **Object upload succeeds, MongoDB tx fails / process crashes mid-flight / `catch` cleanup fails (`#2`, `#3`, `#4`):** In-memory `catch` handlers are non-durable (`SIGTERM`, OOM, or transient S3 error leaks objects forever).
  3. **Old avatar deletion / user deletion fails post-commit (`#5`, `#6`):** Best-effort inline `deleteObject()` drops deletion jobs on any transient `5xx` or restart.
  4. **Concurrent profile replacements (`#7`) — Missing Concurrency Control:** [PUT /api/employee/profile](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/profile/route.js#L255-L261) executes `User.findByIdAndUpdate(auth.user._id, { $set: updateData })` without checking `__v` or prior `profileImage` CAS (`models/User.js` has no `optimisticConcurrency: true`). Two concurrent uploads `key1` & `key2` can interleave out of order (`key1` wins DB after `key2` committed, or both attempt cleanup/miss `key2`).
  5. **Fatal Flaw in `24h` Grace Sweep (`#8`, `#9`):** A timestamp-only `24h` sweep reading `User.distinct('profileImage')` at `T=0` has an unguarded **TOCTOU race**: (a) a paused/slow upload or clock skew between app node and S3 can leave an object with `LastModified < now - 24h` or missed by stale DB snapshot (`Req1` commits `key1` at `T=1` after Sweep snapshot `T=0`), causing the sweep to delete a blob **referenced by a valid profile (`404`)**; (b) duplicate cleanup cron instances (`#9`) have no distributed claim lock; (c) S3 unavailability (`#10`) blocks onboarding (`POST /api/new-user`) or self-service updates unless handled explicitly.
- **Required Architectural Redesign (Durable Outbox + CAS Lease Invariant):**
  - Replace blind timestamp sweeps with a **`MediaAsset` MongoDB Outbox / Lease collection** (`storageKey`, `ownerUserId`, `status: 'staging' | 'active' | 'pending_delete' | 'reclaimed'`, `leaseExpiresAt`, `attempts`, `claimedUntil`):
    1. *Before S3 `PUT`:* Insert `MediaAsset { status: 'staging', leaseExpiresAt: now + 15m }`.
    2. *`S3 PUT`:* Upload object (`profiles/<uuid>.<ext>`). On failure, transition `MediaAsset` to `pending_delete` (or delete staging doc if `PUT` confirmed not sent) and return `503`.
    3. *Atomic `withTransaction` + CAS:* Inside a Replica Set transaction, atomically CAS-promote `MediaAsset` **only if `status === 'staging'`** to `'active'` (if the sweeper already reclaimed an expired lease -> `'reclaimed'`, the transaction **aborts cleanly**, guaranteeing a reclaimed/deleted key can NEVER be attached to `User`!), update `User.profileImage` with optimistic CAS (`profileImage: expectedPrev` / `__v`), and transition prior `MediaAsset` (if any) to `'pending_delete'`.
    4. *Idempotent Outbox Sweeper:* Claims expired `'staging'` (`leaseExpiresAt < now`, flipping `'staging'` -> `'reclaimed'` atomically first via `findOneAndUpdate` **before** calling S3 `deleteObject`) or `'pending_delete'` rows using `claimedUntil` lease locking, confirms `!(await User.exists({ profileImage: url }))`, executes idempotent `deleteObject` (`204`/`404` -> remove/archive outbox row), and uses exponential backoff on S3 errors (`#10`).

### 7.2 Review 2 — Redis Atomicity (`WS04-004` / `lib/rateLimit.js`)

- **Confirmed Defects in Existing `lib/rateLimit.js` (`L85-127`):**
  1. **HTTP Batching ≠ Atomicity:** Upstash `/pipeline` (`INCR` + `PEXPIRE NX` + `PTTL`) is pipelined over HTTP, **not** atomic (`MULTI/EXEC` or `EVAL`). Other clients can interleave between commands.
  2. **Redis `<7.0` Compatibility Break:** `PEXPIRE key ms NX` requires Redis `7.0+`; Redis `6.x` or older REST proxies reject `NX` with `ERR syntax error` / `ERR wrong number of arguments`.
  3. **CRITICAL BUG — Silent Subcommand Error Ignored -> Permanent Lockout (`PTTL = -1`):** Upstash `/pipeline` returns **HTTP `200 OK`** with per-command error entries `{ error: "ERR ..." }`. Lines `105-107` read `results?.[0]?.result` and `results?.[2]?.result` **without inspecting `results[i].error`!** If `INCR` succeeds (`results[0]`) and `PEXPIRE NX` errors (`results[1]`), `PTTL` returns `-1` (no expiry!), `pttl > 0` falls back silently to `windowMs`, and **the rate-limit key remains permanently in Redis with `TTL = -1`, locking out that IP/user forever!**
  4. **Missing HTTP Request Timeout (`L91`):** `fetchImpl(...)` has no `AbortSignal.timeout(...)`. A blackholed Redis TCP connection stalls every auth route up to proxy `60s` timeout instead of fast fail-closed `429`.
  5. **Retry Hazard:** Any transport retry on `INCR` double-counts clients. Never auto-retry `INCR`.
- **Proven Atomic Algorithm (Required Correction):**
  - Execute a single **atomic Lua `EVAL` script** via REST (compatible with Redis 5/6/7+ & Upstash):
    ```lua
    local c = redis.call('INCR', KEYS[1])
    if c == 1 or redis.call('PTTL', KEYS[1]) < 0 then
      redis.call('PEXPIRE', KEYS[1], ARGV[1])
    end
    return {c, redis.call('PTTL', KEYS[1])}
    ```
    Self-heals any `PTTL < 0` key atomically inside Redis's single-threaded Lua execution, executes zero interleaved commands, and works across all Redis versions. If a restricted proxy forbids `EVAL`, inspect **every** element `results.some(r => r?.error)` -> throw immediately, and repair `pttl < 0` explicitly. Add mandatory `AbortSignal.timeout(Number(env.REDIS_TIMEOUT_MS || 2000))` with zero `INCR` retries.

### 7.3 Review 3 — Rate-Limiting Policy & Abuse Analysis

- **Campus NAT Lockout Risk:** ASTU staff/students behind shared campus NAT IPs share single public IPs. Applying a low per-IP threshold (`10`/`15m`) on `/register` or `/login` (`TRUST_PROXY=true`) risks locking out an entire university subnet under normal peak load.
- **Email Enumeration & Generic Responses:** `POST /api/auth/register` (`L67-68`) already returns `409 User with this email already exists`. Account-keyed throttling on `/register` must throttle `SHA-256(email)` (`auth:register:acct:<hash>`) + NAT-sized IP budget (`AUTH_REGISTER_IP_MAX`), returning generic `429` **prior** to DB lookup; `/forgot-password` must strictly retain `OPAQUE_RESPONSE` (`200`), and `/callback/credentials` must avoid differing responses on locked accounts.
- **Targeted Account DoS & Unbounded Redis Keys:** Low account thresholds (`5/15m`) let an attacker lock out a specific executive email on `/login`/`/forgot-password` for `15m`; keep TTL strictly bounded (`15m`, never permanent!), hash all identifiers (`SHA-256`) so zero PII enters Redis, enforce strict `TTL` via the Lua script above, and mandate Redis `maxmemory-policy volatile-lru` (`SBR-B7`) so randomized fake-email floods cannot OOM Redis into global fail-closed auth failure.
- **`/change-password` Ordering:** Run `requireAuth()` first, then throttle by authenticated `userId` (`SHA-256`) + IP before `User.findById` / `bcrypt.comparePassword` so unauthenticated floods never hit DB or bcrypt.

### 7.4 Review 4 — S3 Endpoint Security (`WS04-005` Empirical Findings)

- **Tested Against `validateAndParseS3Endpoint()` (`lib/storage/s3ObjectStorage.js` `L24-69` via Node at `7e960de`):**
  - `https://s3.local/bad%ZZ` -> Confirmed **`URIError: URI malformed`** (`L58` `decodeURIComponent(seg)` lacks `try/catch`).
  - `https://s3.local/%2e%2e/x` -> **CONFIRMED DESIGN GAP:** `new URL(...)` collapsed `/%2e%2e/x` silently into `pathname = "/x"` **before** `rawPath.includes('..')` ran (`PASS` returning `basePath: "/x"` instead of rejecting traversal!).
  - `https://s3.local/a%5cb` & `https://s3.local/a%2fb` -> **CONFIRMED DESIGN GAP:** `%5c` (`\`) and `%2f` (`/`) bypassed `rawPath.includes('\\')` (`L50`) and re-encoded into `"/a%5Cb"` and `"/a%2Fb"`, risking path-confusion against downstream S3 proxies.
  - `https://s3.local/%252e%252e/x` -> Passes raw check (`%25` double-encoding preserved).
- **Required Validation Fix:**
  1. Scan the **raw input pathname string BEFORE `new URL(...)` dot-segment normalization** for `..`, `\`, `%2e`, `%2f`, `%5c`, and `%25` (case-insensitive) to reject encoded separators, dot segments, and double-encoding unambiguously.
  2. Keep `new URL(...)`, HTTPS / credential / query / hash bans (`L34-47`), wrap `decodeURIComponent(seg)` in `try/catch` throwing static non-secret `Error`, and verify valid endpoints (`https://s3.astu.edu.et:9000/minio/epms/`, `%20` base segments) still normalize cleanly to `/minio/epms`.

### 7.5 Review 5 — Dependency Compatibility (`WS04-007`)

- Verified `next-auth@4.24.15` (`optional: true` `nodemailer@^7.0.7`) vs `nodemailer@10.6.7` is a package-manager peer warning (`ELSPROBLEMS`) with **zero runtime defect** because [lib/authOptions.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js) uses `CredentialsProvider` only (`EmailProvider` unused). Live `npm audit --omit=dev` **must** run in connected staging CI before acceptance (`WS04T-009`).

### 7.6 Review 6 — Required Negative, Concurrency & Replica-Set Test Matrix

| Defect / Area | Concrete Adversarial & Concurrency Test Scenarios Required | DB Topology Required |
|---|---|---|
| **`WS04-003` + `WS04T-008`** | (1) `S3 putObject` HTTP `500`/network error aborts onboarding/profile save with `User` unchanged; (2) DB transaction abort after `S3 putObject` triggers durable `staging` lease cleanup (and survives simulated process crash between `PUT` and DB commit); (3) **Two concurrent `PUT /api/employee/profile` photo updates (`Promise.all`)** validate CAS loser gets `409` or ordered swap without deleting winner's image; (4) `DELETE /api/users/[id]` + failed initial S3 `deleteObject` retries idempotently via outbox worker; (5) Simulated expired-lease race proves CAS rejects commit after sweep claims lease (`0` active profiles pointing to deleted blob). | **Replica Set (`--replSet rs0`) Mandatory** *(tests tx abort rollback & CAS race)* |
| **`WS04-004`** | (1) **Concurrent burst (`20` parallel `Promise.all` requests)** against `/register`, `/change-password`, `/login`, `/forgot-password`; (2) **Partial pipeline / `{ error }` subcommand failure** in mock Redis HTTP 200 payload triggers fail-closed `429` rather than `PTTL = -1` permanent lockout; (3) **Redis TCP stall > timeout (`AbortSignal.timeout`)** fails closed cleanly under `2.5s`; (4) Multi-instance simulated counters share Redis state; (5) Left-injected `X-Forwarded-For` spoof bypass test (`TRUST_PROXY=true` / `false`). | Standalone / Mock HTTP REST sufficient |
| **`WS04-005`** | Adversarial URL matrix: `/bad%ZZ`, `/%2e%2e/x`, `/tenant/%2e%2e/admin`, `/a%2fb`, `/a%5cb`, `/%252e%252e/x`, embedded `user:secret@host` redaction check, plus positive `https://s3.astu.edu.et:9000/minio/epms/` preservation. | Pure unit test (no DB) |

### 7.7 Review 7 — Rollback & Recovery (Correcting WS04T.1's `git revert` Claim)

A single `git revert` is **unsafe and insufficient** for `WS04-003` (S3 avatar storage) and mixed-version deployments:
- **Why `git revert` Breaks Data Availability:** Reverting `WS04-003` routes `GET /api/uploads/profiles/[filename]` back to `<cwd>/public/uploads/profiles/` — causing immediate **`404` outages for every avatar uploaded to S3**. Mixed blue/green pods during rollback split uploads across local disk vs S3, and stale `TTL = -1` Redis keys from broken pipeline commands survive code rollbacks indefinitely.
- **Required Separated Rollback Protocol:**
  1. **Application Rollback (Zero-Data-Loss Guard):** Require **dual-read compatibility** in `/api/uploads/profiles/[filename]` during transition windows (read local POSIX if present, else stream S3 if configured; freeze outbox deletion sweeps during rollback via feature flag `MEDIA_SWEEP_ENABLED=false`).
  2. **Storage & Redis Data Recovery:** Retain S3 `profiles/` objects untouched on code rollback; optionally sync S3 objects down to shared POSIX (`SBR-B5`) before switching reads back; scan & purge any `TTL == -1` keys (`SCAN 0 MATCH astu_rl:*`) on Redis during rollback.

---

### 7.8 Consolidated Review Verdict Summary

- **Confirmed Design Strengths:** Preserved frozen `6696093` baseline; `autoIndex: false` + `withTransaction()` RS support; timing-safe `/api/health`; existing private `S3ObjectStorageAdapter` SigV4 signing; SHA-256 hashed account rate keys; `next-auth`/`nodemailer` CVE preservation.
- **Design Defects Identified:** (1) `24h` blind sweep TOCTOU & missing CAS/outbox on `WS04-003` (`404` broken profile risk + concurrent overwrite); (2) `INCR + PEXPIRE NX + PTTL` pipeline non-atomic, fails on Redis `<7`, ignores HTTP 200 `{ error }` -> permanent `TTL = -1` lockouts, and lacks `fetch` timeout; (3) campus NAT lockout / `409` enumeration interaction on `/register`; (4) `%2e%2e` pre-normalization & `%5c`/`%2f` bypasses in `validateAndParseS3Endpoint()`; (5) `git revert` breaking live S3-backed profile images.
- **Required Corrections:** Implement `MediaAsset` DB outbox/lease + RS transaction CAS (`optimisticConcurrency`/expected prev key); replace Redis REST pipeline with atomic Lua `EVAL` + `AbortSignal.timeout` + subcommand error check + NAT-safe policy & Redis `volatile-lru`; add pre-URL raw-path dot/separator validation before `new URL()` in `s3ObjectStorage.js`; design dual-read rollback & Replica-Set concurrency tests.
- **Unresolved Assumptions:** Staging Redis REST server version/Lua `EVAL` support (`SBR-B7`); campus NAT concurrency density; S3 provider path-style compatibility (`SBR-B4`); connected `npm audit --omit=dev` output (`WS04T-009`).
- **Final Implementation Prerequisites:** All corrections above incorporated into approved change specs + Workstream 04S Decisions **A–F** (`6/6` verified) + confirmed named ICT, DBA, SecOps, and Engineering leads (`UNASSIGNED` resolved).


---

## 8. Final Corrected Remediation Specifications (`Workstream 04T.3` — Baseline `76a7791` / Code `6696093`)

**Workstream 04T.3 Gate Verdict:** **`A — ALL REMEDIATION DESIGNS READY FOR SCOPED AUTHORIZATION`**  
*(Zero application source code, tests, dependencies, schemas, or databases were altered. Designs are ready for scoped engineering authorization strictly subject to Workstream 04S Owner Decisions A–F, named lead confirmations, and verified staging provider capabilities retained below.)*

---

### 8.1 `WS04-003` + `WS04T-008` — Complete `MediaAsset` Lifecycle Specification

#### A. Proposed `MediaAsset` Collection Schema (`models/MediaAsset.js` — Additive; Requires `autoIndex: false` DBA Rollout)
- `storageProvider`: `String`, enum `['object_storage', 'local_private']`, required.
- `storageKey`: `String`, required, `unique: true` (format: `profiles/<uuid>.<ext>`).
- `publicRoutePath`: `String`, required, `unique: true` (format: `/api/uploads/profiles/<uuid>.<ext>`).
- `ownerUserId`: `ObjectId`, ref `'User'`, required.
- `entityType`: `String`, enum `['user_profile']`, default `'user_profile'`.
- `mimeType`: `String`, enum `['image/jpeg', 'image/png', 'image/webp']`, required.
- `ext`: `String`, enum `['jpg', 'png', 'webp']`, required.
- `sizeBytes`: `Number`, required (`1..2097152`).
- `sha256`: `String`, required (64-hex digest).
- `status`: `String`, enum `['staging', 'active', 'pending_delete', 'reclaimed', 'deleted']`, required, default `'staging'`.
- `leaseExpiresAt`: `Date` (`null` once `active`; set to `now + 15 * 60_000` on `staging`).
- `claimToken`: `String` (UUIDv4 fencing token held by active sweeper pass, default `null`).
- `claimedUntil`: `Date` (sweeper claim expiration `now + 5 * 60_000`, default `null`).
- `deleteAttempts`: `Number`, default `0`.
- `nextRetryAt`: `Date`, default `null`.
- `lastError`: `String` (sanitized max 300 chars, no secrets).
- `activatedAt`, `deleteRequestedAt`, `deletedAt`: `Date`, default `null`.
- `timestamps: true` (`createdAt`, `updatedAt`).
- **Declared Indexes:** `{ storageKey: 1 }` (`unique`), `{ publicRoutePath: 1 }` (`unique`), `{ status: 1, leaseExpiresAt: 1 }`, `{ status: 1, nextRetryAt: 1, claimedUntil: 1 }`, `{ ownerUserId: 1, status: 1 }`.

#### B. Monotonic State Machine & Critical Safety Invariant
Allowed transitions ONLY (zero backward edges from `pending_delete` / `reclaimed` / `deleted` to `active`!):
```text
(create) ──► staging ──(RS Tx + Lease Check)──► active ──(RS Tx Replace / User Delete)──► pending_delete ──(Sweeper Fenced Delete)──► deleted
                │                                                                                                     ▲
                └──(Expired Lease: status='staging' & leaseExpiresAt<=now)──► reclaimed ──(Sweeper Fenced Delete)───┘
```
**Safety Invariant Proof:**
1. **MongoDB + S3 do NOT form one ACID transaction.** Consistency rests on **staging lease pre-registration + Replica-Set CAS + monotonic non-reusable UUID keys**.
2. **Pre-Upload Registration:** Create `MediaAsset` (`status: 'staging'`, `leaseExpiresAt: now + 15m`) *before* calling S3 `PUT`.
3. **S3 `PUT` Outcome:** If `PUT` fails/times out, return `503` without modifying `User`; leave `staging` lease to expire or transition `staging -> reclaimed` cleanly on catch if confirmed absent/aborted.
4. **Activation + CAS inside `withTransaction(session)` (`POST /api/new-user`, `PUT /api/employee/profile`):**
   - Step 4a: Atomically CAS-promote `MediaAsset` **only if** `{ _id: newAsset._id, status: 'staging', leaseExpiresAt: { $gt: now } }` -> `{ status: 'active', activatedAt: now, leaseExpiresAt: null }`. If the sweeper already flipped an expired lease to `'reclaimed'`, `findOneAndUpdate` returns `null` and aborts the transaction **before** updating `User.profileImage`!
   - Step 4b: On `PUT /api/employee/profile`, CAS-update `User` matching `{ _id: auth.user._id, profileImage: expectedPrevImage }`. Concurrent `Req2` fails CAS (`null` -> HTTP `409 Conflict` or clean retry rejection), aborts tx, and leaves `Req1`'s image intact while `Req2`'s `staging` row expires cleanly to `reclaimed`.
   - Step 4c: If `expectedPrevImage` was `/api/uploads/profiles/<uuid>.<ext>` (or inside `DELETE /api/users/[id]`), transition the old `MediaAsset` inside the **same** transaction via `{ publicRoutePath: expectedPrevImage, status: 'active' } -> { status: 'pending_delete', deleteRequestedAt: now }`. Old asset becomes eligible for deletion **only after** `User.profileImage` reference removal commits in MongoDB!
5. **Transaction Abort Recovery:** If MongoDB tx aborts, neither `User.profileImage` nor `MediaAsset.status = 'active'` commits; `catch` attempts immediate `staging -> reclaimed` cleanup, or if process crashes (`SIGTERM`/OOM) or DB blips, `staging.leaseExpiresAt` (`15m`) expires safely into sweeper reclamation.

#### C. Fenced Idempotent Sweeper & Failure Reconciliation
- **Claiming Work (`claimToken` Fencing):** Sweeper claims one batch record at a time via atomic `findOneAndUpdate`:
  - Either `status === 'staging' && leaseExpiresAt <= now` (atomically transition `status` **from `'staging'` to `'reclaimed'` right inside the claim update!** + set `claimToken`, `claimedUntil = now + 5m`)
  - Or `status in ['reclaimed', 'pending_delete'] && (nextRetryAt === null || nextRetryAt <= now) && (claimedUntil === null || claimedUntil <= now)` (set fresh `claimToken`, `claimedUntil = now + 5m`).
- **Stale Worker & Race Protection:** Because `staging -> reclaimed` commits atomically in MongoDB *before* S3 deletion begins, no concurrent `withTransaction` (`staging -> active`) can ever promote that asset afterward. Before calling S3 `DELETE`, sweeper additionally asserts `!(await User.exists({ profileImage: doc.publicRoutePath }))`. Final DB completion matches `{ _id: doc._id, claimToken: myToken }` (`status -> 'deleted'`, `deletedAt: now`). A paused worker whose `claimedUntil` expired cannot overwrite a newer worker's `claimToken`.
- **S3 Failure / Timeout / DB Outage Matrix:**
  - `S3 DELETE` succeeds (`204`/`404`) -> DB write fails: `claimedUntil` expires in `5m`; next worker retries `S3 DELETE` idempotently (`404` -> success) and completes `deleted`.
  - `S3 DELETE` times out (unknown outcome): Increment `deleteAttempts`, release `claimToken: null`, set `nextRetryAt = now + min(24h, 60s * 2^attempts)`; next pass retries idempotently.
  - DB outage during sweep: Worker aborts pass cleanly without touching S3; existing `claimToken` expires safely.
  - Unregistered legacy disk/S3 reconciliation: Out-of-band operator audit compares `MediaAsset` active/deleted registry against `User.distinct('profileImage')` and bucket/POSIX listings without relying on blind `24h` S3 timestamps.

#### D. Legacy Local POSIX Coexistence
- `GET /api/uploads/profiles/[filename]` keeps existing `/api/uploads/profiles/<uuid>.<ext>` URL contract:
  1. Look up `MediaAsset.findOne({ publicRoutePath })`: if found and `status !== 'active'`, return `404` (never serve `staging`/`reclaimed`/`pending_delete`/`deleted`); if `active`, stream from `asset.storageProvider` (`S3ObjectStorageAdapter` or local POSIX).
  2. If no `MediaAsset` exists (legacy Phase 03 uploads pre-feature), dual-read checks local `public/uploads/profiles/<filename>` (if `MEDIA_POSIX_READ_FALLBACK !== 'false'`), preserving `/image/astuLogo.png` defaults.

---

### 8.2 `WS04-004` — Exact Distributed Redis Rate-Limiting Contract

- **Provider Capability Constraint:** Target campus Redis REST provider (`SBR-B7`) is unprovisioned and unverified. Implementation **MUST NOT** assume Lua `EVAL` works silently without `IAT-06` verification, and **MUST NEVER** silently fall back to bare non-atomic `/pipeline`!
- **Explicit Atomic Modes (`REDIS_ATOMIC_MODE=lua_eval | multi_exec_v7`):**
  1. **Mode A (`lua_eval` — Primary Verified Design):** Single REST `POST ${REDIS_REST_URL}` executing:
     ```lua
     local c = redis.call('INCR', KEYS[1])
     if c == 1 or redis.call('PTTL', KEYS[1]) < 0 then
       redis.call('PEXPIRE', KEYS[1], ARGV[1])
     end
     return {c, redis.call('PTTL', KEYS[1])}
     ```
     Handles newly created keys (`c == 1`), existing valid keys (`PTTL > 0`), and self-heals pre-existing `-1` keys atomically inside Redis's single-threaded Lua VM.
  2. **Mode B (`multi_exec_v7` — Only If Provider Disables Lua `EVAL`):** Requires Redis **`>= 7.0`** verified at `IAT-06` and Upstash `/multi-exec` REST endpoint running `[["INCR", key], ["PEXPIRE", key, ms, "NX"], ["PTTL", key]]` inside `MULTI/EXEC`. If `/multi-exec` or Redis `7.0` is absent, **boot/health fail-closed** in `REDIS_STRICT_MODE=true`.
- **Response Parsing, Timeout & Retry Guardrails:**
  - Validate HTTP `res.ok`, inspect JSON response for top-level `error` OR any element `r?.error` (rejects HTTP `200 OK` partial errors!). If `pttl < 0` is ever observed outside Lua mode, throw immediately rather than returning a passing decision on an unexpiring key.
  - Enforce `AbortSignal.timeout(Number(env.REDIS_TIMEOUT_MS || 2000))` on `fetchImpl`.
  - **Zero automatic retries** on timeout or `5xx` (since `INCR` is non-idempotent).
  - Under outage when `REDIS_STRICT_MODE=true` and `NODE_ENV=production`, return `{ allowed: false, remaining: 0, retryAfterSeconds: Math.ceil(windowMs / 1000), backend: 'redis_unavailable' }` (`429`) within `<= 2s` without exhausting Node workers or touching MongoDB/`bcrypt`.
- **Route Ordering, Key Derivation, NAT Policy & Memory (`volatile-lru`):**
  - Identifiers: IP via `extractTrustedClientIp(request)` (`TRUST_PROXY` + `TRUSTED_PROXY_COUNT`) + Account via `SHA-256(trim().toLowerCase())` (`getAccountRateLimitKey`) — zero raw emails stored in Redis.
  - **Campus NAT-Safe Split:** Separate low per-account limits (`AUTH_*_ACCOUNT_MAX`, e.g., `5–10/15m`) from higher campus-NAT IP limits (`AUTH_LOGIN_IP_MAX`, `AUTH_REGISTER_IP_MAX`, configurable per ICT NAT concurrency) so one host/NAT does not lock out a whole campus while blocking credential stuffing.
  - **`POST /api/auth/register`:** Validate & normalize email first -> enforce `checkDistributedRateLimit` (account SHA-256 key + NAT IP key, returning opaque `429`) **before** `User.findOne({ email })`.
  - **`POST /api/auth/change-password`:** Enforce `await requireAuth()` **first** (validates JWT + `tokenVersion`), then run `checkDistributedRateLimit` (`auth:chgpw:uid:<sha256(userId)>` + IP) **before** `User.findById` / `comparePassword`.
  - **Staging Redis Memory Prerequisite (`SBR-B7`):** Configure `maxmemory` + `maxmemory-policy volatile-lru` on staging/prod Redis so randomized fake-email key floods expire/evict under memory pressure rather than OOMing Redis writes.

---

### 8.3 `WS04-005` — Exact S3 Endpoint Validation Grammar & Regression Matrix

- **Accepted Endpoint Grammar (`validateAndParseS3Endpoint`):**
  - `endpoint`: trimmed non-empty string -> `scheme "://" host [":" port] [normalizedBasePath] ["/"]`
  - `scheme`: `https` strictly (`http` permitted ONLY if host is `localhost` / `127.0.0.1` / `::1` / `[::1]` or `allowInsecureHttp` / `S3_ALLOW_INSECURE_HTTP === 'true'`).
  - `userinfo` / `query` / `fragment`: **forbidden** (`user:pass@`, `?`, `#`).
  - **Pre-`new URL()` Raw Inspection (Mandatory Fix for `/%2e%2e/x` Collapse):** Extract raw substring after `scheme://authority` **before** calling `new URL(...)` (so Node's WHATWG URL parser cannot silently resolve `/%2e%2e/x` -> `/x` first!). Reject if raw path contains:
    - Literal `..` or `\`
    - Encoded dots (`/%2e/i`), encoded separators (`/%2f/i`, `/%5c/i`), double-encoding (`/%25/i`), or malformed percent sequences (`/%(?![0-9a-fA-F]{2})/`)
  - **Normalized Base Path Preservation:** Split raw pathname on `/`, verify zero `.` or `..` segments after `decodeURIComponent` inside `try/catch`, and re-encode via `encodeRfc3986` (`basePath = ''` or `'/seg1/seg2'`, no trailing slash). Preserves valid SigV4 `canonicalUri = ${basePath}/${encodeRfc3986(bucket)}/${encodedKeyPath}` and uses static non-secret `Error` strings across every throw.

| Input Case | Expected Result | Canonical `basePath` / Error Message |
|---|---|---|
| `https://s3.astu.edu.et:9000/minio/epms/` | **PASS** | `basePath: "/minio/epms"` (port `9000`, trailing `/` stripped) |
| `https://s3.local/tenant%20one/s3` | **PASS** | `basePath: "/tenant%20one/s3"` |
| `https://s3.local` | **PASS** | `basePath: ""` |
| `https://s3.local/bad%ZZ` | **REJECT (`Error`)** | `S3 endpoint base path contains invalid percent-encoding` *(no raw URL echoed)* |
| `https://s3.local/tenant/../admin` | **REJECT (`Error`)** | `S3 endpoint base path contains invalid traversal segments` |
| `https://s3.local/%2e%2e/x` | **REJECT (`Error`)** | `S3 endpoint base path contains invalid traversal segments` *(caught pre-`new URL`)* |
| `https://s3.local/a%2fb` or `/a%5cb` | **REJECT (`Error`)** | `S3 endpoint base path contains invalid encoded separators` |
| `https://s3.local/%252e%252e/x` | **REJECT (`Error`)** | `S3 endpoint base path contains prohibited double-encoding` |
| `https://user:secret@s3.local/epms` | **REJECT (`Error`)** | `S3 endpoint must not contain embedded credentials` *(secret redacted)* |
| `https://s3.local/epms?x=1` or `#frag` | **REJECT (`Error`)** | `S3 endpoint must not contain query parameters or fragments` |

---

### 8.4 Separated Rollback & Migration Architecture (`git revert` Is Insufficient)

`git revert` alone reverts route code without reversing external S3 objects, active `MediaAsset` pointers, or Redis rate-limit keys — causing broken `404` avatars or stuck Redis keys. Execute strictly via **4 separated tracks**:

1. **Avatar Migration & Rollback (`WS04-003`):**
   - *Forward Migration Order:* (a) Deploy code supporting `MediaAsset` schema + **dual-read** (`MediaAsset` lookup -> S3/POSIX fallback) with `PROFILE_STORAGE_PROVIDER=local_private` & `MEDIA_SWEEP_ENABLED=false`; (b) DBA builds `5` `MediaAsset` indexes additively (`autoIndex: false`); (c) verify `IAT-04`; (d) switch new writes to `object_storage`; (e) run non-destructive backfill copying legacy `public/uploads/profiles/*` into S3 `profiles/*` + inserting `active` `MediaAsset` rows without deleting local copies; (f) enable `MEDIA_SWEEP_ENABLED=true` **only after** migration parity verified.
   - *Mixed-Version & Rollback Procedure:* Keep **dual-read** in both N and N+1 app versions (`GET /api/uploads/profiles/[filename]` checks S3 + local POSIX); **rollback trigger** = elevated `503`/`404` on `/api/uploads/profiles/*` or failed `MediaAsset` tx -> set `MEDIA_SWEEP_ENABLED=false` -> switch `PROFILE_STORAGE_PROVIDER=local_private` (if RWX POSIX active) OR keep S3 read-fallback env active while reverting UI/route changes; **never purge S3 `profiles/` during rollback**. Verify `GET` parity on sample legacy + newly uploaded avatars.
2. **Database Rollback:** `MediaAsset` is a purely additive collection; code rollback leaves `User.profileImage` intact cleanly and keeps `MediaAsset` rows dormant (`zero` destructive `dropCollection` during incident rollback).
3. **Redis Scoped Cleanup (`WS04-004`):**
   - **Rollback Trigger:** High `429` false positives, Lua `EVAL` unsupported errors, or stalled auth latency.
   - **Recovery Procedure:** Roll back `REDIS_ATOMIC_MODE` / code cleanly; run a read-only `SCAN 0 MATCH "astu_rl:*" COUNT 500` pass inspecting **`PTTL` only** and deleting **solely** keys under `astu_rl:*` where `PTTL === -1` (never run `FLUSHDB` / `FLUSHALL` or broad pattern deletes so shared cache/session keys remain untouched!). Verify `0` `PTTL === -1` keys under `astu_rl:*` post-cleanup.


---

## 9. Workstream 04T.4 Independent Red-Team Verification (`Baseline 1953ff4` / Frozen App `6696093`)

**Workstream 04T.4 Verdict:** **`B — DESIGNS VERIFIED WITH LIMITED CORRECTIONS REQUIRED`**  
*(Repository verified at `main` HEAD `1953ff4a036e7c27d165d24756332227283795f3`; frozen code `6696093` untouched. Recursive source audit across `models/**`, `lib/**`, and `app/**` confirmed `User.profileImage` (`models/User.js:146`) is the sole persistent DB reference for avatar URLs, while `lib/authOptions.js` mirrors `User.profileImage` cleanly into session JWT tokens.)*

---

### 9.1 Verification Area A — `MediaAsset` Lifecycle Invariants

| Invariant / Sub-Check | Classification | Verified Evidence & Red-Team Correction Required |
|---|---|---|
| **A1. Active profile cannot reference a deletable asset (`reclaimed`/`pending_delete` never -> `active`)** | **`Verified`** *(within Replica Set)* | Monotonic state machine has zero reverse edges from `pending_delete` / `reclaimed` / `deleted` to `active`, UUID keys are single-use, and `withTransaction` CAS (`status: 'staging'`, `leaseExpiresAt > now`) aborts if lease expired/reclaimed. |
| **A2. Exact reference check vs. `User.exists({ profileImage })`** | **`Verified with correction`** | **Defect caught:** `models/User.js:146` has **no index** on `profileImage` (`COLLSCAN` on sweep!), and running `User.exists()` outside a tx only checks `User` once. **Required Correction:** (1) Declare non-unique sparse index `{ profileImage: 1 }` (`sparse: true`) on `User` in the `MediaAsset` schema PR (increasing total declared indexes cleanly via DBA rollout); (2) Check both `User.exists({ profileImage: asset.publicRoutePath })` AND assert `MediaAsset` status is strictly in `['reclaimed', 'pending_delete']` with matching `claimToken` (`claimedUntil > now`). *(Verified via recursive search: no `AuditLog`, `Task`, or `EvaluationAssignment` field stores avatar image URLs today; if future snapshots ever copy `profileImage`, those collections must be added to the reference predicate.)* |
| **A3. Concurrent profile updates & CAS protection** | **`Verified with correction`** | **Defect caught:** `PUT /api/employee/profile` (`L255-261`) currently runs outside `withTransaction()` without CAS, AND `lib/mongodb.js` `withTransaction()` silently falls back to `{ isTransactional: false }` on standalone MongoDB! **Required Correction:** (1) Require `opts.isTransactional === true` cleanly (abort with `503` in prod/staging if topology is standalone — never run `MediaAsset` promotions non-transactionally in prod); (2) Bind CAS match `{ _id: auth.user._id, profileImage: expectedPrevImage }` AND ownership check `{ _id: prevAsset._id, ownerUserId: auth.user._id, status: 'active' }`. |
| **A4. Late S3 `PUT` completing AFTER `15m` lease reclamation** | **`Verified with correction`** | **CRITICAL EDGE CASE CAUGHT IN 04T.3:** If `S3 PUT` hangs in flight for `>15m`, sweeper flips `staging -> reclaimed`, sends `S3 DELETE` (`404 Not Found`), and marks `deleted` — then the late TCP `PUT` lands at `T=16m` leaving an unmanaged S3 blob! **Required Correction:** (1) Enforce strict client `AbortSignal.timeout(30_000)` (`S3ObjectStorageAdapter.putObject` currently has zero request timeout!) << `staging.leaseExpiresAt` (`15m`); (2) Delay S3 final sweep on expired `staging` rows until **`now >= leaseExpiresAt + 2m`** (post-PUT-timeout settling window) so late in-flight `PUT`s have already settled or aborted cleanly before final `DELETE` + `deleted`. |
| **A5. Process termination, S3 timeout, ambiguous `DELETE`, retries & DB outages** | **`Verified`** | Durable MongoDB `MediaAsset` outbox retains every cleanup obligation across `SIGTERM`, worker crash, DB outage (`claimToken` lease expires in `5m`), and `S3 DELETE` timeouts (`nextRetryAt` exponential backoff + idempotent `404 -> deleted`). |

---

### 9.2 Verification Area B — Redis Rate-Limit Atomicity & Provider Compatibility

| Check / Mode | Classification | Findings & Mandatory Constraints |
|---|---|---|
| **B1. Existing `lib/rateLimit.js` HTTP `/pipeline`** | **`Rejected design`** | Confirmed non-atomic HTTP batching, ignores HTTP `200` subcommand `{ error }` (`PTTL = -1` permanent lockout), lacks `AbortSignal.timeout`, and `PEXPIRE NX` breaks on Redis `<7.0`. |
| **B2. Proposed `lua_eval` (`EVAL` script)** | **`Verified`** *(code design)* / **`Unresolved`** *(live campus provider `SBR-B7`)* | Single-threaded Lua `EVAL` (`INCR` + `if c == 1 or PTTL < 0 then PEXPIRE`) mathematically prevents concurrent separation of increment and TTL initialization across Redis `5/6/7+`. **Unresolved External Prerequisite:** Live campus Redis REST (`SBR-B7`) is not provisioned; must pass `IAT-06` live `EVAL` capability check (`test` subcommand, not inferred from Upstash branding). |
| **B3. Proposed `multi_exec_v7`** | **`Verified with correction`** / **`Unresolved`** *(provider)* | Inside real Redis `>= 7.0` `MULTI/EXEC`, `INCR + PEXPIRE NX + PTTL` is atomic, **EXCEPT** unlike Lua `EVAL`, it cannot run a conditional `if PTTL < 0` repair branch cleanly inside one `EXEC`! **Required Correction:** Enforce startup/`IAT-06` capability check verifying Redis `>= 7.0` + `/multi-exec` support; inspect **every** result element for `{ error }` and fail closed if `PTTL < 0` is ever returned; explicitly reject bare `/pipeline` fallback. |
| **B4. Outage, timeouts, retries, NAT & privacy (`SHA-256`, `volatile-lru`)** | **`Verified`** *(design)* / **`Unresolved`** *(staging `volatile-lru` config)* | `AbortSignal.timeout(REDIS_TIMEOUT_MS || 2000)`, zero `INCR` retries, `REDIS_STRICT_MODE=true` fast `429`, `SHA-256` account hashes, `/change-password` `requireAuth()`-before-throttle, `/register` throttle-before-`User.findOne`, and NAT-split limits are sound. `volatile-lru` eviction policy on campus Redis remains an unverified `SBR-B7` ICT prerequisite. |

---

### 9.3 Verification Area C — Six-Stage Rollback Compatibility Architecture

*(Corrects 04T.3: dual-read in new releases gives **ZERO** protection if an operator reverts code to `6696093` `v0`!)*

| Deployment Stage / Rollback Transition | Behavior & Risk Analysis | Classification | Mandatory Guardrail / Recovery Steps |
|---|---|---|---|
| **1. `v0` (`6696093` Original POSIX-only)** | Reads/writes `<cwd>/public/uploads/profiles/` only; zero `MediaAsset` or S3 awareness. | **`Verified`** | Frozen baseline today. |
| **2. `v0` -> `v1-compat` (Compatibility Release)** | Deploys `MediaAsset` schema + `GET /api/uploads/profiles/[filename]` **dual-read** (`MediaAsset`/S3 + POSIX fallback) while keeping new writes on local POSIX (`PROFILE_STORAGE_PROVIDER=local_private`, `MEDIA_SWEEP_ENABLED=false`). | **`Verified`** | Safe forward transition; `v1-compat -> v0` rollback is **lossless**. |
| **3. `v1-compat` -> `v2-s3` (S3 Activation)** | DBA deploys additive indexes; switches writes to `S3ObjectStorageAdapter` (`MediaAsset` outbox active); retains dual-read for legacy POSIX avatars. | **`Verified`** | **`v2-s3` write activation is the One-Way `v0` Rollback Boundary!** After this point, S3-only objects exist outside POSIX. |
| **4. Database & Storage Backfill Migration** | Copies legacy `public/uploads/profiles/*` -> S3 `profiles/*` + creates `active` `MediaAsset` rows (`zero` deletion of POSIX files yet!). | **`Verified`** | Keep original POSIX files intact throughout initial production soak (`MEDIA_SWEEP_ENABLED=false` for legacy cleanup). |
| **5. `v2-s3` -> `v3-clean` (Post-Soak Cutover)** | Retires local POSIX writes; enables fenced `MediaAsset` sweeper (`MEDIA_SWEEP_ENABLED=true`). | **`Verified`** | Enable only after 100% backfill parity + zero rollback window confirmed. |
| **6a. Rollback `v2-s3` / `v3-clean` -> `v1-compat`** | `v1-compat` contains dual-read S3 + POSIX logic (`User.profileImage` untouched, `MediaAsset` rows remain valid). | **`Verified`** | **Recommended Safe Application Rollback Target:** Toggle `MEDIA_SWEEP_ENABLED=false`, revert write flag or deploy `v1-compat` (`0` broken avatars). |
| **6b. Rollback `v2-s3` / `v3-clean` -> `v0` (`6696093`)** | **`6696093` CANNOT read S3 or `MediaAsset`!** Reverting straight to `v0` causes **`404` outages** for all S3-created avatars. | **`Rejected design`** *(as code-only rollback)* | **Mandatory Boundary & Recovery Procedure:** Code-only rollback to `v0` is **PROHIBITED** once S3 writes start. If emergency revert to `v0` is ever forced: (1) freeze `MEDIA_SWEEP_ENABLED=false`; (2) run `aws s3 sync` (S3 `profiles/` -> shared POSIX `public/uploads/profiles/`, `SBR-B5`); (3) verify sample `200` reads before routing traffic to `v0`. |
