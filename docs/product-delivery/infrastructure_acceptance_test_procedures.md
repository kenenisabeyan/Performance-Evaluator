# ASTU-EPMS — Infrastructure Acceptance Test Procedures

**Document ID:** `ASTU-EPMS-WS03-TEST`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Execution Notice:** None of these live-infrastructure tests have been executed against campus/Atlas services yet; status is **`SPECIFIED BUT NOT PROVISIONED`** / **`BLOCKED`** (`DEC-02`). Do **not** run against production databases without explicit Owner + DBA clearance.

---

## Acceptance Test Suite (`IAT-01` through `IAT-10`)

### `IAT-01` — MongoDB Connection & Replica-Set Verification (`DEC-02` / `ACT-01`)
1. **Preconditions:** Outbound IPv4 TCP `:27017` open from authorized host to Atlas/cluster; read-only DB user provisioned; `MONGODB_URI` injected securely.
2. **Test Procedure:** Execute DNS/socket reachability + `ATLAS_INSPECT_CONFIRMED=true node --import ./tests/register-alias.mjs scripts/inspect-atlas-readonly.mjs`, and call authenticated `GET /api/health?detail=full` on staging app.
3. **Expected Result:** Read-only probe logs document counts & anonymized legacy statuses cleanly without error; `/api/health?detail=full` reports `database.pingOk: true`, `database.state: 'connected'`, `database.replicaSet: true`.
4. **Evidence to Retain:** Redacted CLI output (zero PII/secrets) + health JSON snapshot + timestamp.
5. **Failure Classification:** Critical Blocker (`G-04` / `DEC-02` fails if `ETIMEDOUT`, auth failure, or `replicaSet: false`).
6. **Responsible Role:** Unassigned — Database Administration (DBA) + Infrastructure/Network Admin.

### `IAT-02` — Database Least-Privilege Authorization & Explicit Index Verification
1. **Preconditions:** Staging/restored DB available; `NODE_ENV=production` (`autoIndex: false`); application DB user created with `readWrite` on app DB only.
2. **Test Procedure:** Start app with `NODE_ENV=production`, attempt `eval` / collection queries before and after controlled out-of-band DBA index deployment (`syncIndexes` on restored staging copy), verify `db.getUsers()` / `rolesInfo`, and confirm `EvaluationAssignment` duplicate key `{ cycle, evaluatee }` rejects race inserts (`11000`).
3. **Expected Result:** App user cannot perform `clusterAdmin` or unintended production DDL during startup (`autoIndex: false` verified); all unique/query indexes active via DBA runbook.
4. **Evidence to Retain:** Redacted `getIndexes()` parity dump + role definition output.
5. **Failure Classification:** High Blocker (`G-06`).
6. **Responsible Role:** Unassigned — Database Administration (DBA).

### `IAT-03` — Isolated Backup Restoration Drill (`DEC-02` Part 4.2)
1. **Preconditions:** Production snapshot or `mongodump` archive exists; separate isolated restore target provisioned (never live production).
2. **Test Procedure:** Follow §3 of [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md) (`restore -> countDocuments parity -> index parity -> read-only login & legacy query smoke test`).
3. **Expected Result:** Collection counts match snapshot metadata 100%; indexes intact; test instance login and `{ schemaVersion: { $ne: 2 } }` queries succeed within RTO.
4. **Evidence to Retain:** Snapshot ID/SHA-256, restore duration, parity table, DBA + Owner sign-offs.
5. **Failure Classification:** Critical Blocker (`G-05`).
6. **Responsible Role:** Unassigned — Database Administration (DBA) + Product/Owner Authorization.

### `IAT-04` — Private S3 Storage Upload, Download, Delete & SigV4 Compatibility (`G-08`)
1. **Preconditions:** `EVIDENCE_STORAGE_PROVIDER=object_storage`, S3 credentials configured, `S3_BUCKET` private (public access blocked).
2. **Test Procedure:** In staging: (a) upload clean PDF via authenticated `POST /api/evaluation-evidence` (`201`), verify response omits `storageKey`; (b) verify unauthenticated direct HTTPS `GET` to bucket object URL returns `403 AccessDenied`; (c) download via authenticated `GET /api/evaluation-evidence/[id]` (`200`); (d) archive via `DELETE` & verify `404` or unauthorized cross-user `403`; (e) verify profile avatar volume/persistence across container restart (`lib/upload.js`).
3. **Expected Result:** Server-side SigV4 `PUT`/`HEAD`/`GET`/`DELETE` succeed cleanly against campus S3 provider; zero direct public object exposure; avatar persistence verified across pod/container restart.
4. **Evidence to Retain:** HTTP status transcripts + S3 bucket ACL/policy screenshot + container restart verification note.
5. **Failure Classification:** High Blocker (`G-08` / `RSK-02`).
6. **Responsible Role:** Unassigned — Infrastructure/Network Admin + Application Engineering.

### `IAT-05` — Antivirus Clean, Malware-Rejected, Timeout & Outage Tests (`G-09`)
1. **Preconditions:** Staging app configured with `NODE_ENV=production` and live `clamav_tcp` or `http_webhook`.
2. **Test Procedure:** (a) Upload valid PDF -> verify `201` + `scanStatus: 'clean'` + downloadable `200`; (b) upload standard EICAR test string wrapped/submitted to scanner -> verify `422` + zero object in active S3 `evidence/` prefix + `EVALUATION_EVIDENCE_QUARANTINED` in `/admin/audit-logs`; (c) simulate slow/unreachable AV scanner -> verify `503` fail-closed + zero active object written + `EVALUATION_EVIDENCE_SCAN_FAILED` audit entry.
3. **Expected Result:** Clean passes; EICAR rejected; scanner outage/timeout never allows `bypassed_dev` or unscanned downloads.
4. **Evidence to Retain:** Staging HTTP logs, S3 prefix listing confirmation, redacted audit log rows.
5. **Failure Classification:** High Blocker (`G-09`).
6. **Responsible Role:** Unassigned — Security Operations (SecOps) + Infrastructure Admin.

### `IAT-06` — Redis REST Connectivity & Multi-Instance Rate-Limit Persistence (`G-10`)
1. **Preconditions:** `REDIS_REST_URL`, `REDIS_REST_TOKEN`, and `REDIS_STRICT_MODE=true` set across >=2 staging app instances (or restarted container).
2. **Test Procedure:** (a) Verify `health?detail=full` shows `rateLimiter: 'redis_rest'`; (b) send `AUTH_LOGIN_MAX_ATTEMPTS + 1` failed login POSTs alternating across 2 app replicas for the same IP and for the same normalized email from different IPs -> verify `429` + `Retry-After`; (c) temporarily block Redis REST -> verify prod strict mode returns `429` (`redis_unavailable`), never silently failing open.
3. **Expected Result:** Shared counters persist across instances/restarts; strict fail-closed triggers when Redis is down.
4. **Evidence to Retain:** HTTP `429` responses + Redis `KEYS astu_rl:*` count proof + fail-closed outage log.
5. **Failure Classification:** High Blocker (`G-10`).
6. **Responsible Role:** Unassigned — Infrastructure/Network Admin + Security Operations.

### `IAT-07` — SMTP Connectivity & Controlled Test-Message Verification (`G-10`)
1. **Preconditions:** `ENABLE_EMAIL_DELIVERY=true`, `SMTP_*` variables configured in staging; SPF/DKIM/DMARC verified; test inbox controlled by ICT.
2. **Test Procedure:** Trigger `POST /api/auth/forgot-password` for a synthetic staging test user (never real staff inbox) and inspect received email + headers; also verify `POST` with non-existent email still returns identical opaque `200`. Also test wrong `SMTP_PASS` briefly to confirm error is logged safely without crashing/exposing password.
3. **Expected Result:** Valid reset link (`https://<domain>/auth/reset-password?token=...`) received with clean SPF/DKIM pass; anti-enumeration preserved; failed SMTP leaves workflow intact (`emailStatus: 'failed'`).
4. **Evidence to Retain:** Sanitized email headers (`SPF=pass`, `DKIM=pass`, `Message-ID`), redacted failure log.
5. **Failure Classification:** Medium/High Staging Blocker (`G-10`).
6. **Responsible Role:** Unassigned — Infrastructure/Network Admin.

### `IAT-08` — Reverse Proxy Forwarding-Header Spoofing Tests (`SEC-04E-02`)
1. **Preconditions:** Staging app running behind Nginx/LB with `TRUST_PROXY=true` and `TRUSTED_PROXY_COUNT=1` (matching proxy tier).
2. **Test Procedure:** From an external client IP, send failed `/api/auth/callback/credentials` requests supplying alternating spoofed `X-Forwarded-For: 1.1.1.1`, `2.2.2.2`, `3.3.3.3` headers exceeding `AUTH_LOGIN_MAX_ATTEMPTS`.
3. **Expected Result:** Proxy overwrites/appends real client IP cleanly and `extractTrustedClientIp()` buckets all attempts to the real client IP, returning HTTP `429` cleanly on attempt `N + 1` (spoofing left hops does NOT reset quota).
4. **Evidence to Retain:** Proxy config snippet + `429` test output across distinct spoof headers.
5. **Failure Classification:** High Security Blocker (`G-10` / `G-11`).
6. **Responsible Role:** Unassigned — Infrastructure/Network Admin + Security Operations.

### `IAT-09` — TLS, Certificate & Security Header Verification (`G-11`)
1. **Preconditions:** Public/staging HTTPS DNS active (`NEXTAUTH_URL=https://...`), `ENABLE_HSTS=true`.
2. **Test Procedure:** Run TLS handshake check (`TLSv1.2`/`TLSv1.3`), inspect certificate chain/expiry/SAN, and inspect HTTP response headers on `/auth/login` and `/api/auth/session` (HSTS, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `__Secure-next-auth.session-token` / `__Host-next-auth.csrf-token` `Secure; HttpOnly; SameSite=Lax`). Confirm HTTP `:80` redirects `301`/`308` to HTTPS `:443`.
3. **Expected Result:** Valid CA-trusted TLS cert, HTTP->HTTPS redirect, HSTS + CSP active, `__Secure-`/`__Host-` cookies enforced.
4. **Evidence to Retain:** `openssl s_client` / TLS scan summary + sanitized response header dump.
5. **Failure Classification:** Critical Production Blocker (`G-11`).
6. **Responsible Role:** Unassigned — Infrastructure/Network Admin + Security Operations.

### `IAT-10` — Health Endpoint Authorization & Diagnostic Tests (`SEC-04E-04`)
1. **Preconditions:** `HEALTH_CHECK_TOKEN` provisioned in staging; non-admin & admin test accounts exist.
2. **Test Procedure:** (a) Unauthenticated `GET /api/health` -> verify `200 { status: 'ok', timestamp }` with `database === undefined` and `infrastructure === undefined`; (b) `GET /api/health?probe=live` -> `200 { status: 'ok', timestamp }`; (c) unauthenticated `GET /api/health?detail=full` & invalid `x-health-token` -> `401`; (d) logged-in `employee` `?detail=full` -> `403`; (e) valid `x-health-token` OR `admin` `?detail=full` -> `200` returning full DB + adapter statuses without `MONGODB_URI`, passwords, or tokens.
3. **Expected Result:** Zero public disclosure; strict `401`/`403` enforcement; full diagnostic telemetry for authorized operators.
4. **Evidence to Retain:** Recorded HTTP status & redacted JSON payloads for (a)–(e).
5. **Failure Classification:** Medium Security Blocker (`G-11`).
6. **Responsible Role:** Unassigned — Security Operations (SecOps) + Infrastructure Admin.
