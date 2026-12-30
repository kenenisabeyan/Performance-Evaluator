# ASTU-EPMS — Staging Authorization & Infrastructure Request Package

**Document ID:** `ASTU-EPMS-WS07A-HANDOFF`  
**Current Engineering Baseline:** `main` (`e48f1fa201cfd2915d5e63dca735685d48ce3949` | Release Candidate `9448e45470c0` | Remote CI Run `52841704422` `success`)  
**Release Artifact:** `astu-epms-v0.1.0-9448e45470c0.tar.gz` (`147,554,425` bytes, SHA-256 `4bba3b7d198ac1193e46ef3e0855a8b993da8011aa4aca631aaac1e2a08bba74`) | CycloneDX SBOM `180` components (SHA-256 `b2720828f596cf2600c02bcf19f516d3d107e610b21a7907ecaaa4fa802eccdd`) | Local OCI Digest `sha256:c3b1286422f876a56796848e5c0537ee3a042909e301ce929302a1388c67d57a`  
**Submission Status:** **`READY FOR HUMAN SUBMISSION — NOT SUBMITTED / NOT RECEIVED / NOT APPROVED`**  
**Target Scope:** Isolated, synthetic-data ASTU staging environment only (`DEC-02` Production Atlas, production PII, production deployment, `G-13` pilot, and `DEC-08` student evaluations remain strictly excluded).

---

## A. Owner Decisions (`SH-08` — Complete & Sign Before Staging Starts)

### Decision A — Isolated Staging Deployment Authorization (`AUTH-04S-01` / `SBR-A1`)
Authorize deployment of the verified ASTU-EPMS application baseline (`main`) into a dedicated, isolated ASTU staging environment using **synthetic non-PII test data exclusively**.
- `[ ] APPROVE`  |  `[ ] APPROVE WITH CONDITIONS`  |  `[ ] REJECT`  |  `[ ] RETURN FOR AMENDMENT`
- **Conditions / Expiry Window:** `________________________________________________________________`

### Decision B — Approved Scope, Safety Boundaries & Emergency Halt Authority (`SBR-A1`)
Confirm mandatory staging safety exclusions and emergency rollback/halt authority:
- `[ ] CONFIRMED:` Synthetic data only (zero real ASTU employee PII or production records).
- `[ ] CONFIRMED:` Zero access to production MongoDB Atlas (`DEC-02`), zero production deployment, zero institutional pilot (`G-13`), student evaluation disabled (`DEC-08`).
- `[ ] CONFIRMED:` Emergency halt/revoke authority assigned to ICT Lead & Project Owner (stop runtime, revoke `.env.staging` secrets, preserve server/audit logs).
- **Authorization Expiry / Review Window & Directives:** `_________________________________________________`

### Decisions C–E — Engineering Remediation & Schema Baseline Ratification (`WS04-003`–`005`, `75` Indexes)
Confirm acceptance of the completed local & remote-CI verified engineering baseline for staging verification (matching Decisions C–E in [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md)):
- `[ ] APPROVE (Decision C)` `WS04-003` + `WS04T-008`: `MediaAsset` replica-set transactional profile lifecycle (`PROFILE_STORAGE_PROVIDER=object_storage` S3-compatible target + optional dual-read fallback).
- `[ ] APPROVE (Decision D)` `WS04-004`: Atomic Redis REST rate limiting (`lua_eval` or verified Redis `>=7` `multi_exec_v7`, `REDIS_STRICT_MODE=true`) across all auth endpoints (`/register`, `/change-password`, login, `/forgot-password`, `/reset-password`).
- `[ ] APPROVE (Decision E)` `WS04-005` + Additive Schema Rollout: Pre-URL raw-path hardened `validateAndParseS3Endpoint()` parser and additive-only staging schema index rollout (`75` declared indexes across `15` models via `scripts/ensure-staging-indexes.mjs`, never `syncIndexes()`).
- **Owner Notes:** `___________________________________________________________________________`

### Decision F — Responsible Institutional Assignments (`SBR-A2` — Confirm Section B Leads)
Confirm named, consenting individuals in Section B below before any staging provisioning or deployment begins:
- `[ ] APPROVE` Named Institutional Owner, ICT, DBA, SecOps, and Engineering Lead appointments in Section B.

**Owner Sign-Off (`DO NOT PRE-FILL`):**
- **Authorized Institutional Owner Name & Title:** `UNASSIGNED` (`______________________________`)
- **Signature / Institutional Ref (`STAGING_AUTHORIZATION_REF`):** `______________________________`  |  **Date:** `________________`

---

## B. Responsible Institutional Assignments (`UNASSIGNED` Until Confirmed)

| Role | Office | Confirmed Individual (Full Name & Title) | Accepted? | Target Date |
|---|---|---|---|---|
| **Authorized Institutional Owner** | `SH-08` | `UNASSIGNED` | `[ ] Yes / [ ] No` | `NOT AGREED` |
| **ICT Infrastructure Lead** | `SH-07` | `UNASSIGNED` | `[ ] Yes / [ ] No` | `NOT AGREED` |
| **DBA Lead** | `SH-07` | `UNASSIGNED` | `[ ] Yes / [ ] No` | `NOT AGREED` |
| **Security / SecOps Lead** | `SH-07 / SH-08` | `UNASSIGNED` | `[ ] Yes / [ ] No` | `NOT AGREED` |
| **Engineering Deployment Lead** | `SH-08` | `UNASSIGNED` | `[ ] Yes / [ ] No` | `NOT AGREED` |

---

## C. Staging Infrastructure Request & Acceptance Specifications

| Component (`ID`) | Required Configuration | Acceptance Test | Responsible Team | Required Evidence Before Acceptance |
|---|---|---|---|---|
| **1. Staging Host & HTTPS Reverse Proxy** (`SBR-B1`, `SBR-B2`) | Isolated Linux/OCI container host running Node.js `22` LTS or verified non-root OCI image `1001:1001` (`NODE_ENV=production`); Nginx/LB TLS 1.2+ proxy overwriting `X-Forwarded-For` (`TRUST_PROXY=true`, `TRUSTED_PROXY_COUNT=1`), `ENABLE_HSTS=true`, `client_max_body_size 10m`, `proxy_read_timeout 60s`. | TLS handshake & redirect check; `IAT-08` header-spoof test proves left-injected `X-Forwarded-For` cannot bypass rate limits. | ICT Infrastructure (`SH-07`) + SecOps | Sanitized Nginx/LB config snippet + HTTPS smoke & spoof-test log. |
| **2. Isolated MongoDB Replica Set & DBA Access** (`SBR-C1`–`C4`) | Dedicated non-production MongoDB `7.0/8.0+` multi-node replica set (`?replicaSet=...`), TLS enabled, least-privilege app role (`readWrite`) and DBA inspection/index role (`STAGING_MONGODB_URI`). Zero link to production Atlas. | `ensure-staging-indexes.mjs --dry-run` -> `--apply` reaches `75/75` parity (`autoIndex: false`); `IAT-02` confirms `hello.setName` & RS transaction commit/abort. | DBA Lead (`SH-07`) | Redacted `rs.status()`, `ensure-staging-indexes.mjs --apply` JSON (`parityVerified: true`), role check. |
| **3. Private S3-Compatible Storage** (`SBR-B4`, `SBR-B5`) | Private staging bucket (`private` ACL, public access blocked), HTTPS endpoint (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, scoped IAM `Put/Get/Head/Delete` keys), supporting `EVIDENCE_STORAGE_PROVIDER=object_storage`, `PROFILE_STORAGE_PROVIDER=object_storage` (`profiles/` and `evidence/` prefixes; optional `MEDIA_POSIX_READ_FALLBACK=true`). | `IAT-04`: `S3ObjectStorageAdapter` `PUT`/`HEAD`/`GET`/`DELETE`, profile upload + replace + delete lifecycle, direct unauthenticated URL returns `403`. | ICT Infrastructure (`SH-07`) + Engineering | Bucket ACL confirmation + `IAT-04` upload/retrieval/delete & restart-persistence log. |
| **4. Redis REST Service** (`SBR-B7`) | HTTPS Upstash-compatible Redis REST (`REDIS_REST_URL`, `REDIS_REST_TOKEN`, `REDIS_STRICT_MODE=true`), Lua `EVAL` (`lua_eval`) or Redis `>= 7.0` `/multi-exec` (`multi_exec_v7`), `maxmemory-policy volatile-lru`. | `staging-preflight.mjs --live-probes` passes Redis probe (`IAT-06`); concurrent burst yields exact `429`; outage/invalid token fails closed `429`. | ICT Infrastructure (`SH-07`) + SecOps | `probeRedisRateLimitCapability()` `{ ok: true }`, `volatile-lru` config proof, `429` burst/outage logs. |
| **5. Antivirus Scanning Service** (`SBR-B6`) | ClamAV daemon (`EVIDENCE_AV_MODE=clamav_tcp`, `CLAMAV_HOST`, `CLAMAV_PORT=3310`) or authenticated HTTPS AV webhook (`http_webhook`) with auto-updated signatures. Zero dev bypasses. | `IAT-05`: clean PDF returns `201` (`scanStatus: 'clean'`), EICAR test string returns `422` quarantined, stopped scanner fails closed `503`. | SecOps + ICT (`SH-07`) | Signature freshness output + clean/EICAR/`503` upload test log. |
| **6. SMTP Test Relay** (`SBR-B8`) | Staging SMTP relay (`ENABLE_EMAIL_DELIVERY=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) restricted to synthetic test addresses/mailtrap. | `IAT-07`: password-reset request delivers readable email with valid SPF/DKIM & HTML escaping to synthetic inbox. | ICT Infrastructure (`SH-07`) | Redacted delivery header/message log (token/reset link redacted). |
| **7. Secrets Management** (`SBR-B3`) | Encrypted vault / `.env.staging` outside Git (`NEXTAUTH_SECRET >= 32 chars`, `HEALTH_CHECK_TOKEN >= 24 chars`, `NEXTAUTH_URL=https://...`, DB/S3/Redis/AV/SMTP keys). | `node scripts/staging-preflight.mjs --target=staging --require-smtp` exits `0` (`ok: true`) with zero secrets printed. | SecOps (`SH-07`) + Engineering | Passing redacted `staging-preflight.mjs` JSON output & `git status --short` clean proof. |
| **8. Health Monitoring & Backup/Restore** (`SBR-B9`, `SBR-C4`) | Probe `GET /api/health?probe=live` (`200`), unauthenticated `/api/health?detail=full` (`401`), authenticated `x-health-token` `/api/health?detail=full` (`200` + alerting); automated MongoDB snapshot & restore process. | `IAT-10` alert/health verification + `IAT-03` backup snapshot & isolated restore parity (`75/75` indexes, document counts match). | ICT + DBA (`SH-07`) | `IAT-10` monitoring check log + `IAT-03` restore parity report. |

---

## D. Human Submission Control (`NOT SUBMITTED`)

1. Engineering/Project Coordinator confirms the official ASTU institutional delivery channel (`SH-08`) and transmits this package alongside [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md), [institutional_staging_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/institutional_staging_handoff_package.md), and [staging_deployment_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_deployment_runbook.md).
2. Submission must **not** be marked `Submitted`, `Approved`, or `Assigned` until physical delivery receipt, signed Decisions A–F, and confirmed lead names are returned.
3. Execution under Workstream 07 / staging deployment **must remain halted** until Section A signatures and Section B lead confirmations are verified.
