# ASTU-EPMS — Campus ICT Provisioning Handoff & Responsibility Checklist

**Document ID:** `ASTU-EPMS-WS03-HANDOFF`  
**Version:** `v1.1`  
**Date:** 2026-12-30 *(Updated from `2026-12-19` baseline)*  
**Code Baseline:** Branch `main` — Remote-CI verified commit `e48f1fa201cfd2915d5e63dca735685d48ce3949` | Release Candidate: `9448e45470c0` (`astu-epms-v0.1.0-9448e45470c0.tar.gz`) | Remote CI Run: `52841704422` *(Historical Phase 04E baseline: `6696093`)*  
**Naming Rule Compliance:** Existing project governance documents define office/role IDs (`SH-01`–`SH-08`) only and record zero named individuals or co-founder personnel assignments. All operational ownership slots below therefore remain **explicitly unassigned** until named ASTU personnel are confirmed by Project Owner / ASTU Leadership.

---

## 1. Organizational Responsibility & Escalation Matrix (No Invented Contacts)

| Responsibility Category | Assigned Slot (Governance Ref) | Core Provisioning & Operational Duties | Escalation Target on Failure |
|---|---|---|---|
| **Application Engineering** | `Unassigned — Application Engineering Lead` (`SH-08`) | Supply verified release artifact (`astu-epms-v0.1.0-9448e45470c0.tar.gz`) & OCI image (`1001:1001`), maintain adapter contracts (`S3`, AV, Redis REST, SMTP, `autoIndex: false`), execute staging integration verification after `AUTH-04S`. | Project Owner (`SH-08`) |
| **Database Administration (DBA)** | `Unassigned — Database Administrator` (`SH-07`) | Provision isolated staging MongoDB `7.0/8.0+` Replica Set (`read` & `readWrite` accounts), run staging `ensure-staging-indexes.mjs --dry-run` -> `--apply` (`75/75` indexes, `autoIndex: false`), execute `IAT-03` restore drill; keep Production Atlas (`DEC-02`) untouched unless separately authorized. | Project Owner (`SH-08`) + ICT Director (`SH-07`) |
| **Infrastructure & Network Admin** | `Unassigned — Infrastructure & Network Lead` (`SH-07`) | Provision isolated staging host (`Node.js 22 LTS` / OCI `1001:1001`), private S3 bucket (`G-08` for `evidence/` & `profiles/`), Redis REST endpoint (`lua_eval` or Redis `>= 7.0` `multi_exec_v7`, `G-10`), institutional SMTP relay w/ SPF/DKIM (`G-10`), Nginx HTTPS/TLS + `X-Forwarded-For` overwrite (`G-11`), firewall rules (`27017`, `3310`, `443`). | ICT Directorate Leadership (`SH-07`) |
| **Security Operations (SecOps)** | `Unassigned — Information Security Officer` (`SH-07` / `SH-08`) | Provision ClamAV / HTTP AV scanner (`G-09`), enforce signature updates, generate & rotate `NEXTAUTH_SECRET`, `HEALTH_CHECK_TOKEN`, IAM keys, enforce `REDIS_STRICT_MODE=true`, sign off `IAT-05`–`IAT-10` results. | Project Owner (`SH-08`) |
| **ASTU HR Policy Authority** | `Unassigned — ASTU HR & Academic Policy Lead` (`SH-01`..`SH-06`) | Deliver signed `REQ-01`–`REQ-17` policies, `REQ-14` letterhead specimen, `REQ-16` retention window (incl. quarantine policy), `DEC-08` student evaluation ruling, and pilot cohort sign-off (`G-07`, `G-12`). | University Leadership (`SH-02`) |
| **Product / Owner Authorization** | `Unassigned — Project Owner` (`SH-08`) | Ratify `DEC-02` closure after DBA evidence, issue Staging Deployment Authorization, approve pilot scope (`G-13`), and grant Go-Live sign-off. | Institutional Leadership (`SH-02`) |

---

## 2. ICT Execution Handoff Checklist

Use exact verification tags (`SPECIFIED BUT NOT PROVISIONED`, `PROVISIONED BUT NOT VERIFIED`, `VERIFIED IN AUTHORIZED ENVIRONMENT`, `BLOCKED BY EXTERNAL AUTHORIZATION`).

### Step A — Database & Backup Readiness (`DEC-02` / `ACT-01` — Currently `BLOCKED`)
- [ ] Unblock outbound IPv4 TCP `:27017` from audit/app subnet to replica-set cluster hosts (`G-04`).
- [ ] Confirm MongoDB Atlas / cluster is active as a multi-node Replica Set (`atlas-117j5h-shard-0` or target cluster).
- [ ] Provision read-only DB account (`read` role) and run `ATLAS_INSPECT_CONFIRMED=true node --import ./tests/register-alias.mjs scripts/inspect-atlas-readonly.mjs` (`IAT-01`).
- [ ] Complete isolated snapshot restore test + collection/index parity check + login smoke check (`IAT-03` / `G-05`).
- [ ] Provision least-privilege runtime DB user (`readWrite`) and obtain DBA index rollout sign-off respecting `autoIndex: false` (`IAT-02` / `G-06`).

### Step B — Storage, AV, Redis & SMTP Provisioning (`ACT-02` / `INT-02` — Currently `NOT PROVISIONED`)
- [ ] Provision private S3-compatible bucket + scoped IAM user (`Put/Get/Head/Delete`) + TLS endpoint (`G-08`) supporting both `EVIDENCE_STORAGE_PROVIDER=object_storage` (`evidence/`) and `PROFILE_STORAGE_PROVIDER=object_storage` (`profiles/`; `local_private` is rejected by staging/production preflight, optional `MEDIA_POSIX_READ_FALLBACK=true`).
- [ ] Deploy ClamAV (`EVIDENCE_AV_MODE=clamav_tcp`, `tcp:3310`) or authenticated HTTPS AV webhook (`http_webhook`) + automated signature updates (`G-09`).
- [ ] Deploy TLS-protected Upstash-compatible Redis HTTP REST service + token (`REDIS_STRICT_MODE=true`, `REDIS_ATOMIC_MODE=lua_eval` or verified Redis `>= 7.0` `multi_exec_v7`; `/pipeline` rejected) (`G-10`).
- [ ] Provision institutional SMTP relay + SPF/DKIM/DMARC sender verification (`G-10`; test on synthetic inbox before enabling external dispatch `IAT-07`).

### Step C — Reverse Proxy, TLS, Secrets & Monitoring (`G-11` — Currently `NOT PROVISIONED`)
- [ ] Configure Nginx/LB TLS 1.2/1.3 termination, `client_max_body_size 10m`, `proxy_read_timeout 60s`, HTTP->HTTPS redirect.
- [ ] Configure proxy forwarding overwrite (`X-Forwarded-For`, `X-Real-IP`) aligned with `TRUST_PROXY=true` and `TRUSTED_PROXY_COUNT` (`IAT-08`).
- [ ] Inject secrets (`NEXTAUTH_SECRET >= 32 chars`, `HEALTH_CHECK_TOKEN >= 24 chars`, `STAGING_DEPLOYMENT_AUTHORIZED=true`, `STAGING_AUTHORIZATION_REF`, DB/S3/Redis/SMTP credentials per `.env.staging.example`) into staging vault; set `NEXTAUTH_URL=https://...` & `ENABLE_HSTS=true`.
- [ ] Wire `GET /api/health?probe=live` (liveness), `GET /api/health` (readiness), and `GET /api/health?detail=full` (`x-health-token` alerting) + backup/AV/5xx alerts (`IAT-10`).

### Step D — Staging Verification Before Pilot (`Track 4 & Track 5`)
- [ ] Obtain signed Owner staging authorization (`AUTH-04S` A–F), run `npm run preflight:staging -- --live-probes` (`exit 0`), and execute `IAT-01` through `IAT-10` cleanly against staging (`0` unresolved Critical/High defects).
- [ ] Verify release bundle & container integrity (`node scripts/verify-release-artifact.mjs -- --with-audit`, `npm audit --omit=dev` -> `0` vulnerabilities, Trivy Critical/High = `0`).
- [ ] Verify `WS04-003`–`005` runtime controls cleanly on staging (`MediaAsset` S3 `object_storage` lifecycle, distributed atomic Redis rate limits `lua_eval`/`multi_exec_v7`, valid `S3_ENDPOINT` HTTPS config).
