# ASTU-EPMS — Coordinator Delivery Checklist, Decision Archival & External Response Gates

**Document ID:** `ASTU-EPMS-WS04S-CHK`  
**Date Prepared:** 2026-12-30 *(Updated from `2026-12-23` baseline)*  
**Submission Docs Baseline:** `c4780a1b4e68a3971fbae64b9e6a4bc96ad429d5` | **Verified App & CI Baseline:** `e48f1fa201cfd2915d5e63dca735685d48ce3949` (`9448e45470c0`, Remote CI Run `52841704422` `success`)  
**Submission Status:** **`NOT SUBMITTED — AWAITING MANUAL INSTITUTIONAL DELIVERY`**  
**Response Deadlines:** **`NOT AGREED`** *(No response SLA or institutional contact detail invented)*

---

## 1. Coordinator Manual Transmission Checklist

### A. Pre-Transmission File & Integrity Verification (`Local — Verified`)
- [x] **CHK-01 Core Transmittal Files Verified & Zero Broken Links (`56/56` doc files scanned):**
  - Cover Letter & Recipient Guide: [workstream_04s_owner_submission_cover_letter.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_submission_cover_letter.md) (`SHA-256: AA0FA02528A7D734248BADE8C9E3E97A6CBAD9702EC2A3E7A13BAC7F25F4061C`)
  - Consolidated Executive & Technical Brief: [institutional_staging_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/institutional_staging_handoff_package.md) (`SHA-256: D7DD99C7D5CD160681BF58772BCEE4314906050636D0A4AC829CD7500C615278`)
  - Formal Staging Authorization Request (`Decisions A, B, C–E, F` & `SBR-B1`–`B9`/`C1`–`C4`): [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md) (`SHA-256: 0FFF6B97547C2BBA6E3A12F96F68F0F7654D3BC0336FAC8876B0E4F488EF054E`)
  - Actionable Owner Decision Sheet (`Decisions A–F`): [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (`SHA-256: DCFE7369403AAA5CD2DD00707D75EDF6AADBE0F6ECDE84A39C12255E9D266852`)
  - Campus ICT Provisioning Checklist: [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md) (`SHA-256: A035DD3AB294EC9153ADDAC803AF179CD6E5F591F5C2E2F0FA790D4F1B918B74`)
  - DBA Execution Checklist (`75`-index additive rollout): [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md) (`SHA-256: 5BD7CC9A1B5FC8161E824A2D0F3F8FC139CCAF3890659508C9C9387D6161D736`)
  - Backup & Restore Acceptance Standard (`IAT-03`): [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md) (`SHA-256: 7BF5C4973633E887BB73E3453C9DE8826830204EFF358BC7A224F6698356CA97`)
  - HR Consultation Cover Pack (`REQ-01`–`REQ-17`): [hr_policy_cover_letter_and_submission_pack.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md) (`SHA-256: 2362EC4F00D65089885014EFEB809190ABBC0271764D71405836CEC4E3B70BF2`)
  - HR Policy Requirements Register: [hr_policy_requirements_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md) (`SHA-256: CED7DE459E80B4BD0EEEA63F8B5E14BFD4054D1E32E54A1BB38C9061F924C7EC`)
- [x] **CHK-02 Companion Reference Packs Confirmed Present:** [staging_deployment_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_deployment_runbook.md), [infrastructure_acceptance_test_procedures.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/infrastructure_acceptance_test_procedures.md), [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md), [.env.staging.example](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/.env.staging.example), [astU_hr_policy_validation_questionnaire.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md), and [hr_policy_decision_log_template.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_decision_log_template.md).

### B. Recipient Routing & Manual Transmission Execution (`External — Coordinator Action Required`)
- [ ] **CHK-03 Confirm Authorized Sender & Official Channel:** Identify the authorized coordinator/sender and confirm the official institutional transmission channel (official institutional email, DMS/memo registry, or internal ticket queue) for each recipient group:
  - **ASTU Project Owner (`SH-08`):** Cover letter + Handoff package + Staging Auth Request + Owner Decision Sheet (`Decisions A–F`).
  - **Campus ICT & SecOps (`SH-07`):** ICT Checklist + `IAT-01`–`10` Procedures + Staging Runbook + `.env.staging.example` *(read-only prep until Owner signs `A–F`)*.
  - **DBA (`SH-07`):** DBA Execution Checklist + Backup/Restore Acceptance + `75`-Index Inventory *(staging prep only after `A–F`; `DEC-02` Production Atlas remains excluded)*.
  - **ASTU HR, Academic, QA & Legal (`SH-01`–`SH-06`):** HR Submission Pack + Requirements Register + Questionnaire + Decision Log Template (`REQ-01`–`REQ-17`).
- [ ] **CHK-04 Record Submission Date & Unique Reference:** Immediately upon manual transmission, record in [workstream_04s_submission_and_decision_log.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_and_decision_log.md):
  - Unique submission reference (e.g., official memo/ticket/transmittal ID),
  - Exact UTC & local delivery timestamp,
  - Sender identity/office, recipient office (`SH-*`), and delivery channel used,
  - Exact git commit (`c4780a1` / `e48f1fa`) and bundle/doc SHA-256 digests sent.
- [ ] **CHK-05 Obtain & Archive Acknowledgement of Receipt:** Collect written/timestamped receipt confirmation (signed memo counter-stamp, ticket acknowledgement ID, or official email receipt) from each recipient group. **Do not mark any item `SUBMITTED` or `RECEIVED` from memory or informal chat.**
- [ ] **CHK-06 Preserve Signed Decisions & Returned Artifacts:** Archive every returned signed Decision Sheet, appointment confirmation, HR directive (`EVD-DOC-*` / `HR-DEC-*`), and ICT/DBA test log in an immutable governance archive directory (outside unauthenticated public repos, never committing `.env.staging` or secrets), compute its `SHA-256` checksum, and cross-link the reference in [workstream_04s_submission_and_decision_log.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_and_decision_log.md) and [product_delivery_tracker.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/product_delivery_tracker.md).

---

## 2. External Response Acceptance Gates (`Gates 1–7`)

**Mandatory Separation Rule:** Written delivery receipt proves only that documents arrived — it is **NOT** authorization. Signed Owner authorization permits provisioning — it is **NOT** infrastructure or database readiness. Do not advance any gate without physical documentary proof passing [workstream_04s_owner_response_verification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md):

| Gate | Requirement | Current State | Physical Acceptance Check Before Closing |
| --- | --- | --- | --- |
| **Gate 1** | Written Delivery Receipt | **`PENDING`** | Timestamped memo/ticket/email acknowledgement archived per recipient office (`SH-08`, `SH-07`, `SH-01`–`06`) |
| **Gate 2** | Signed Owner Decisions **A–F** | **`PENDING`** | Completed, signed [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) with explicit choices (`Approve`/`Approve w/ conditions`/`Reject`/`Amend`) and ratified safety boundaries |
| **Gate 3** | Named & Consenting Institutional Leads | **`PENDING`** (`UNASSIGNED`) | Non-empty full names, titles, offices, and written assignment acceptance for Project Owner (`SH-08`), ICT, DBA, SecOps, and Engineering leads |
| **Gate 4** | Valid Staging Authorization Reference | **`PENDING`** | Unique non-placeholder institutional authorization ref (`STAGING_AUTHORIZATION_REF >= 6` chars, passes `isValidAuthorizationRef()`) |
| **Gate 5** | ICT Infrastructure Acceptance | **`BLOCKED`** | `npm run preflight:staging -- --live-probes` exits `0` (`NODE_ENV=production`, HTTPS reverse proxy + `TRUST_PROXY`, private S3 `object_storage` for `evidence/` & `profiles/`, ClamAV/AV webhook, Redis REST `lua_eval`/`multi_exec_v7` + `REDIS_STRICT_MODE=true`, SMTP relay, vault `.env.staging`) + passing `IAT-04`–`IAT-10` logs |
| **Gate 6** | DBA Staging Database & Restore Evidence | **`BLOCKED`** | Isolated non-Atlas MongoDB `7.0/8.0+` RS (`STAGING_MONGODB_URI`), redacted `rs.status()`, `ensure-staging-indexes.mjs --apply` (`75/75`, `autoIndex: false`), & `IAT-03` restore parity report |
| **Gate 7** | HR Policy Decisions `REQ-01`–`REQ-17` | **`PENDING`** | Physically verified `EVD-DOC-01`–`13` & signed `HR-DEC-01`–`17` *(required before Phase `E`/`I` campus pilot or production; non-blocking for synthetic-only staging)* |

---

## 3. Role Execution Matrix (`Who Executes What`)

*(Zero external communications, zero staging provisioning, and zero production Atlas connections have been performed.)*

| Role / Office | Exact Responsibilities & Gate Dependencies |
| --- | --- |
| **Project Coordinator (Immediate External Step)** | Confirm authorized sender and institutional channel (`CHK-03`), transmit hashed packages to `SH-08`, `SH-07`, and `SH-01`–`SH-06`, log transmittal date/reference (`CHK-04`), and collect receipts (`CHK-05`). |
| **ASTU Project Owner (`SH-08` — `UNASSIGNED`)** | Review cover letter + authorization request, execute Decisions **A–F** (`Approve`/`Approve w/ conditions`/`Reject`/`Amend`), issue `STAGING_AUTHORIZATION_REF`, appoint consenting leads, sign, and return via official channel. |
| **Campus ICT & SecOps (`SH-07` — `UNASSIGNED`)** | *(Only after Gates 1–4 pass)* Provision isolated staging host (`Node.js 22 LTS` / OCI `1001:1001`), HTTPS reverse proxy, `.env.staging` vault, private S3 bucket (`object_storage` for `evidence/` & `profiles/`), ClamAV/webhook AV, atomic Redis REST (`lua_eval` / `multi_exec_v7`), restricted SMTP test relay, & monitoring; run `preflight:staging -- --live-probes` + `IAT-04`–`IAT-10`. |
| **DBA (`SH-07` — `UNASSIGNED`)** | *(Only after Gates 1–4 pass)* Provision isolated non-Atlas staging MongoDB RS, verify `autoIndex: false`, execute additive `ensure-staging-indexes.mjs --apply` (`75/75` indexes), and complete `IAT-01`–`IAT-03` backup/restore drill. Keep Production Atlas (`DEC-02`) untouched without separate `DEC-02` authorization. |
| **ASTU HR / Academic / QA / Legal (`SH-01`–`SH-06`)** | Consult on `REQ-01`–`REQ-17`, supply authoritative university directives, and return signed `HR-DEC-01`–`17` before live pilot or production launch. |
