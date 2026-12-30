# ASTU-EPMS — Consolidated Institutional Staging Handoff & Readiness Gate

**Document ID:** `ASTU-EPMS-WS07B-STAGING-HANDOFF`  
**Date Prepared:** 2026-12-30  
**Verified Release Candidate Baseline:** `main` HEAD `e48f1fa201cfd2915d5e63dca735685d48ce3949` | Package `9448e45470c0` | Remote CI Run `52841704422` (`success`)  
**Acceptance Status:** **`NOT DEPLOYED / NOT ACCEPTED BY ASTU — STAGING AUTHORIZATION & INFRASTRUCTURE HALTED`**  
**Governance Rule:** Zero personnel names, institutional signatures, approval dates, ASTU HR policies, database authorizations, or infrastructure endpoints are invented or assumed. Every missing external decision remains explicitly assigned by institutional office slot (`UNASSIGNED` until written confirmation exists).

---

## 1. Verified Engineering, Release Artifact & Remote CI Evidence

All locally executable software engineering, security, dependency, packaging, and connected GitHub Actions CI checks pass cleanly; ASTU has **not** yet deployed or accepted the system:

| Engineering / CI Control | Directly Verified Evidence | External Scope Remaining |
|---|---|---|
| **Application Roles & Architecture** | Strictly `3` login roles preserved (`admin`, `team-leader`, `employee`); `DEC-01`–`DEC-09` enforced (`DEC-08` student eval locked, `DEC-07` performance bands unconfigured by default, `DEC-09` appeal gating preserved). | Requires ASTU HR confirmation (`REQ-01`–`REQ-17`) before live university rollout. |
| **Remote Release CI (`52841704422`)** | GitHub Actions run `52841704422` (`ASTU-EPMS Release CI & OCI Scan`, `#21` at `e48f1fa`) **passed both jobs**: `Application Verification & Audit Gate` (`163576737109`, `success`) & `Immutable Bundle, SBOM & Hardened OCI Build/Scan` (`163577377268`, `success`), uploading `astu-epms-release-metadata-e48f1fa201cfd2915d5e63dca735685d48ce3949` (ID `18279020742`, SHA-256 `sha256:b904ab3565c2d9256aa5bf42e7fc61aed9fa09f5d5bc947cb202d352a07bc9f2`). | Remote artifact ZIP requires authenticated GitHub session to unpack locally; remote CI pass does not grant staging/prod authorization. |
| **Static, Dependencies & CI Suites** | At `e48f1fa`: `npm run lint` (`0` errors), `npm run verify:templates` (`staging` `52` keys / `production` `57` keys), `npm run verify:release` (`15` models / `75` indexes, `0` tracked secrets), `npm audit --omit=dev` & `npm audit` (`0` prod & `0` dev vulnerabilities after `9448e45` removing unused `multer` + `84d6aa5` lockfile cleanup), and `39/39` targeted CI security/packaging/preflight/reliability tests pass. | Must execute live `IAT-01`–`IAT-10` on provisioned staging endpoints once authorized. |
| **Historical QA, Accessibility & Rollback Baseline** | Verified at `713f85c` prior to `9448e45` (`multer` removal) & `e48f1fa` (CI YAML/test update): `npm test` (`26/26` suites, `183/183` tests), `npm run build` (`86/86` routes), `npm run verify:accessibility` (`20/20` routes across desktop/tablet/mobile on Chromium, `0` WCAG violations), and `A -> B -> A` (`0.1.0 -> 0.1.1 -> 0.1.0`) runtime rollback (`databaseMutatedOnRollback: false`). Remote CI build step re-verified secret-free Next.js build at `e48f1fa`. | Manual NVDA/VoiceOver assistive-tech UAT, cross-browser checks, and live staging E2E remain external. |
| **Immutable Bundle, SBOM & Local OCI/Trivy (`9448e45`)** | `astu-epms-v0.1.0-9448e45470c0.tar.gz` (`147,554,425` bytes, SHA-256 `4bba3b7d198ac1193e46ef3e0855a8b993da8011aa4aca631aaac1e2a08bba74`, `20,188` files, `0` findings); CycloneDX `1.5` SBOM (`180` components / `25` direct deps, SHA-256 `b2720828f596cf2600c02bcf19f516d3d107e610b21a7907ecaaa4fa802eccdd`); `verify-release-artifact.mjs` `ok: true`; local OCI image digest `sha256:c3b1286422f876a56796848e5c0537ee3a042909e301ce929302a1388c67d57a` (`1001:1001`, Trivy `0` Critical, `0` High, `0` Medium, `0` Low, `0` Secrets). | Release artifact deployment & live runtime checks remain blocked pending staging authorization and ICT/DBA infrastructure. |
| **Schema & Additive Index Tooling** | `15` Mongoose models / `75` declared indexes verified via `npm run verify:release`; `autoIndex: false` enforced in staging/production (`scripts/ensure-staging-indexes.mjs`, never `syncIndexes()`). | DBA must inspect live staging RS indexes and run additive `--apply` build on authorized staging RS. |

---

## 2. Staging Readiness Gate Verification (`TASK 5` — Mandatory HALT Enforced)

Direct inspection of local `.env*` files (`.env`, `.env.local`, `.env.staging.example`, `.env.production.example`), [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md), and `npm run preflight:staging` (`exit 1`, `13` errors) confirms all `11` mandatory staging deployment prerequisites are **ABSENT / NOT PROVISIONED**. Deployment **MUST REMAIN HALTED**:

| Prerequisite | Verified Local State | Blocking Code / Evidence | Who Must Provide Closure |
|---|---|---|---|
| **1. Written Staging Authorization** (`AUTH-04S` A, B, F) | `NOT PROVIDED` | `ENV_STAGING_AUTHORIZATION_REQUIRED`; [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) blank | Project Owner (`SH-08`) — written signature + `STAGING_AUTHORIZATION_REF` |
| **2. Named Institutional Leads** (`SBR-A2`) | `UNASSIGNED` | ICT, DBA, SecOps, Eng, and Owner slots all `UNASSIGNED` | Project Owner (`SH-08`) + ICT Directorate (`SH-07`) |
| **3. Isolated Staging Host** (`SBR-B1`) | `NOT PROVISIONED` | Zero staging host/VPC provisioned (`ENV_NODE_ENV_NOT_PRODUCTION`) | Campus ICT Infrastructure (`SH-07` — Lead `UNASSIGNED`) |
| **4. HTTPS Reverse Proxy & Forwarding** (`SBR-B2`) | `NOT PROVISIONED` | `ENV_INSECURE_NEXTAUTH_URL`, `ENV_INSECURE_PROXY_CONFIG` | Campus ICT Infrastructure + SecOps (`SH-07` — Lead `UNASSIGNED`) |
| **5. Isolated MongoDB Replica Set** (`SBR-C1`–`C3`) | `NOT PROVISIONED` | `.env` holds Atlas URI only (`ENV_STAGING_ATLAS_PROHIBITED`); `STAGING_MONGODB_URI` absent | DBA Lead (`SH-07` — `UNASSIGNED`) |
| **6. Verified Backup & Restore Process** (`SBR-C4`) | `NOT EXECUTED` | Zero `IAT-03` snapshot/restore drill executed on live staging RS | DBA Lead (`SH-07` — `UNASSIGNED`) |
| **7. Private Object Storage (`S3`)** (`SBR-B4`, `B5`) | `NOT PROVISIONED` | `ENV_EVIDENCE_STORAGE_NOT_OBJECT`, `ENV_PROFILE_STORAGE_NOT_PERSISTENT`, `ENV_S3_INCOMPLETE` | Campus ICT Infrastructure (`SH-07` — Lead `UNASSIGNED`) |
| **8. Malware Scanner (`ClamAV`/Webhook)** (`SBR-B6`) | `NOT PROVISIONED` | `ENV_AV_MODE_INVALID` (`unconfigured_dev_stub` blocked) | SecOps + Campus ICT (`SH-07` — Lead `UNASSIGNED`) |
| **9. Redis HTTP REST Service** (`SBR-B7`) | `NOT PROVISIONED` | `ENV_REDIS_UNCONFIGURED`, `ENV_REDIS_STRICT_MODE_REQUIRED` | Campus ICT + SecOps (`SH-07` — Lead `UNASSIGNED`) |
| **10. Staging SMTP Test Relay** (`SBR-B8`) | `NOT PROVISIONED` | `ENV_SMTP_DISABLED` | Campus ICT Infrastructure (`SH-07` — Lead `UNASSIGNED`) |
| **11. Staging Secrets & Env File** (`.env.staging`) | `ABSENT` | Only `.env`, `.env.local`, `.env.staging.example`, `.env.production.example` exist | SecOps (`SH-07`/`SH-08`) + Deployment Lead (`UNASSIGNED`) |

---

## 3. Exact Accountability Map for Missing Decisions & Directives

No individuals are appointed here; only governance offices (`SH-01`–`SH-08` per [hr_stakeholder_identification_and_responsibility_matrix.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_stakeholder_identification_and_responsibility_matrix.md) and [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md)) are identified:

1. **Project Owner (`SH-08` — `UNASSIGNED`):**
   - Sign **`AUTH-04S` Decision A & Decision B** authorizing synthetic-only isolated staging deployment, mandatory Atlas/production exclusions, expiry window, and emergency halt/rollback authority.
   - Ratify **Decisions C, D, and E** accepting the completed local implementations for `WS04-003` (`MediaAsset` RS+S3 lifecycle), `WS04-004` (distributed Redis REST rate limiting), and `WS04-005` (`validateAndParseS3Endpoint()` hardening), plus the `15`-model / `75`-index additive rollout (`WS04-006`).
   - Confirm **Decision F** by supplying named, consenting individuals for Project Owner (`SH-08`), ICT Lead (`SH-07`), DBA Lead (`SH-07`), SecOps Lead (`SH-07`/`SH-08`), and Application Engineering Lead (`SH-08`).
   - Issue **separate written Production Authorization (`Phase G`)** and **separate `DEC-02` Atlas Read-Only Inspection Authorization (`SBR-C5`)** later—strictly decoupled from staging approval.
2. **Campus ICT Infrastructure & SecOps (`SH-07` — `UNASSIGNED`):**
   - Provision isolated staging host, TLS 1.2/1.3 reverse proxy overwriting `X-Forwarded-For` (`TRUST_PROXY=true`, `ENABLE_HSTS=true`), private S3 bucket (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, scoped IAM), ClamAV `tcp:3310` or HTTPS AV webhook, Upstash-compatible Redis REST (`volatile-lru`, Lua `EVAL` or Redis `>=7` `/multi-exec`), restricted staging SMTP relay, `.env.staging` secrets vault (`NEXTAUTH_SECRET >= 32`, `HEALTH_CHECK_TOKEN >= 24`), and execute `IAT-04`–`IAT-10`.
3. **Database Administration (`SH-07` — `UNASSIGNED`):**
   - Provision isolated staging MongoDB `7.0/8.0+` Replica Set (`STAGING_MONGODB_URI`), verify `PRIMARY` + `readWrite` runtime user (`IAT-01`/`02`), inspect existing indexes (`ensure-staging-indexes.mjs --dry-run`), deploy additive `75` indexes (`--apply`, never `syncIndexes()`), and execute `IAT-03` backup & isolated restore parity drill.
   - Keep production MongoDB Atlas completely untouched unless separate Owner `DEC-02` authorization is granted (`DBA-01`–`09` read-only inspection & PITR drill).
4. **ASTU Institutional HR, Academic, QA & Legal Authorities (`SH-01`–`SH-06` — `UNASSIGNED`, Non-Blocking for Synthetic Staging, Mandatory Before Live Pilot/Production):**
   - **ASTU HR Directorate (`SH-01`) + Academic/Admin Unit Reps (`SH-03`/`SH-04`):** Confirm `REQ-01` (staff taxonomy), `REQ-02` (calendar/cycle cadence), `REQ-03` (component weightings = `100%`), `REQ-05` (criteria & custom KPIs), `REQ-10` (evidence MIME/size rules), `REQ-12` (transfers/leaves/separations), `REQ-13` (probation/contract staff), `REQ-14` (official bilingual letterhead specimen), `REQ-15` (notifications/reminders).
   - **University Leadership / Senate (`SH-02`) + QA / Registrar (`SH-05`):** Ratify cross-campus weighting & `REQ-04` scoring/grading bands (`DEC-07`), `REQ-06` / `DEC-08` student evaluation policy lock (stays disabled unless formally authorized), `REQ-07` multi-step approval hierarchy within 3 login roles (`DEC-01`), `REQ-08` peer `minPeersForAggregate` threshold, and `REQ-17` statistical anonymity rules.
   - **Legal / Ethics / Records (`SH-06`):** Confirm `REQ-09` disclosure/confidentiality timing (`DEC-03`), `REQ-11` formal appeal window/adjudicators (`DEC-09`), and `REQ-16` retention & disposal schedule.

---

## 4. Mandatory Pre-Staging Closure Criteria & Reference Package

Staging execution **cannot start** until all four institutional tracks return physical closure evidence:

1. **Signed Owner Authorization (`SH-08`):** Completed & signed [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) and [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md) covering Decisions **A–F**, non-empty named leads, and a valid `STAGING_AUTHORIZATION_REF` (`>= 6` non-placeholder characters).
2. **ICT & SecOps Provisioning Evidence (`SH-07`):** Completed [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md), secret-free `npm run preflight:staging -- --live-probes` exit `0`, and `IAT-04`–`IAT-10` logs.
3. **DBA Provisioning & Restore Evidence (`SH-07`):** Completed staging phases of [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md) and [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md) showing `STAGING_MONGODB_URI` (`?replicaSet=...`, non-Atlas), `ensure-staging-indexes.mjs --apply` (`75/75`), and `IAT-03` restore parity.
4. **HR Policy Consultation Initiated (`SH-01`–`SH-06`):** Transmission of [hr_policy_requirements_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md) (`REQ-01`–`REQ-17`); signed HR responses are non-blocking for **synthetic-only** staging but mandatory before Phase `E`/`I` live pilot or production.

### Submission Package Index

- [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md) — Formal Staging Request, Decisions A–F summary, & Technical Acceptance Matrix
- [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) — Detailed Project Owner Decisions A–F Sign-Off Sheet
- [staging_deployment_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_deployment_runbook.md) — `16`-gate staging runbook & `15`-step production launch sequence
- [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md), [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md), & [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md) — DBA, restore & `75`-index procedures
- [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md) & [infrastructure_acceptance_test_procedures.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/infrastructure_acceptance_test_procedures.md) — ICT handoff & `IAT-01`–`10`
- [hr_policy_requirements_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md) & [hr_policy_decision_log_template.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_decision_log_template.md) — `REQ-01`–`REQ-17` consultation pack
- [product_delivery_tracker.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/product_delivery_tracker.md) — Master Governance Ledger
