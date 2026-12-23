# ASTU-EPMS — Institutional Handoff Package (Campus ICT, DBA & Application Engineering)

**Document ID:** `ASTU-EPMS-WS04S-HANDOFF`  
**Date Prepared:** 2026-12-23  
**Handoff Status:** **`PREPARED — AWAITING OWNER AUTHORIZATION (`SBR-A1`, `SBR-A2`) & NAMED ASSIGNMENTS`**  
**Code Baseline:** `main` — Commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`) | Docs `HEAD` `31bda37`  
**Rule:** Zero personnel names, endpoints, credentials, or approval dates are assumed. Authoritative technical specifications in Workstream 02 and Workstream 03 are referenced rather than duplicated.

---

## 1. Campus ICT Provisioning Handoff (`Track B` — `SBR-B1` through `SBR-B9`)

- **Target Office:** ICT Infrastructure, Network/DevOps & SecOps (`SH-07`) | **Confirmed Individual:** `UNASSIGNED` | **Target Date:** `NOT AGREED`
- **Prerequisite Before Live Action:** Signed `SBR-A1` + `SBR-A2` Owner authorization ([workstream_04s_owner_authorization_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_authorization_package.md)).
- **Authoritative Workstream 03 Reference Set:**
  1. [ict_infrastructure_provisioning_specification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_infrastructure_provisioning_specification.md) — Exact service topology and protocol requirements.
  2. [production_environment_configuration_matrix.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_environment_configuration_matrix.md) — Complete `44`-variable configuration matrix (`process.env.*`).
  3. [production_network_and_security_requirements.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_network_and_security_requirements.md) — Ingress, TLS, headers, and isolation rules.
  4. [infrastructure_acceptance_test_procedures.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/infrastructure_acceptance_test_procedures.md) — Reproducible `IAT-01`–`IAT-10` verification procedures.
  5. [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md) — Operational step-by-step execution checklist.

### Actionable Staging Requirements & Acceptance Evidence (`SBR-B1`–`SBR-B9`)

| Blocker ID | Required Staging Service / Control | Mandatory Technical Constraint (Per Code Baseline `6696093`) | Required Acceptance Test & Closure Evidence |
|---|---|---|---|
| **`SBR-B1`** | Isolated Staging Runtime Host | Node.js `>=20` (`20`/`22` LTS), isolated from production host/VPC | Provisioned host/container ID + `node -v` output |
| **`SBR-B2`** | Reverse Proxy, TLS & Trusted Forwarding | TLS 1.2/1.3, HTTP->HTTPS redirect, `client_max_body_size 10m`, `proxy_read_timeout 60s`, proxy overwrites `X-Forwarded-For`/`X-Real-IP` matching `TRUST_PROXY=true` & `TRUSTED_PROXY_COUNT`, `ENABLE_HSTS=true` | Nginx/LB config snippet + `IAT-08` header-spoof test + `IAT-09` TLS/HSTS verification |
| **`SBR-B3`** | Staging Secrets Vault (`.env.staging`) | All `44` applicable staging keys populated via secure vault (zero secrets in Git, zero prod values reused, fresh `NEXTAUTH_SECRET` & `HEALTH_CHECK_TOKEN`) | Redacted key-presence audit (values masked) + clean startup check |
| **`SBR-B4`** | Private S3-Compatible Staging Bucket | Private ACL, TLS endpoint (no malformed `%` paths per `WS04-005`), scoped IAM keys (`Put`/`Get`/`Head`/`Delete` only) | Bucket ACL proof + `IAT-04` live staging upload/download/403-public-deny logs |
| **`SBR-B5`** | Persistent Profile-Image Storage (`RSK-02`/`WS04-003`) | Shared persistent POSIX mount at `public/uploads/profiles` across replicas (unless Owner authorizes `SBR-E1` S3 code PR) | `IAT-04` part (e) avatar persistence test across container restart & instances |
| **`SBR-B6`** | Staging Malware Scanner (`EVIDENCE_AV_MODE`) | ClamAV `tcp:3310` or authenticated HTTPS webhook inside VPC + automated signature updates (app fails closed `503` if absent) | `IAT-05` clean file `201`, EICAR rejection `422`, & down-scanner `503` fail-closed logs |
| **`SBR-B7`** | Upstash-Compatible Redis HTTP REST | TLS Redis HTTP REST `/pipeline` endpoint (`REDIS_REST_URL`, `REDIS_REST_TOKEN`, `REDIS_STRICT_MODE=true`; raw `:6379` TCP unsupported) | `IAT-06` multi-instance `429` throttle test + Redis-down fail-closed check |
| **`SBR-B8`** | Staging SMTP Relay & Test Inbox | Institutional/staging SMTP relay (`ENABLE_EMAIL_DELIVERY`, SPF/DKIM) restricted strictly to synthetic test inbox domains | `IAT-07` password-reset email delivery & sanitized header (`SPF/DKIM pass`) proof |
| **`SBR-B9`** | Monitoring, Health Auth & Ops Contacts | `HEALTH_CHECK_TOKEN` set; scrape `/api/health`, `?probe=live`, `?detail=full` (`x-health-token`); wire `5xx`/AV/429/SMTP alerts + named ops responders | `IAT-10` (`401`/`403`/`200` checks) + synthetic alert trigger + confirmed responder roster |

---

## 2. Database Administration (DBA) Handoff (`Track C` — `SBR-C1` through `SBR-C5`)

- **Target Office:** Database Administration / ICT (`SH-07`) | **Confirmed Individual:** `UNASSIGNED` | **Target Date:** `NOT AGREED`
- **Prerequisite Before Live Action:** Signed `SBR-A1` + `SBR-A2` Owner authorization for **staging** (`SBR-C1`–`SBR-C4`). **Production Atlas (`SBR-C5` / `DEC-02`) requires separate explicit production Owner authorization and MUST remain isolated.**
- **Authoritative Workstream 02 Reference Set:**
  1. [database_production_readiness_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_production_readiness_report.md) — Engine pool, IPv4, `autoIndex: false`, and transaction architecture.
  2. [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md) — Programmatic `14`-model, `69`-index inventory (`4` partial uniques + `PasswordResetToken` TTL).
  3. [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md) — Ordered `DBA-01`–`DBA-14` steps *(note `WS04-006`: `DBA-11` displays stale `62`; authoritative schema target is **`69`** per index inventory)*.
  4. [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md) & [database_operational_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_operational_recovery_runbook.md).

### Actionable Staging DBA Requirements & Separation Rules

| Blocker ID | Scope | Mandatory Procedure & Guardrails | Acceptance Evidence Required |
|---|---|---|---|
| **`SBR-C1`** | Staging DB Provisioning | Provision isolated staging MongoDB `7.0/8.0+` **Multi-Node Replica Set** (`readWrite` runtime app user + scoped `DBA` account; zero production Atlas data) | Cluster spec + `db.getUsers()` role proof (zero plaintext credentials) |
| **`SBR-C2`** | Staging Topology Check | Verify `hello` / `rs.status()` confirms active `PRIMARY` + voting members and IPv4 `:27017` reachability | Redacted `rs.status()` output + `/api/health?detail=full` `replicaSet: true` (`IAT-01`) |
| **`SBR-C3`** | Index Inspection & Additive Rollout | Because `autoIndex: false` in production/staging runtime: **first** capture actual `db.<coll>.getIndexes()`, compare against the **`69` schema-declared indexes** in `production_database_index_inventory.md`, verify duplicate-key safety (`DBA-10`), and deploy missing unique, partial-unique, and `PasswordResetToken.expiresAt` (`expireAfterSeconds: 0`) indexes **additively via `createIndex()`**. **NEVER run blind `syncIndexes()`.** | Pre/post `getIndexes()` diff + duplicate-free scan logs + `.explain('executionStats')` `IXSCAN` proof (`IAT-02`) |
| **`SBR-C4`** | Staging Backup & Restore Drill | Capture staging backup snapshot and restore cleanly into isolated verification target (`astu_epms_restore_test`) | Snapshot ID, elapsed restore time, 100% `countDocuments()` + index parity, synthetic login check (`IAT-03`) |
| **`SBR-C5`** *(Separate)* | Production Atlas `DEC-02` Gate | **STRICTLY SEPARATED FROM STAGING.** Requires separate Owner `DEC-02` authorization, `:27017` network allowlisting, `read`-only execution of `scripts/inspect-atlas-readonly.mjs`, and prod snapshot restore verification (`DBA-01`–`DBA-09`). | Separate Owner `DEC-02` approval + PII-redacted `inspect-atlas-readonly.mjs` output + restore proof |

---

## 3. Application Engineering Handoff (`Track E` — `SBR-E1` through `SBR-E5` / `WS04-003`–`WS04-007`)

- **Target Office:** Application Engineering (`SH-08`) | **Confirmed Individual:** `UNASSIGNED` | **Target Date:** `NOT AGREED`
- **Governing Rule:** Baseline commit `6696093` remains **frozen**. Do NOT modify application code unless the Project Owner explicitly authorizes a scoped maintenance change during `SBR-A1`/Track E triage.

| Blocker / Defect | Component & Gap | Required Disposition Options | Authorization Dependency | Verification & Acceptance Criteria |
|---|---|---|---|---|
| **`SBR-E1`** (`WS04-003`, High) | [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js) writes profile photos (`<=2MB`) to local `<cwd>/public/uploads/profiles` | **Option A (No Code Change):** Confirm ICT mounts shared persistent POSIX volume at `public/uploads/profiles` (`SBR-B5`).<br>**Option B (Scoped PR):** Migrate avatar storage to `S3ObjectStorageAdapter` behind private route. | Requires ICT `SBR-B5` choice; Option B requires explicit **Owner PR Authorization** (`SBR-A1`) | `IAT-04` part (e): uploaded avatar survives container restart and serves identically across horizontal instances. |
| **`SBR-E2`** (`WS04-004`, Medium) | `/api/auth/register` & `/api/auth/change-password` still call in-memory `checkRateLimit` rather than `checkDistributedRateLimit` | **Option A:** Formal Owner waiver for single/sticky staging triage.<br>**Option B (Scoped PR):** Switch both routes to `checkDistributedRateLimit` (`lib/rateLimit.js`) respecting `REDIS_STRICT_MODE`. | Requires **Owner triage decision** in `SBR-A1` decision form | Unit/integration test proving multi-instance Redis key enforcement + existing `97/97` `npm test` green. |
| **`SBR-E3`** (`WS04-005`, Low) | `validateAndParseS3Endpoint()` ([lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js)) calls `decodeURIComponent()` without catching invalid `%` sequences | **Option A:** Enforce valid `S3_ENDPOINT` syntax check in staging preflight (`IAT-04`).<br>**Option B (Scoped PR):** Add bounded `try/catch` throwing controlled config validation error. | Preflight-only needs no PR; Option B requires **Owner PR Authorization** | Negative unit test with malformed `%ZZ` path inside `tests/phase04e-infra-security.test.mjs`. |
| **`SBR-E4`** (`WS04-006`, Info) | [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md) `DBA-11` (`L39`) prints `62` instead of `69` declared schema indexes | Hand off DBA instructions referencing `69` authoritative indexes in `production_database_index_inventory.md`; apply optional doc correction if doc update authorized. | None (addressed via Track C handoff guidance) | Confirmed DBA parity check validates against `69` schema declarations. |
| **`SBR-E5`** (`WS04-007`, Info) | `next-auth@4.24.15` optional `nodemailer@^7.0.7` peer vs `10.6.7`, plus `1` pre-existing `react-hooks/exhaustive-deps` lint warning in [select.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/ui/select.jsx#L10) | Preserve documented Phase 04E caveats; do not perform unrequested dependency upgrades. Re-verify clean security audit during staging container build. | Staging build gate (`SBR-B1`) | Staging image build executes `npm audit --omit=dev` -> `0 vulnerabilities`, `npm run build` exits `0`, `npm run lint` shows zero errors. |
