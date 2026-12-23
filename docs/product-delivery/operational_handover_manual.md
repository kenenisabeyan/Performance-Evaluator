# ASTU-EPMS — Operational Handover Manual & Separated Rollback Decision Tree

**Document ID:** `ASTU-EPMS-OPS-HANDOVER`  
**Status:** **`PRE-LAUNCH BASELINE — LIVE LAUNCH, INFRASTRUCTURE & NAMED OPS OWNERSHIP BLOCKED`**  
**Current App Code Baseline:** `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`) | Docs `HEAD`: `a23fad2`  
**Operational Ownership Rule:** All operational owner slots remain `UNASSIGNED` and live production URLs/RTOs remain `NOT AGREED` / `BLOCKED` until actual provisioning and Workstream 04S confirmation.

---

## 1. Architecture, Access Matrix & Environment Baseline

- **Production Architecture:** Next.js `16.5.3` App Router (`React 19.1`), MongoDB/Mongoose (`autoIndex: false`, `family: 4`, Replica Set mandatory for `withTransaction()`), NextAuth `4.24.15` Credentials/JWT (`tokenVersion` session invalidation, `bcrypt` cost 12), Tailwind CSS v4, PDFKit + bundled Noto Sans / Noto Sans Ethiopic TTF (`next.config.mjs` `outputFileTracingIncludes`), S3 SigV4 evidence adapter, ClamAV/webhook AV fail-closed, Redis REST `/pipeline` (upgradable to atomic `lua_eval`/`multi_exec_v7` under `WS04-004`), and SMTP mail (`ENABLE_EMAIL_DELIVERY`). Authoritative spec: [production_deployment_architecture.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_deployment_architecture.md) & [ict_infrastructure_provisioning_specification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_infrastructure_provisioning_specification.md).
- **Environment Variable Inventory (`44` Vars):** Complete authoritative reference maintained in [production_environment_configuration_matrix.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_environment_configuration_matrix.md). Live `.env` / `.env.local` in workspace contain only `MONGODB_URI`, `NEXTAUTH_SECRET`, and `NEXTAUTH_URL`.
- **Access & Permission Matrix:** Strictly 3 authentication roles (`admin`, `team-leader`, `employee`) defined in `models/User.js`, enforced via `requireAuth()` / `assertEvaluationScope()` ([lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js)), keeping delegated `Department.manager` / `Team.leader` / `supervisor` separate from auth roles (`DEC-01`).

---

## 2. Deployment, Monitoring, Security Patching & Database Recovery

- **Controlled Release Sequence (Requires Gates `G-01`–`G-13`):** (1) Freeze & hash candidate SHA; (2) Confirm staging `IAT-01`–`IAT-10` + full suite + E2E green; (3) Obtain written Owner production auth; (4) Verify `DEC-02` Atlas health, replica set, backup/restore parity, and additive `createIndex()` rollout (per [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md), **never `syncIndexes()`**); (5) Inject secrets into prod vault (never Git); (6) Build (`npm ci --ignore-scripts && npm audit --omit=dev && npm run build`) & start; (7) Smoke test health, auth (all 3 roles), employee orgs, evaluation lifecycle, PDF/CSV, evidence & alerts.
- **Database Backup & Recovery / Incident Runbooks:** Reuses the 10-scenario failure procedures and PII-redacted `IAT-03` restore checks in [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md) and [database_operational_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_operational_recovery_runbook.md).
- **Monitoring & Alerting (`app/api/health/route.js`):**
  - Liveness: `GET /api/health?probe=live` (`200`).
  - Readiness: `GET /api/health` (`200 ok` / `503 degraded` minimal payload).
  - Full Infra Diagnostics: `GET /api/health?detail=full` w/ `x-health-token: <HEALTH_CHECK_TOKEN>` (or `admin` session) reporting DB ping/replica-set state, `evidenceStorageProvider`, `objectStorageConfigured`, `avMode`, `emailDelivery`, `rateLimiter`, and `hstsEnabled`.
- **Security Patch Procedure:** Run `npm ci --ignore-scripts && npm audit --omit=dev` against `package-lock.json` on connected build runners (`WS04T-009`), patch advisories on an isolated branch, execute full `npm run lint`, `npm test`, `npm run build`, and Chromium E2E prior to re-release.

---

## 3. Separated Rollback Decision Tree *(Never Execute Destructive Rollbacks Automatically)*

1. **Incident Trigger (`5xx` spike, broken auth, failed S3/AV health, bad `MediaAsset` commit):** Immediately halt broken release pods and verify whether failure lies in **(A) App Logic**, **(B) Database Indexes/Records**, **(C) Object Storage**, or **(D) Redis Keys**.
2. **Track A — Application Rollback:** Revert container image tag cleanly to last verified compatible release. **Avatar Boundary Guard (`WS04-003`):** Once S3 writes (`v2-s3`) begin, roll back ONLY to `v1-compat` (which includes dual-read POSIX+S3) after setting `MEDIA_SWEEP_ENABLED=false`; **never** roll straight back to POSIX-only `v0` (`6696093`) without syncing `profiles/*` down from S3 to POSIX (`SBR-B5`) first!
3. **Track B — Database Recovery:** Never drop collections or run `syncIndexes()` during incident triage. Revert only specific failing newly added non-unique/partial indexes via targeted `dropIndex("<name>")` if index lock regression occurs; restore from Atlas snapshot to an isolated verification target first for data corruption.
4. **Track C — Object Storage Recovery:** Never purge `evidence/` or `profiles/` buckets on code rollback. Retain all existing blobs; rely on `MediaAsset` outbox (`MEDIA_SWEEP_ENABLED=false` during freeze) and run parity checks post-stabilization.
5. **Track D — Redis Recovery:** If rate-limit keys corrupt or hold `PTTL === -1`, revert limiter flag/deploy, then scan **strictly** `SCAN 0 MATCH "astu_rl:*"` removing only `PTTL === -1` keys (`never` execute `FLUSHDB` / `FLUSHALL`).

---

## 4. Operating Guides, Known Limitations, Release History & Ownership

- **User Onboarding & Admin Operations:** Admin creates staff via `/admin/dashboard/newusers` (`POST /api/new-user`, `EmploymentAssignment` initial tracking, `AuditLog` audit trail) or approves public `/auth/register` pending accounts via `/admin/employee_list` (`POST /api/admin/users/[id]/approve`). Team leaders access delegated team management (`/team-leader/**`) and evaluation reviews (`/evaluations/**`); admins manage departments, teams, evaluation templates, cycles, overrides, appeals, and PDF/CSV exports. All unconfirmed HR taxonomy/weights/bands/chains (`REQ-01`–`17`) remain safely unconfigured until signed ASTU policies load (`422` cycle launch guard active; `DEC-08` student eval locked disabled).
- **Technical Maintenance & Known Limitations (`6696093`):** Preserve `{ schemaVersion: 2 }` vs `{ $ne: 2 }` legacy evaluation isolation; `autoIndex: false` requires manual DBA index deployment; open pre-remediation caveats `WS04-003` (`WS04T-008`), `WS04-004`, `WS04-005`, `WS04-007` (`WS04T-009`), and `select.jsx:10:9` warning tracked in [product_delivery_tracker.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/product_delivery_tracker.md).
- **Release History:** Phase 01 (Auth/Security `CLOSED`) -> Phase 02 (Data Architecture `CLOSED`) -> Phase 03 (Employee/Org `CLOSED`) -> Phase 04A (`v2.0`) -> Phase 04B (`CLOSED`) -> Phase 04C (`CLOSED`) -> Phase 04D (`CLOSED`) -> Phase 04E (`6696093` `CLOSED`) -> Workstreams 01–04T.4 (Readiness/Governance Prep) -> Workstream 05 (`PRE-LAUNCH DRAFT`).
- **Named Operational Ownership (`Populate Only After Confirmation`):**
  - Project Owner (`SH-08`): `UNASSIGNED` | Service Continuity / On-Call Lead (`SH-07`): `UNASSIGNED` | Primary DBA (`SH-07`): `UNASSIGNED` | SecOps Responder (`SH-07`/`08`): `UNASSIGNED` | Application Maintenance Lead (`SH-08`): `UNASSIGNED` | Target Launch Date: `NOT AGREED`.
