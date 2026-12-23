# ASTU-EPMS — Workstream 04T.1 Change Authorization Matrix & Sequencing

**Document ID:** `ASTU-EPMS-WS04T-MATRIX`  
**Date Updated:** 2026-12-23  
**Git Baseline:** `main` HEAD `7e960de8ac49809d794511ca9d8b9bea6a40a0fc` (`87f78c7` / `1c75e5f` WS04T baseline) | Frozen App Baseline: `6696093`  
**Governance & Red-Team Notice:** **Nothing in this matrix has been implemented.** Per **Workstream 04T.2 Independent Red-Team Verdict (`C — SIGNIFICANT DESIGN WEAKNESSES IDENTIFIED`)**, implementation authorization for `WS04-003` (`WS04T-008`), `WS04-004`, and `WS04-005` is **HELD** pending incorporation of mandatory Section 4 Red-Team Corrections below plus explicit `SH-08` Owner & Engineering approvals (`6/6` Gate).

---

## 1. Change Type Separation & Summary Authorization Table

| Finding ID | Change Type(s) | Verified State (`87f78c7`) | Summary Proposed Action | Required Approver | Complexity |
|---|---|---|---|---|---|
| **`WS04-003` + `WS04T-008`** | `SOURCE-CODE CHANGE` *(Option 2 Rec.)* + `INFRASTRUCTURE CHANGE` *(Bucket `SBR-B4`/POSIX `SBR-B5`)* | Local disk `<cwd>/public/uploads/profiles`; pre-tx write lacks rollback cleanup (`new-user/route.js:163`); replace & `DELETE /api/users/[id]` orphan old blobs | Migrate avatars to `S3ObjectStorageAdapter` (`profiles/` prefix, **Rec.**) or RWX POSIX mount; add compensating `catch` delete + post-commit cleanup of old/deleted images + 24h sweep | **Owner (`SH-08`) + ICT (`SH-07`) + Engineering** (`Decision C`) | **Medium** |
| **`WS04-004`** | `SOURCE-CODE CHANGE` + `INFRASTRUCTURE CHANGE` *(Redis REST `SBR-B7`)* | `/register` (`L23`) & `/change-password` (`L13`) use single-node sync `checkRateLimit`; `/register` lacks email hash key; `0` distributed/outage tests | Switch both routes to `await checkDistributedRateLimit(...)` (`REDIS_STRICT_MODE=true`), add SHA-256 email key on `/register`, place throttle after `requireAuth` on `/change-password` | **Owner (`SH-08`) + Engineering + SecOps** (`Decision D`) | **Low–Medium** |
| **`WS04-005`** | `SOURCE-CODE CHANGE` | `validateAndParseS3Endpoint()` (`s3ObjectStorage.js:58`) throws unhandled `URIError` on malformed `%` path sequences | Wrap `decodeURIComponent(seg)` in `try/catch`, returning static sanitized `Error` without echoing credentials/endpoint | **Owner (`SH-08`) + Engineering** (`Decision E`) | **Low** |
| **`WS04-006`** | `DOCUMENTATION-ONLY` | `database_dba_execution_checklist.md:43` (`DBA-11`) says `` `62` `` vs `69` verified indexes across `14` models | Editorial fix `62` -> `69` citing `production_database_index_inventory.md`, followed by `Select-String` verify | **Documentation / Engineering + DBA Review** | **Trivial** |
| **`WS04-007` + `WS04T-009`** | `DEPENDENCY CHANGE` *(None now; conditional on live audit)* + `INFRASTRUCTURE CHANGE` *(CI Audit)* | `next-auth@4.24.15` optional peer `nodemailer@^7.0.7` (`EmailProvider` unused); `select.jsx:10:9` warning (`0` errors); offline `npm audit` `ENOTFOUND` | Keep `nodemailer@10.6.7`; preserve `select.jsx` or tidy via `useMemo` if UI PR opens; run connected CI `npm audit --omit=dev` (`WS04T-009`) | **Engineering + SecOps (`SH-07`)** | **Low** |
| **Staging Infra (`Track B/C`)** | `INFRASTRUCTURE CHANGE` + `DATABASE CHANGE` *(Staging Only)* | `NOT PROVISIONED`; zero staging MongoDB RS or indexes deployed (`DEC-02` prod Atlas stays strictly excluded) | Provision isolated staging RS & ICT services (`SBR-B1`–`B9`, `SBR-C1`–`C4`); inspect & additively build indexes per `69`-index inventory (`createIndex()`) | **Owner (`SH-08`) + ICT (`SH-07`) + DBA (`SH-07`)** (`Decisions A, B, F`) | **High** *(Ops/ICT)* |

---

## 2. Detailed Per-Finding Change Authorization Specifications

### A. `WS04-003` + `WS04T-008` — Profile Storage & Transactional Cleanup (`SOURCE-CODE CHANGE` + `INFRASTRUCTURE CHANGE`)
- **Finding ID:** `WS04-003` + `WS04T-008` (`SBR-E1` / `SBR-B5`)
- **Root Cause:** `lib/upload.js` (`L65-77`) hardcodes local container filesystem writes; `POST /api/new-user` (`L163`) writes before `withTransaction()` (`L185`) without `catch` rollback; `PUT /api/employee/profile` (`L159`, `L255`) and `DELETE /api/users/[id]` (`L275`) leave prior/deleted avatar files orphaned.
- **Affected Files:** `lib/upload.js`, `app/api/uploads/profiles/[filename]/route.js`, `app/api/new-user/route.js`, `app/api/employee/profile/route.js`, `app/api/users/[id]/route.js`, optional CLI reconciliation script under `scripts/`.
- **Proposed Source Changes:** Add provider toggle (`local_private` vs `object_storage` using `S3ObjectStorageAdapter` w/ `profiles/` prefix); update `GET /api/uploads/profiles/[filename]` to stream from active provider; add post-upload rollback cleanup in `catch` blocks (`POST /api/new-user`, `PUT /api/employee/profile`); add post-commit cleanup of superseded/deleted avatar keys; add 24h-grace idempotent sweep helper.
- **Database Impact:** **None** (schema field `User.profileImage` keeps `/api/uploads/profiles/<uuid>.<ext>` contract).
- **Infrastructure Impact:** Either reuse private staging/prod S3 bucket (`SBR-B4`) with IAM `Put/Get/Head/Delete` on `profiles/*` (**Recommended**) OR mount RWX persistent POSIX volume at `public/uploads/profiles` with coordinated snapshots (`SBR-B5`).
- **Security Impact:** Keeps `2MB` limit, MIME + magic-byte checks, `UUID_FILE_REGEX`, `nosniff`, and `requireAuth()` private streaming; eliminates dangling PII avatars on user deletion and split-brain container leaks.
- **Backward Compatibility:** Fully compatible — existing `/api/uploads/profiles/<uuid>.<ext>` API URLs remain unchanged.
- **Automated Tests:** Magic-byte/oversize rejection; failed `POST /api/new-user` transaction asserts zero orphan file left; `PUT /api/employee/profile` photo swap asserts previous photo deleted only after commit; `DELETE /api/users/[id]` deletes avatar; S3 mock stream + 24h-grace idempotent sweep test.
- **Manual Acceptance Tests:** Upload avatar -> container restart & cross-instance `GET` (`IAT-04` part e) returns `200`; delete test user verifies object removed.
- **Rollback Strategy:** Revert scoped PR commit (`git revert`); if S3 mode toggled via env, switch `PROFILE_STORAGE_PROVIDER=local_private` only where RWX POSIX volume holds prior objects; zero DB migration rollback needed.
- **Required Approver & Resources:** Project Owner (`SH-08`, Decision C), ICT Infrastructure Lead (`SH-07`), Application Engineering (`SH-08`); requires staging S3 bucket or RWX POSIX mount + ~2–3 engineering days.
- **Estimated Engineering Complexity:** **Medium**

### B. `WS04-004` — Distributed Rate Limiting on `/register` & `/change-password` (`SOURCE-CODE CHANGE` + `INFRASTRUCTURE CHANGE`)
- **Finding ID:** `WS04-004` (`SBR-E2`)
- **Root Cause:** `app/api/auth/register/route.js` (`L23`) and `app/api/auth/change-password/route.js` (`L13`) call synchronous single-node `checkRateLimit()` (`lib/rateLimit.js`) rather than `checkDistributedRateLimit()`.
- **Affected Files:** `app/api/auth/register/route.js`, `app/api/auth/change-password/route.js`, `tests/security-auth.test.mjs`, `tests/phase04e-infra-security.test.mjs`.
- **Proposed Source Changes:** Replace `checkRateLimit(...)` with `await checkDistributedRateLimit(...)` in both routes; on `/register`, parse/validate email format cleanly then enforce SHA-256 `getAccountRateLimitKey('auth:register', email)` alongside `getClientKey(request, 'register')`; preserve `Retry-After` headers and `429` opaque errors.
- **Database Impact:** **None**.
- **Infrastructure Impact:** Depends on Upstash-compatible Redis HTTP REST (`REDIS_REST_URL`, `REDIS_REST_TOKEN`, `REDIS_STRICT_MODE=true`, `SBR-B7`) + trusted proxy forwarding (`TRUST_PROXY=true`, `TRUSTED_PROXY_COUNT`, `SBR-B2`) in staging/production.
- **Security Impact:** Closes multi-instance rate-limit bypass (`N`x multiplier), enforces fail-closed `429` on Redis outages in prod, preserves IP/account privacy via SHA-256 digests, prevents spoofed `X-Forwarded-For` bypasses.
- **Backward Compatibility:** Transparent `201`/`200`/`429` HTTP contract; single-node dev/test continues using in-memory fallback cleanly when Redis env is unset and `REDIS_STRICT_MODE !== 'true'`.
- **Automated Tests:** Parallel `Promise.all` concurrency burst tests hitting mock/test Redis `/pipeline`; `REDIS_STRICT_MODE=true` + `NODE_ENV=production` outage test returning `429`; spoofed `X-Forwarded-For` hop test (`TRUST_PROXY=true`); normalized email case/whitespace throttling test.
- **Manual Acceptance Tests:** Execute `IAT-06` & `IAT-08` across 2 staging instances hitting `/register` and `/change-password`.
- **Rollback Strategy:** Single-commit `git revert` restores legacy sync `checkRateLimit` (with temporary Owner risk waiver if single-instance staging only).
- **Required Approver & Resources:** Project Owner (`SH-08`, Decision D), Application Engineering Lead (`SH-08`), SecOps (`SH-07`); ~1 engineering day + staging Redis REST (`SBR-B7`).
- **Estimated Engineering Complexity:** **Low–Medium**

### C. `WS04-005` — S3 Endpoint Validation & Safe Decoding (`SOURCE-CODE CHANGE`)
- **Finding ID:** `WS04-005` (`SBR-E3`)
- **Root Cause:** `validateAndParseS3Endpoint()` (`lib/storage/s3ObjectStorage.js:58`) calls `decodeURIComponent(seg)` without `try/catch`, throwing unhandled `URIError` on malformed `%` path sequences that pass `new URL(...)`.
- **Affected Files:** `lib/storage/s3ObjectStorage.js`, `tests/phase04e-infra-security.test.mjs`.
- **Proposed Source Changes:** Wrap `decodeURIComponent(seg)` (`L58`) in `try/catch` throwing `new Error('S3 endpoint base path contains invalid percent-encoding')`; keep static non-secret error text across all validation throws.
- **Database & Infrastructure Impact:** **None**.
- **Security Impact:** Prevents unexpected `URIError` crashes on misconfigured `S3_ENDPOINT` while preserving HTTPS, host, embedded-credential rejection, query/hash rejection, and `..`/`\` traversal guards.
- **Backward Compatibility:** `100%` backward-compatible for all valid URLs and base paths.
- **Automated Tests:** Regression unit tests in `phase04e-infra-security.test.mjs` for malformed `%ZZ`/`%2`, valid multi-segment base path preservation, traversal rejection, and secret redaction assertions.
- **Manual Acceptance Tests:** Negative config test in staging preflight (`IAT-04`).
- **Rollback Strategy:** Single-line `git revert`.
- **Required Approver & Resources:** Project Owner (`SH-08`, Decision E), Application Engineering Lead (`SH-08`); ~0.25 engineering day.
- **Estimated Engineering Complexity:** **Low**

### D. `WS04-006` — Database Index Count Consistency (`DOCUMENTATION-ONLY`)
- **Finding ID:** `WS04-006` (`SBR-E4`)
- **Root Cause:** Stale editorial count `` `62` `` remains at line `43` (`DBA-11`) of `docs/product-delivery/database_dba_execution_checklist.md` vs programmatic `69` across all `14` models.
- **Affected Files:** `docs/product-delivery/database_dba_execution_checklist.md` (`L43`), plus status reconciliation in `staging_defect_register.md` (`WS04-006`) and `workstream_04s_decision_and_assignment_register.md` (`SBR-E4`) after verify.
- **Proposed Changes:** Editorial update `62` -> `69` with link to `production_database_index_inventory.md`; zero schema/index/model/Phase 04E report changes.
- **Database / Infra / Security Impact:** Zero automated DB mutation (`DATABASE CHANGE` happens strictly later in Track C additive `createIndex()` rollout, never `syncIndexes()`).
- **Backward Compatibility:** Preserves audit history cleanly.
- **Automated & Manual Acceptance Tests:** Re-run zero-DB `14`-model index count script (`TOTAL_INDEXES=69`) + `Select-String` scan verifying no stale `62` index count remains in `docs/product-delivery/`.
- **Rollback Strategy:** `git revert` documentation commit.
- **Required Approver & Resources:** Engineering / DBA documentation review; ~0.1 day.
- **Estimated Engineering Complexity:** **Trivial**

### E. `WS04-007` + `WS04T-009` — Dependency Peer Compatibility & Registry Audit (`DEPENDENCY CHANGE: NONE NOW` + `INFRASTRUCTURE CHANGE: CI AUDIT`)
- **Finding ID:** `WS04-007` + `WS04T-009` (`SBR-E5`)
- **Root Cause:** `next-auth@4.24.15` optional `nodemailer@^7.0.7` peer mismatches patched `nodemailer@10.6.7` in `npm ls` (`EmailProvider` unused in `lib/authOptions.js`); `components/ui/select.jsx:10:9` emits 1 non-blocking lint warning; offline `npm audit --omit=dev` failed DNS (`ENOTFOUND registry.npmjs.org`).
- **Affected Files:** None modified now (`package.json`, `package-lock.json`, `components/ui/select.jsx` preserved at `6696093`).
- **Proposed Changes:** Zero dependency downgrades/upgrades without live audit evidence; run connected `npm ci --ignore-scripts && npm audit --omit=dev` in staging CI (`WS04T-009`); optionally wrap `items` initialization in `useMemo` in `select.jsx` only if bundled into an approved UI PR.
- **Database / Infra Impact:** Connected CI/staging build runner requires npm registry access during build-time vulnerability scan.
- **Security Impact:** Avoids reintroducing `nodemailer@7.x` CVEs; enforces pre-deploy live CVE verification (`WS04T-009`).
- **Backward Compatibility:** Zero runtime or API change.
- **Automated & Manual Acceptance Tests:** Connected `npm audit --omit=dev` (`0 vulnerabilities`), `npm run lint` (`0` errors), `npm run build`, and `phase04e-infra-security.test.mjs` email adapter tests (`#8`).
- **Rollback Strategy:** N/A (frozen lockfile preserved).
- **Required Approver & Resources:** Application Engineering Lead + SecOps (`SH-07`); ~0.25 day in connected staging CI.
- **Estimated Engineering Complexity:** **Low**

---

## 3. Recommended Safe Implementation Sequence (Post-Authorization Only)

Execute **strictly in order** once Workstream 04S Decisions **A–F** and named leads pass `6/6` verification:

1. **Step 1 (`DOCUMENTATION-ONLY` — Prerequisite for DBA Staging):** Apply and verify controlled `WS04-006` edit (`62` -> `69` in `database_dba_execution_checklist.md` `L43`) so DBA additive staging index rollout (`SBR-C3`) uses a single unambiguous `69`-index target.
2. **Step 2 (`SOURCE-CODE CHANGE` — Lowest Risk Utility Hardening):** Implement authorized `WS04-005` (`decodeURIComponent` `try/catch` + negative `%ZZ` tests) because `S3ObjectStorageAdapter` is shared by both evidence storage and recommended profile storage (`WS04-003`).
3. **Step 3 (`SOURCE-CODE CHANGE` — Auth Security Parity):** Implement authorized `WS04-004` (`/register` & `/change-password` migration to `checkDistributedRateLimit` + account key on `/register` + concurrency/outage tests) cleanly in readiness for `SBR-B7` Redis REST verification.
4. **Step 4 (`SOURCE-CODE CHANGE` + `INFRASTRUCTURE CHANGE` — Coupled Lifecycle Fix):** Implement authorized `WS04-003` + `WS04T-008` together (do **NOT** fix orphan timing on local disk separately only to rewrite it days later for S3) once Owner Decision C confirms S3 vs. shared POSIX storage, verifying full upload/tx-abort/replace/delete/24h-sweep tests.
5. **Step 5 (`DEPENDENCY` / `BUILD GATE` + `DATABASE CHANGE` Staging):** Run full local regression suite (`npm run lint`, full `npm test` + `--replSet rs0`, `npm run build`), execute connected staging CI `npm audit --omit=dev` (`WS04T-009`), then proceed to ICT/DBA staging provisioning (`SBR-B1`–`B9`, `SBR-C1`–`C4`, additive `createIndex()` without `syncIndexes()`, and `IAT-01`–`IAT-10`).

---

## 4. Workstream 04T.2 Independent Red-Team Review & Mandatory Corrections (`Verdict: C`)

| Original Proposal | Confirmed Strengths | Red-Team Defects Identified (`Blocking Pre-Impl`) | Mandatory Design Corrections Before Coding | Required Test Topology | Separated App vs Data Rollback |
|---|---|---|---|---|---|
| **`WS04-003` + `WS04T-008`** (S3 Avatars + 24h Sweep) | Reuses private `S3ObjectStorageAdapter` (`x-amz-acl: private`), `2MB`/magic-byte validation | (1) `24h` sweep vs `User.distinct` TOCTOU & clock skew can delete active profile image (`404`); (2) `PUT /api/employee/profile` lacks CAS (`__v` / prev image); (3) inline `catch`/post-commit delete non-durable on crash | Add **`MediaAsset` DB outbox/lease** (`staging` -> `active` -> `pending_delete` -> `reclaimed`), **CAS check** (`staging` untouched + expected prev `profileImage`) inside `withTransaction()`, and distributed lease-locked sweeper verifying `User.exists()` first | **Replica Set (`--replSet rs0`)** (`PUT` concurrency, tx abort, crash-recovery sweep, lease-reclaim abort) | **Dual-read** POSIX+S3 during cutover; halt sweeper (`MEDIA_SWEEP_ENABLED=false`) on rollback; never orphan S3 objects |
| **`WS04-004`** (`INCR + PEXPIRE NX + PTTL` Pipeline) | Uses SHA-256 `getAccountRateLimitKey`, `extractTrustedClientIp`, `REDIS_STRICT_MODE` | (1) HTTP `/pipeline` ≠ atomic & `PEXPIRE NX` fails on Redis `<7.0`; (2) `lib/rateLimit.js` ignores HTTP 200 `{ error }` entries -> **permanent `PTTL = -1` lockouts**; (3) no `fetch` `AbortSignal.timeout`; (4) low IP limits risk campus NAT lockouts | Switch to single-round-trip **Lua `EVAL`** (`INCR` + `if c==1 or PTTL<0 then PEXPIRE`) with fallback subcommand-error check, `AbortSignal.timeout`, zero `INCR` retries, NAT-aware IP ceilings, Redis `volatile-lru` (`SBR-B7`), and `requireAuth` before DB lookup on `/change-password` | Standalone / mock HTTP REST (`Promise.all` bursts, `{ error }` partial failure, timeout fail-closed, `X-Forwarded-For` spoof) | Maintain compatible key TTLs; flush any `TTL == -1` `astu_rl:*` keys separately during rollback recovery |
| **`WS04-005`** (`decodeURIComponent` `try/catch`) | Preserves HTTPS, host, credential, query, and hash rejections | `new URL()` collapses `/%2e%2e/x` -> `/x` **before** `rawPath.includes('..')` runs; `%5c` (`\`) & `%2f` (`/`) bypass pre-decode check and re-encode ambiguously | Validate **raw pre-URL path** for `..`, `\`, `%2e`, `%2f`, `%5c`, `%25` prior to `new URL()`, keep `decodeURIComponent` `try/catch` returning static non-secret error, preserve valid `/minio/epms/` base paths | Pure unit tests (`%ZZ`, `%2e%2e`, `%5c`, `%2f`, `%25`, cred redaction, valid base-path check) | Single-commit `git revert` safe (zero persisted storage/DB impact) |
| **`WS04-006`** & **`WS04-007`** | `14`-model/`69`-index programmatic check; avoids unsafe `nodemailer` downgrade | Offline sandbox could not verify live `npm audit --omit=dev` (`ENOTFOUND`) | Keep `62` -> `69` doc fix gated via schema verify (`WS04-006`); require live connected `npm audit --omit=dev` (`WS04T-009`) on frozen `package-lock.json` during staging CI build | Zero-DB model script + `Select-String` (`WS04-006`); connected CI `npm audit --omit=dev` (`WS04T-009`) | Doc `git revert` safe |


---

## 5. Workstream 04T.3 Test & Acceptance Matrix, Separated Gates & Final Readiness (`Verdict: A`)

### 5.1 Required Verification & Acceptance Matrix

| Req ID | Test Name | Environment | Setup | Concurrent / Failure Condition | Expected DB State | Expected Storage / Redis State | Expected HTTP Response | Required Acceptance Evidence |
|---|---|---|---|---|---|---|---|---|
| **`WS04-003`** | `media-put-fail-abort` | Isolated `--replSet rs0` + S3 mock | Existing `User` (`key0`), mock S3 `500` | `S3 putObject` fails mid-upload | `User.profileImage === key0`; no `active` row for new asset | Zero orphan object stored in S3 | `503 Service Unavailable` | Vitest/Node test log + `MediaAsset` assertions |
| **`WS04-003` / `008`** | `media-tx-abort-sweep` | Isolated `--replSet rs0` + S3/Local | Upload `key1` (`staging` lease) | Inject MongoDB tx abort / crash after `S3 PUT` | `User` unchanged (`key0`); `key1` `staging` expires -> `reclaimed` -> `deleted` | `key1` deleted cleanly by sweeper; `key0` intact | `409` / `500` on aborted create/put | Passed RS test showing `S3 headObject(key1) === false` post-sweep |
| **`WS04-003`** | `media-concurrent-cas` | Isolated `--replSet rs0` + S3 | User holds `key0` (`active`) | Parallel `Promise.all` of 2 `PUT /api/employee/profile` photo updates (`key1`, `key2`) | Exactly 1 winner (`active`), `key0` -> `pending_delete`; loser aborted -> `reclaimed`/`deleted` | Winner blob intact; `key0` + loser blob deleted after sweep | `1 x 200`, `1 x 409` (or retryable conflict) | RS concurrency log proving active `User.profileImage` exists in S3 |
| **`WS04-003`** | `media-lease-race-fence` | Isolated `--replSet rs0` | `staging` lease expired (`leaseExpiresAt < now`) | Sweeper claims `staging -> reclaimed` while slow tx tries `staging -> active` | `staging -> active` CAS returns `null`; tx aborts; `User` keeps `key0` | Sweeper safely deletes expired key; zero active pointers to deleted blob | `409` / `500` | RS unit/integration test asserting `0` dangling pointers |
| **`WS04-003`** | `media-s3-delete-retry` | Isolated `--replSet rs0` + S3 mock | `DELETE /api/users/[id]` marks `pending_delete` | First S3 `DELETE` times out (`timeout`), second returns `404`/`204` | `User` deleted; `deleteAttempts === 1` -> next retry `status === 'deleted'` | Object absent from S3 after retry | `200` on `DELETE /api/users/[id]` | Outbox backoff + idempotent `404 -> deleted` log |
| **`WS04-003`** | `media-dual-read-rollback` | Isolated RS + Staging | Legacy POSIX avatar + new S3 `MediaAsset` avatar | Toggle write provider back to `local_private` with dual-read active | Both `User` records intact; `MEDIA_SWEEP_ENABLED=false` | Both local & S3 avatars readable cleanly (`200`) | `200 image/*` (`nosniff`) | Staging dual-read smoke log |
| **`WS04-004`** | `rl-concurrent-burst` | Live Staging Redis REST (`IAT-06`) + Unit | `max=5, windowMs=60000` | `20` concurrent `Promise.all` requests across 2 simulated instances | DB untouched on rejected calls (`429`) | Exact counter `= 20`, single key with valid `PTTL > 0` (`<= 60000`), verified `lua_eval` or `multi_exec_v7` | `5 x 200/201`, `15 x 429` (`Retry-After`) | Provider integration log (**not mocked**) |
| **`WS04-004`** | `rl-http200-cmd-error` | Unit / Mock REST | Mock HTTP `200` w/ `[{result:1},{error:"ERR"}]` | Execute limiter under `REDIS_STRICT_MODE=true` (`prod`) | N/A | Limiter rejects HTTP 200 subcommand error cleanly; never treats key as allowed w/ `TTL = -1` | `429` fail-closed | `phase04e-infra-security.test.mjs` assertion |
| **`WS04-004`** | `rl-timeout-fail-closed` | Unit / Hung Socket | Mock Redis TCP hang (`>2500ms`) | `REDIS_TIMEOUT_MS=500`, `REDIS_STRICT_MODE=true` | Zero hanging MongoDB queries | Zero retry amplification (`fetch` called once) | `429` within `<= 1000ms` | Latency & single-call assertion |
| **`WS04-004`** | `rl-policy-nat-ordering` | Isolated MongoDB + Mock Redis | `/register` (existing vs new email) & `/change-password` | Unauth `/change-password` vs excess `/register` (`>max`) | `change-password` rejects unauth BEFORE rate limit/User lookup; `/register` rejects `429` BEFORE `409` duplicate email lookup | Redis stores SHA-256 hashes only (`0` raw emails); `volatile-lru` verified on staging Redis (`IAT-06`) | Unauth `401`; throttled `429` | Route negative & header-spoof test logs |
| **`WS04-005`** | `s3-adversarial-url` | Pure Unit (no DB) | Test vector matrix (`10` inputs) | `%ZZ`, `/%2e%2e/x`, `/a%2fb`, `/a%5cb`, `/%252e%252e/x`, embedded creds, `?q=1`, `/minio/epms/` | N/A | Zero `S3ObjectStorageAdapter` HTTP requests fired on rejected inputs | Sanitized `Error` (no `URIError`, no secret leak); `/minio/epms/` passes | Passing assertions in `phase04e-infra-security.test.mjs` |
| **`WS04-006`** | `dba-index-parity-doc` | Zero-DB Local CLI | Read-only ESM `models/*.js` + `Select-String` | Inspect `DBA-11` vs `14` models | Zero DB connections; `syncIndexes()` never run | N/A | N/A | `TOTAL_MODELS=14 TOTAL_INDEXES=69` & zero stale `62` match |
| **`WS04-007` / `009`** | `full-suite-and-ci-audit` | Full Local + Connected Staging CI | Post-PR frozen commit | Full `npm run lint`, **full `npm test` (all 11+ suites incl. `--replSet rs0`)**, `npm run build`, connected `npm audit --omit=dev` | `0` test failures across complete suite (targeted tests insufficient!) | `0` Critical/High production vulnerabilities | Build exit `0` | Archived CI logs before staging deploy |

### 5.2 Independent Approval Gates & Coding Readiness Status

| Approval Gate | Scope Covered | Infrastructure Prerequisite? | Required Approver(s) (`Workstream 04S`) | Design Corrected & Ready for Scoped Coding Authz? |
|---|---|---|---|---|
| **Gate A (`WS04-006`)** | `DOCUMENTATION-ONLY`: Fix `DBA-11` `62` -> `69` in `database_dba_execution_checklist.md` | **None** *(decoupled from staging infra)* | Documentation / Engineering + DBA Signoff | **YES — Ready for Doc Approval** |
| **Gate B (`WS04-003` + `WS04T-008`)** | `MediaAsset` outbox + RS CAS + `S3ObjectStorageAdapter` avatars + dual-read | Staging S3 bucket (`SBR-B4`) OR RWX POSIX (`SBR-B5`) for integration | Owner Decision C (`SH-08`) + ICT (`SH-07`) + Engineering | **YES — Ready for Scoped Authz** *(Local RS tests runnable pre-bucket; live S3 verified at `IAT-04`)* |
| **Gate C (`WS04-004`)** | Lua `EVAL` / verified `MULTI/EXEC` v7 rate limiter + `/register` & `/change-password` migration | Target staging Redis REST capability verify (`IAT-06`: Lua vs v7 + `volatile-lru`) | Owner Decision D (`SH-08`) + Engineering + SecOps (`SH-07`) | **YES — Ready for Scoped Authz** *(Provider capability retained as `IAT-06` runtime verification)* |
| **Gate D (`WS04-005`)** | Pre-URL raw path + `decodeURIComponent` `try/catch` + adversarial regression tests | **None** *(pure unit + runtime config)* | Owner Decision E (`SH-08`) + Engineering | **YES — Ready for Scoped Authz** |
| **Gate E (`WS04-007` + `WS04T-009`)** | Optional peer caveat retention + connected CI `npm audit --omit=dev` | Connected staging CI registry access | Engineering + SecOps (`SH-07`) | **YES — Audit Gate Specified; Execution Awaits Connected CI** |

### 5.3 Summary Readiness Statement (`Workstream 04T.3`)
- **Corrected & Verified Designs:** All five technical workstreams (`WS04-003`/`008`, `WS04-004`, `WS04-005`, `WS04-006`, `WS04-007`/`009`) plus separated app/DB/storage/Redis rollback designs are complete and satisfy every red-team safety invariant.
- **Remaining Technical Defects in Current Frozen `6696093` Code:** `WS04-003`/`WS04T-008`, `WS04-004`, and `WS04-005` remain present in frozen code until scoped PRs are authorized and implemented; `WS04-006` remains open pending doc approval.
- **Provider-Dependent Assumptions Retained Explicitly:** Whether campus Redis REST supports Lua `EVAL` or requires Redis `7.0+` `/multi-exec` (`SBR-B7`), actual campus NAT IP concurrency density, third-party S3 path-style compatibility (`SBR-B4`), and live npm registry audit output (`WS04T-009`).
- **Governance State Unchanged:** Workstream 04S Decisions **A–F** remain **`NOT PROVIDED`**, named ICT/DBA/SecOps/Engineering leads remain **`UNASSIGNED`**, and **zero implementation, provisioning, migration, or deployment has started**.


---

## 6. Workstream 04T.4 Final Red-Team Verification & Implementation-Readiness Gate (`Verdict: B`)

### 6.1 Executable Verification & Provider Acceptance Matrix

| Scenario Required | Verification Type | Pass / Acceptance Criteria | Status Today |
|---|---|---|---|
| **Concurrent avatar updates (`PUT` race)** | Automated (`--replSet rs0` + S3 mock) | Parallel `Promise.all` of 2 photo replacements yields `1 x 200` + `1 x 409` CAS rejection; `User.profileImage` resolves cleanly (`200`), loser + replaced `MediaAsset` become `deleted` | **Specified — Pending Gate B Authz** |
| **Late S3 `PUT` after lease expiry** | Automated (`--replSet rs0` + delayed S3 stream) | `putObject` uses `AbortSignal.timeout(30s)`; simulated slow `PUT` past `leaseExpiresAt` + `2m` settling window is purged cleanly (`deleted`) and aborted from DB activation (`0` dangling objects, `0` `404` profiles) | **Corrected in 04T.4 — Pending Gate B Authz** |
| **Worker crash pre- & post-DB commit / failed delete** | Automated (`--replSet rs0` + fault inject) | Crash after `S3 PUT` reclaims expired `staging` lease cleanly; DB fail after `S3 DELETE` expires `claimedUntil` (`5m`) and next pass finishes `404 -> deleted` | **Specified — Pending Gate B Authz** |
| **Sweeper race with profile update (`claimToken` fence)** | Automated (`--replSet rs0`) | Stale worker with expired `claimToken` fails `{ _id, claimToken }` completion write; `User.exists()` indexed check prevents live blob deletion | **Corrected in 04T.4 — Pending Gate B Authz** |
| **S3 `PUT`/`DELETE` timeout & idempotent cleanup** | Automated (Unit/RS + mock timeout) | `PUT` timeout aborts cleanly (`503`, `User` unchanged); `DELETE` timeout increments `deleteAttempts` & retries via `nextRetryAt` backoff | **Specified — Pending Gate B Authz** |
| **Redis atomicity under burst (`lua_eval` / `multi_exec_v7`)** | **Provider-Dependent Staging (`IAT-06`)** + Unit | `20` parallel calls against `max=5` across 2 app instances return exact `5 x allow` + `15 x 429`, single key with `0 < PTTL <= windowMs`, capability probe passed (`EVAL` or Redis `>=7` `/multi-exec`), bare `/pipeline` rejected | **Unresolved (`SBR-B7` Unprovisioned)** |
| **Redis command-level HTTP 200 error, timeout & incompatibility** | Automated (`phase04e-infra-security.test.mjs`) | HTTP `200` `{ error: "ERR..." }` -> fail-closed `429` (`0` permanent `-1` keys); TCP stall > `REDIS_TIMEOUT_MS` -> fail-closed `429` with `fetch` called once (`0` retries); missing `EVAL`/Redis 6 `/multi-exec` fails probe | **Corrected in 04T.4 — Pending Gate C Authz** |
| **6-stage Avatar Rollback (`v2-s3` -> `v1-compat` vs `v0`)** | Automated + Staging (`IAT-04`) | `v2-s3 -> v1-compat` serves both legacy POSIX and S3 avatars (`200`); `v2-s3 -> v0` blocked cleanly unless S3->POSIX sync completes first | **Corrected in 04T.4 — Pending Gate B Authz** |

### 6.2 Final Implementation-Readiness Gate Table (`Scope-by-Scope`)

| Engineering Scope | Current Status (`WS04T.4`) | Readiness Decision | Required Corrections / Blocking Dependencies Before Implementation | Approver(s) Required (`Workstream 04S`) |
|---|---|---|---|---|
| **`WS04-006`** (`DBA-11` `62 -> 69` index doc fix) | **`Verified`** | **READY FOR DOC APPROVAL** | Zero blockers; decoupled from staging infra & `MediaAsset` index addition (note: if `MediaAsset` + `User.profileImage` index are added later in Gate B, inventory becomes `15` models / `75` indexes at PR close) | Documentation / Engineering + DBA Signoff |
| **`WS04-005`** (S3 endpoint pre-URL grammar & `%ZZ` guard) | **`Verified`** | **READY FOR SCOPED CODING AUTHZ** | Implement pre-`new URL()` dot/separator/double-encoding guard + `decodeURIComponent` `try/catch` + adversarial tests | Owner Decision E (`SH-08`) + Engineering |
| **`WS04-003` + `WS04T-008`** (`MediaAsset` outbox, RS CAS, dual-read, rollback) | **`Verified with correction`** | **READY ONCE 04T.4 CORRECTIONS INCLUDED** *(Runtime S3 unverified)* | Incorporate `User.profileImage` sparse index, strict RS-only assertion (reject non-tx standalone in prod), `S3 PUT` `30s` timeout + `2m` settle window, `v1-compat` safe rollback rule; live S3 test awaits `SBR-B4` | Owner Decision C (`SH-08`) + ICT + Engineering |
| **`WS04-004`** (Redis `lua_eval` / verified `v7` limiter) | **`Verified with correction`** / **Provider `Unresolved`** | **READY FOR SCOPED CODING WITH `IAT-06` PROBE** *(Staging Blocked on `SBR-B7`)* | Reject bare `/pipeline`; implement startup/`IAT-06` capability probe (`EVAL` vs `v7 /multi-exec`), `AbortSignal.timeout`, zero `INCR` retries, NAT IP split, `PTTL < 0` fail-closed; live staging requires `SBR-B7` (`volatile-lru`) | Owner Decision D (`SH-08`) + Engineering + SecOps |
| **`WS04-007` + `WS04T-009`** (Dependency peer & live audit) | **`Verified`** *(runtime)* / **Audit `Unresolved`** | **AUDIT GATE SPECIFIED — BLOCKED ON CONNECTED CI** | Keep `nodemailer@10.6.7` locked; run live connected `npm audit --omit=dev` cleanly during staging build (`WS04T-009`) | Engineering + SecOps (`SH-07`) |

*(All Workstream 04S Owner Decisions **A–F** remain `NOT PROVIDED`, all named leads remain `UNASSIGNED`, and frozen baseline `6696093` remains untouched.)*
