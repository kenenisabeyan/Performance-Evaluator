# ASTU-EPMS Master Product Delivery & Governance Tracker

**Last Updated:** 2026-12-19  
**Baseline Governance:** Master Blueprint `v1.1` | Phases 01–04D Closed | **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (`6696093`)  

---

## 1. Phase & Milestone Status Ledger (`Part 7`)

| Workstream / Task | Status | Owner | Dependencies | Evidence | Blocker | Next Action |
|---|---|---|---|---|---|---|
| **Phase 01 — Security & Auth Stabilization** | `APPROVED — CLOSED` | Engineering / Owner | None | `security-auth.test.mjs` (`15/15`), JWT `tokenVersion`, bcrypt cost 12 | None | Preserve baseline |
| **Phase 02 — Enterprise Data Architecture** | `APPROVED — CLOSED` | Engineering / Owner | Phase 01 | `phase02-data-architecture.test.mjs` (`18/18`), `AuditLog` immutability hooks | None | Preserve baseline |
| **Phase 03 — Employee & Org Management** | `APPROVED — CLOSED` | Engineering / Owner | Phase 02 | `phase03-employee-org.test.mjs` (`22/22`), `phase03_final_verification_report.md` | Ephemeral local profile photo dir in prod (`RSK-02`) | Mount persistent storage / S3 before multi-node prod |
| **Phase 04A — Architecture & Corrections (`v2.0`)** | `CONDITIONALLY APPROVED` | Architect / Owner | Phases 01–03 | [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/), `DEC-01`..`DEC-09` | `DEC-02` Atlas inspection | Resolve `DEC-02` & `REQ-01`–`REQ-17` |
| **Phase 04B — Core Evaluation Engine & Security** | `APPROVED — CLOSED` | Engineering / Owner | Phase 04A | `phase04b` test suites, `scoringEngine.js`, `autoIndex: false` | `DEC-02` legacy v1 isolation active | Preserve `{ $ne: 2 }` isolation |
| **Phase 04C — Evaluation UI & Workspaces** | `APPROVED — CLOSED` | Engineering / Owner | Phase 04B | `75/75` build outputs, `14/14` Chrome E2E | None | Preserve baseline |
| **Phase 04D — Core Evaluation Execution** | **`APPROVED — PHASE 04D CLOSED`** | Engineering / Owner | Phase 04C | [phase04d_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04d_final_readiness_report.md), Gate 3 review docs, `--replSet rs0` ACID tx test | Standalone MongoDB non-ACID compensation nuances documented | Keep replica-set mandatory in prod |
| **Phase 04E — PDFKit, CSV, Analytics & Infra Security** | **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** | Engineering / Owner | Phase 04D, `ACT-03` | Commit `6696093`, Independent Verdict `A`, [phase04e_independent_final_acceptance_review.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04e_independent_final_acceptance_review.md), `97/97` `npm test`, `86/86` `npm run build`, `0` prod `npm audit`, `10/10` Chrome E2E | Technical caveats preserved; external `DEC-02`/`REQ-01`–`17`/ICT infra remain blocked | Transition to Production-Readiness Tracks 1–6 below |

---

## 2. External Infrastructure, Policy & Launch Tasks (`Part 3`–`Part 7`)

| Task ID | Domain | Status | Owner | Dependencies | Evidence | Blocker | Next Action |
|---|---|---|---|---|---|---|---|
| **`REQ-01`–`REQ-17`** (`ACT-04`) | ASTU HR Policies & Taxonomy | `PENDING ASTU CONFIRMATION` | ASTU HR, Senate, QA, Legal | Stakeholder workshop | [hr_policy_cover_letter_and_submission_pack.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md) | Official university sign-off required (`G-07`, `G-12`) | Submit HR package & populate `HR-DEC-01`..`17` |
| **`DEC-02` / `REQ-18`** (`ACT-01`) | MongoDB Atlas Inspection & Restore Drill | **`BLOCKED`** | ASTU ICT / DBA + Owner | Outbound TCP `:27017`, `read` role, backup target | [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md), [inspect-atlas-readonly.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/scripts/inspect-atlas-readonly.mjs) | `ETIMEDOUT` on `:27017` across all 3 shards (`159.41.64.231`, `159.41.79.117`, `159.41.79.85`) | Allowlist audit IP / confirm cluster active, run restore test (`G-04`..`G-06`) |
| **`ACT-02` Storage** | Private S3-Compatible Evidence Bucket | `CODE READY / UNPROVISIONED` | ASTU ICT Infrastructure | S3/MinIO server, private IAM keys | [s3ObjectStorage.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js) | No live S3 endpoint/credentials | Provision bucket & verify `G-08` |
| **`ACT-02` Malware AV** | ClamAV / Webhook Antivirus | `CODE READY / PROD FAILS CLOSED` | ASTU ICT Security | ClamAV TCP `3310` or HTTP scanner | [evidenceStorage.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js), [privacy.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js) | No live AV daemon | Deploy ClamAV / webhook scanner (`G-09`) |
| **`SEC-10` / `INT-02`** | Redis Rate Limiter & SMTP Mail | `CODE READY / UNPROVISIONED` | ASTU ICT Infrastructure | Redis REST + SMTP creds | [rateLimit.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js), [emailAdapter.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/emailAdapter.js) | Redis & SMTP not provisioned (`ENABLE_EMAIL_DELIVERY=false`) | Provision Redis + SMTP (`G-10`) |
| **`G-03` Patching** | Production Dependency CVEs (`13` -> `0`) | **`VERIFIED PASSED IN CODE (`0` advisories)`** | Engineering / Owner | `npm audit --omit=dev` (`0` vulnerabilities at `6696093`), [phase04e_dependency_remediation_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04e_dependency_remediation_report.md) | `next-auth` optional `nodemailer` peer mismatch & dev-only `tar` caveat preserved | Re-verify `npm audit --omit=dev` cleanly during staging build |
| **`G-11` Edge TLS** | HTTPS Reverse Proxy, TLS, HSTS & Monitoring | `CONFIG READY / UNPROVISIONED` | ASTU ICT DevOps | TLS cert, DNS (`epms.astu.edu.et`), `ENABLE_HSTS=true`, `HEALTH_CHECK_TOKEN`, `TRUST_PROXY=true` | [next.config.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs), [health/route.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/health/route.js), [rateLimit.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js) | ICT deployment responsibility pending | Configure Nginx/TLS + `TRUST_PROXY` + `/api/health?detail=full` (`G-11`) |
| **`DEC-08`** | Student Course Evaluation Module | `LOCKED DISABLED` | Academic VP / Registrar / QA | Official Senate & Registrar integration (`INT-06`) | `EvaluationTemplate` / `Cycle` `422` guard | Policy & SIS feed unauthorized | Keep disabled until authorized |
| **`G-13` Pilot/Launch** | Institutional Pilot & Production Go-Live | `ON HOLD` | Owner + ASTU Leadership | Gates `G-01`–`G-12` | [astu_pilot_and_acceptance_gates.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/astu_pilot_and_acceptance_gates.md) | Upstream DB, policy, & infra gates | Execute Readiness Tracks 1–6 prior to pilot authorization |

---

## 3. Next Authorized Stage: Production-Readiness & Institutional Validation Workstreams

| Track | Scope | Current Gate Status | Blocking Dependencies |
|---|---|---|---|
| **1. ASTU HR Policy & Stakeholder Confirmation** | Official staff taxonomy, weights, scales/bands, `minGroupSizeForStats`, approval chains, appeal rules (`REQ-01`–`REQ-17`), letterhead (`REQ-14`), student eval (`DEC-08`) | **PENDING ASTU CONFIRMATION** | Formal HR/Academic/Legal stakeholder consultation & signed `HR-DEC-*` |
| **2. Database & Backup Readiness** | Atlas `:27017` reachability & read-only inspection (`DEC-02`/`ACT-01`), replica-set verification, explicit out-of-band index procedure, isolated backup restoration drill | **BLOCKED** | Atlas network allowlist / DBA credentials + verified restore evidence |
| **3. Campus ICT Infrastructure Provisioning** | Private S3 bucket, persistent profile-image storage, AV scanner service, Redis REST, SMTP relay, trusted reverse proxy/HTTPS/TLS, `HEALTH_CHECK_TOKEN` | **NOT PROVISIONED** | ASTU ICT provisioning & secret injection |
| **4. Authorized Staging Deployment & Integration Verification** | Isolated staging deploy of commit `6696093` verified against ICT S3 compatibility, ClamAV/webhook, Redis, SMTP, proxy `TRUST_PROXY`, and replica set | **`C — BLOCKED — INFRASTRUCTURE OR AUTHORIZATION NOT READY`** ([workstream_04_final_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04_final_report.md)) -> **Execution Plan Ready:** [workstream_04r_staging_blocker_resolution_plan.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04r_staging_blocker_resolution_plan.md) (`A — EXECUTION COORDINATION READY`) | `SBR-A1`..`SBR-C4` (`Tracks A–C`) + Track E dispositions (`SBR-E1`..`E5`) |
| **5. Security & Operational Readiness** | Verify `TRUST_PROXY` forwarding headers, `REDIS_STRICT_MODE=true`, S3 path validation edge behavior, `?detail=full` monitoring, `npm audit --omit=dev` build check, runbooks | **NOT STARTED** | Track 4 |
| **6. Controlled Institutional Pilot Authorization** | Formal written Owner & ASTU HR sign-off specifying authorized pilot unit(s) cleanly | **ON HOLD / NOT AUTHORIZED** | Tracks 1–5 verified complete |
