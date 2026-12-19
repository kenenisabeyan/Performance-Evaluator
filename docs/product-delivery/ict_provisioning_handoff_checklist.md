# ASTU-EPMS — Campus ICT Provisioning Handoff & Responsibility Checklist

**Document ID:** `ASTU-EPMS-WS03-HANDOFF`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Code Baseline:** Branch `main` — commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Naming Rule Compliance:** Existing project governance documents define office/role IDs (`SH-01`–`SH-08`) only and record zero named individuals or co-founder personnel assignments. All operational ownership slots below therefore remain **explicitly unassigned** until named ASTU personnel are confirmed by Project Owner / ASTU Leadership.

---

## 1. Organizational Responsibility & Escalation Matrix (No Invented Contacts)

| Responsibility Category | Assigned Slot (Governance Ref) | Core Provisioning & Operational Duties | Escalation Target on Failure |
|---|---|---|---|
| **Application Engineering** | `Unassigned — Application Engineering Lead` (`SH-08`) | Supply clean release artifact (`6696093`), maintain adapter contracts (`S3`, AV, Redis REST, SMTP, `autoIndex: false`), execute staging integration verification & avatar S3 cutover if shared POSIX volume unavailable. | Project Owner (`SH-08`) |
| **Database Administration (DBA)** | `Unassigned — Database Administrator` (`SH-07`) | Unblock TCP `:27017`, create least-privilege audit (`read`) & runtime (`readWrite`) MongoDB users, run `inspect-atlas-readonly.mjs`, execute backup restoration drill (`IAT-03`), verify replica set, run explicit out-of-band index rollout (`G-06`). | Project Owner (`SH-08`) + ICT Director (`SH-07`) |
| **Infrastructure & Network Admin** | `Unassigned — Infrastructure & Network Lead` (`SH-07`) | Provision private S3 bucket (`G-08`), persistent profile storage mount (`public/uploads/profiles`), Redis REST endpoint (`G-10`), institutional SMTP relay w/ SPF/DKIM (`G-10`), Nginx HTTPS/TLS + `X-Forwarded-For` overwrite (`G-11`), firewall rules (`27017`, `3310`, `443`). | ICT Directorate Leadership (`SH-07`) |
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
- [ ] Provision private S3-compatible bucket + scoped IAM user (`Put/Get/Head/Delete`) + TLS endpoint (`G-08`).
- [ ] Decide and implement profile-image persistence strategy (`RSK-02`: persistent shared mount at `public/uploads/profiles` or authorized S3 avatar adapter update).
- [ ] Deploy ClamAV (`tcp:3310`) or authenticated HTTPS AV webhook + automated signature updates (`G-09`).
- [ ] Deploy TLS-protected Upstash-compatible Redis HTTP REST service + token (`REDIS_STRICT_MODE=true`) (`G-10`).
- [ ] Provision institutional SMTP relay + SPF/DKIM/DMARC sender verification (`G-10`; keep `ENABLE_EMAIL_DELIVERY=false` until staging `IAT-07` passes).

### Step C — Reverse Proxy, TLS, Secrets & Monitoring (`G-11` — Currently `NOT PROVISIONED`)
- [ ] Configure Nginx/LB TLS 1.2/1.3 termination, `client_max_body_size 10m`, `proxy_read_timeout 60s`, HTTP->HTTPS redirect.
- [ ] Configure proxy forwarding overwrite (`X-Forwarded-For`, `X-Real-IP`) aligned with `TRUST_PROXY=true` and `TRUSTED_PROXY_COUNT` (`IAT-08`).
- [ ] Inject secrets (`NEXTAUTH_SECRET`, `HEALTH_CHECK_TOKEN`, DB/S3/Redis/SMTP credentials) into staging vault; set `NEXTAUTH_URL=https://...` & `ENABLE_HSTS=true`.
- [ ] Wire `GET /api/health?probe=live` (liveness), `GET /api/health` (readiness), and `GET /api/health?detail=full` (`x-health-token` alerting) + backup/AV/5xx alerts (`IAT-10`).

### Step D — Staging Verification Before Pilot (`Track 4 & Track 5`)
- [ ] Obtain Owner staging authorization and execute `IAT-01` through `IAT-10` cleanly against staging (`0` unresolved Critical/High defects).
- [ ] Re-run `npm audit --omit=dev` against deployment build container (`found 0 vulnerabilities` verified).
- [ ] Verify all preserved Phase 04E technical caveats are safely mitigated in deployment config (trusted proxy headers, valid S3 URL without malformed `%`, verified S3 provider `PUT`/`GET` compatibility).
