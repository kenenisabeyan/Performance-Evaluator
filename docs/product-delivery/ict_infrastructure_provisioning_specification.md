# ASTU-EPMS — Campus ICT Infrastructure Provisioning Specification

**Document ID:** `ASTU-EPMS-WS03-SPEC`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Reference Baseline:** Branch `main` — commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Provisioning Status:** **`SPECIFIED BUT NOT PROVISIONED`** (Application adapters **IMPLEMENTED IN APPLICATION**; external infrastructure remains **NOT PROVISIONED**; MongoDB Atlas `DEC-02` remains **BLOCKED**)

---

## 1. Purpose & Traceability Legend

This specification translates the implemented ASTU-EPMS adapters and deployment assumptions into exact operational provisioning requirements for ASTU ICT, Network, Security, and Database personnel.

- **`IMPLEMENTED IN APPLICATION`:** Verified in repository commit `6696093`.
- **`SPECIFIED BUT NOT PROVISIONED`:** Target ICT service required for staging/production.
- **`BLOCKED BY EXTERNAL AUTHORIZATION`:** Gated on Owner / DBA / ASTU HR sign-off (`DEC-02`, `REQ-01`–`REQ-17`, Go-Live Gate `G-13`).

---

## 2. Service-by-Service Provisioning Specifications

### A. MongoDB Atlas / Production Database (`DEC-02` / `ACT-01` — `BLOCKED BY EXTERNAL AUTHORIZATION`)
- **Application Traceability:** [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js), [scripts/inspect-atlas-readonly.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/scripts/inspect-atlas-readonly.mjs), `mongoose@9.13.6`, `mongodb@7.10.1`.
- **Implementation Fact:** [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) enforces `family: 4` (IPv4 sockets), `serverSelectionTimeoutMS: 15000`, `bufferCommands: false`, and **`autoIndex: false`** when `NODE_ENV === 'production'`. `withTransaction()` requires a **Replica Set** (`topologyType !== 'Single'`); standalone MongoDB silently falls back to non-transactional sequential execution (`RSK-08`).
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED` / `BLOCKED`):**
  1. **MongoDB Version & Topology:** MongoDB `8.0`+ (or Atlas-managed `7.0`/`8.0` compatible with `mongodb@7.10.1`) deployed strictly as a **Multi-Node Replica Set** (`atlas-117j5h-shard-0` or designated ICT cluster) supporting `withTransaction`, `readConcern: snapshot`, and `writeConcern: majority`.
  2. **Network & Connectivity:** Outbound IPv4 TCP/TLS port `27017` reachability from authorized application host(s) / audit runner to all replica-set shard hosts and Atlas SRV DNS (`_mongodb._tcp.<cluster-host>`).
  3. **Least-Privilege Access:**
     - **Audit/Inspection User (`DEC-02` Gate):** Strictly `read` role on target application database (`astu_epms`) only.
     - **Runtime Application User:** Strictly `readWrite` on the single application database (`astu_epms`), **zero** `dbAdminAnyDatabase`, `clusterAdmin`, `userAdmin`, or production `createIndex`/`dropIndex` roles if separate DBA-managed index rollout is enforced.
  4. **Controlled Index Deployment (`DR-07`):** Because `autoIndex: false` is forced in production, DBA/Deployment Engineering must execute explicit out-of-band index verification/sync **only after** `DEC-02` read-only inspection and backup restoration verification succeed (`G-04`–`G-06`).
  5. **Backup & Restoration Requirements (`DEC-02` Part 4.2):** Daily automated snapshots with point-in-time recovery window / retention policy **requiring Owner + ICT/HR approval (`REQ-16`)**, plus an executed isolated restore drill per [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md).
  6. **Secret & Connection Handling:** Store `MONGODB_URI` exclusively in injected runtime secret store (never Git/logs).

### B. Private S3-Compatible Object Storage (`ACT-02` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js), [lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js), [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js), [app/api/uploads/profiles/[filename]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/uploads/profiles/%5Bfilename%5D/route.js).
- **Implementation Facts:**
  - `getEvidenceStorageProvider()` fails closed in `NODE_ENV=production` unless `EVIDENCE_STORAGE_PROVIDER=object_storage` (or explicit break-glass `ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD=true`).
  - `validateAndParseS3Endpoint()` **requires `https://`** (rejecting plain `http://` unless loopback or `S3_ALLOW_INSECURE_HTTP=true`), rejects embedded credentials, query parameters, fragments, and `..` path traversal, aligns optional endpoint base paths (`https://<host>/<base-path>`) cleanly across SigV4 `canonicalUri` and outbound URLs, signs via `AWS4-HMAC-SHA256`, attaches `x-amz-acl: private` on `PUT`, and sets `redirect: 'error'` on every fetch. *(Preserved caveat: avoid malformed `%` escapes in `S3_ENDPOINT` path segments and validate actual campus provider compatibility in staging.)*
  - **Profile Images (`RSK-02` Gap Note):** [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js) and [app/api/uploads/profiles/[filename]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/uploads/profiles/%5Bfilename%5D/route.js) currently read/write local `public/uploads/profiles/` (`<= 2MB`, authenticated streaming only). They do **not** yet invoke `S3ObjectStorageAdapter`.
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. **Evidence Storage:** Dedicated private S3-compatible bucket (AWS S3, MinIO, Ceph RGW) with **zero public read/listing ACLs**, server-side encryption at rest, HTTPS TLS 1.2+/1.3 endpoint, optional `S3_FORCE_PATH_STYLE` (`true` for MinIO/Ceph path-style, `false` for virtual-hosted), IAM user scoped strictly to `s3:PutObject`, `s3:GetObject`, `s3:HeadObject`, and `s3:DeleteObject` under `S3_BUCKET` (`evidence/*` and optional `quarantine/*` if `EVIDENCE_QUARANTINE_RETENTION=true`).
  2. **Evidence Lifecycle & Limits:** Supports max `5 MB` objects (`MAX_EVIDENCE_BYTES`) / max `25` files per assignment; lifecycle rule to clean abandoned `quarantine/` prefixes per legal retention policy (`REQ-16`).
  3. **Profile-Image Persistence (`RSK-02`):** Either mount a **shared persistent POSIX volume** at `<appRoot>/public/uploads/profiles` across all app instances OR schedule an explicit code change prior to multi-node production to route `lib/upload.js` into `S3ObjectStorageAdapter`.
  4. **Campus S3 SigV4 Verification (`G-08`):** Execute live `PUT`/`HEAD`/`GET`/`DELETE` smoke verification against the provisioned campus bucket before staging sign-off.

### C. Antivirus Scanning Service (`ACT-02` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js), [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js), [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js), [models/EvaluationEvidence.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js).
- **Implementation Facts:**
  - In `NODE_ENV=production`, `runMalwareScanHook()` **fails closed (`HTTP 503`)** unless `EVIDENCE_AV_MODE` is `clamav_tcp` or `http_webhook` (and blocks `bypassed_dev` downloads with `422` unless `EVIDENCE_AV_ALLOW_BYPASS=true`).
  - Malware scan executes **before** calling active `provider.putObject()`. Quarantined/rejected uploads return `422` and write zero active storage objects (optional `quarantine/` retention occurs only when `EVIDENCE_QUARANTINE_RETENTION=true` with `isActive: false`); `AuditLog` records SHA-256 metadata (`EVALUATION_EVIDENCE_QUARANTINED` / `EVALUATION_EVIDENCE_SCAN_FAILED`).
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. **Option 1 (`clamav_tcp`):** Dedicated ClamAV `clamd` TCP service inside private VPC (`CLAMAV_HOST`, `CLAMAV_PORT=3310`) supporting `zINSTREAM\0` streaming up to `5 MB` per upload, automatic virus signature updates (`freshclam`), and isolated VPC firewall ACLs.
  2. **Option 2 (`http_webhook`):** Internal HTTPS scanning endpoint (`EVIDENCE_AV_WEBHOOK_URL`) protected by Bearer secret (`EVIDENCE_AV_WEBHOOK_TOKEN`), accepting JSON `{ mimeType, sizeBytes, sha256, contentBase64 }` and returning `{ status: 'clean' | 'quarantined' | 'rejected', infected?: boolean, engine?: string }` within `EVIDENCE_AV_TIMEOUT_MS` (default `15000ms`).
  3. **Monitoring & Cleanup:** Alert on elevated `503` / `EVALUATION_EVIDENCE_SCAN_FAILED` rates; schedule periodic invocation of `cleanupStalePendingEvidence()` for stale pending rows if asynchronous scanning is ever added.

### D. Redis Distributed Rate Limiter (`NFR-SEC-06` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js), [app/api/auth/[...nextauth]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/%5B...nextauth%5D/route.js), [app/api/auth/forgot-password/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/forgot-password/route.js), [app/api/auth/reset-password/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/reset-password/route.js).
- **Critical Implementation Fact:** `checkDistributedRateLimit()` calls **`POST <REDIS_REST_URL>/pipeline`** with `Authorization: Bearer <REDIS_REST_TOKEN>` executing `[['INCR', ...], ['PEXPIRE', ..., 'NX'], ['PTTL', ...]]`! It does **NOT** speak raw RESP TCP (`redis://:6379`) natively. Additionally, `REDIS_STRICT_MODE=true` in `NODE_ENV=production` causes authentication endpoints (`/callback/credentials`, `/forgot-password`, `/reset-password`) to **fail closed (`429`)** when Redis REST is unconfigured or unreachable! *(Note: `/api/auth/register` and `/api/auth/change-password` currently use in-memory `checkRateLimit()`.)*
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. Upstash-compatible HTTP REST Redis endpoint (either managed REST service or private HTTPS REST proxy/Webdis in front of campus Redis) over TLS, restricted to app-tier subnet.
  2. Authenticated Bearer token (`REDIS_REST_TOKEN`), persistent/HA Redis node across restarts, and **`REDIS_STRICT_MODE=true`** in staging/production.
  3. Monitoring/alerts on Redis REST latency, 5xx errors, or unexpected authentication `429` spikes.

### E. SMTP Relay (`INT-02` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [lib/notifications/emailAdapter.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/emailAdapter.js), [lib/notifications/dispatcher.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/dispatcher.js), `nodemailer@10.6.7`.
- **Implementation Facts:** Disabled cleanly by default (`ENABLE_EMAIL_DELIVERY=false` -> `emailStatus: 'not_configured'`). When enabled (`ENABLE_EMAIL_DELIVERY=true`), `nodemailer` connects to `SMTP_HOST:SMTP_PORT` (`587` default; `SMTP_SECURE=true` for implicit TLS `:465`), optional `SMTP_USER`/`SMTP_PASS`, sends password-reset links (`NEXTAUTH_URL/auth/reset-password?token=...`) and evaluation notifications with HTML escaping. Failed sends return `{ ok: false, emailStatus: 'failed' }` without automatic background retry queue.
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. Institutional ASTU SMTP relay (`SMTP_HOST`), TLS (`STARTTLS` on `587` or SMTPS on `465`), authenticated relay credentials (`SMTP_USER`, `SMTP_PASS`).
  2. Verified institutional sender identity (`SMTP_FROM`) with valid SPF, DKIM, and DMARC DNS records for `@astu.edu.et` (or assigned domain) so password-reset messages are not quarantined as spam.
  3. Controlled smoke verification in authorized staging (`G-10`) prior to enabling `ENABLE_EMAIL_DELIVERY=true`.

### F. Reverse Proxy & HTTPS/TLS (`NFR-SEC-04` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js), [lib/authOptions.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js), [next.config.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs).
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. Nginx / Caddy / enterprise load balancer terminating **HTTPS (TLS 1.2 / 1.3)** with valid institutional X.509 certificate + automated renewal.
  2. **`X-Forwarded-For` Overwrite Security:** Proxy **must overwrite** untrusted client-supplied forwarding headers (`proxy_set_header X-Real-IP $remote_addr;` and `proxy_set_header X-Forwarded-For $remote_addr;` at edge proxy, or controlled `$proxy_add_x_forwarded_for` matching `TRUSTED_PROXY_COUNT`) alongside `TRUST_PROXY=true` in application env. Without `TRUST_PROXY=true`, all proxied users fall back to shared `'local'` IP throttling.
  3. `NEXTAUTH_URL=https://<institutional-domain>` and `ENABLE_HSTS=true` so `__Secure-*` / `__Host-*` session/CSRF cookies and `Strict-Transport-Security` activate automatically.
  4. Request ceilings: `client_max_body_size 10m` (covers 5 MB evidence + multipart overhead) and `proxy_read_timeout 60s`+ (covers AV scans & server PDF generation).

### G. Operational Health & Monitoring (`FR-ADM-04` — `SPECIFIED BUT NOT PROVISIONED`)
- **Application Traceability:** [app/api/health/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/health/route.js), [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js).
- **Required Infrastructure (`SPECIFIED BUT NOT PROVISIONED`):**
  1. Public probes: wire orchestrator liveness to `GET /api/health?probe=live` (`200 { status: 'ok', timestamp }`) and load-balancer readiness to `GET /api/health` (`200`/`503` `{ status, timestamp }`, zero DB/infra leakage).
  2. Restricted diagnostics: wire secure internal monitoring/NOC check to `GET /api/health?detail=full` authenticating with high-entropy `x-health-token: <HEALTH_CHECK_TOKEN>` (minimum 32-byte random hex) or authenticated `admin` session; never expose `HEALTH_CHECK_TOKEN` publicly.
  3. Centralized log shipping, error alerting (`HTTP 5xx`, `429` spikes, `EVALUATION_EVIDENCE_SCAN_FAILED`, `emailStatus: 'failed'`), and automated backup success alerting.
