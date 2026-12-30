# ASTU-EPMS — Official Institutional Submission Cover Letter & Handoff Instructions

*(Institutional Governance Transmittal Draft — No ASTU Letterhead, Official Logo, Signatory, Approval, or Deployment Implied)*

---

## Transmittal Control Block *(Complete Upon Actual Institutional Delivery)*

- **Submission Reference:** `PENDING` *(Assign official tracking ID upon manual transmission)*
- **Submission Date:** `PENDING`
- **Submitting Authority / Sender:** `UNCONFIRMED` *(Confirmed authorized sender name & office)*
- **Receiving Authorities:**
  - `SH-08` — ASTU Project Owner *(Individual: `UNASSIGNED`)*
  - `SH-07` — Campus ICT Infrastructure, SecOps & Database Administration *(Individuals: `UNASSIGNED`)*
  - `SH-01`–`SH-06` — ASTU HR Directorate, Academic Affairs, Unit Leaders, Quality Assurance & Legal *(Individuals: `UNASSIGNED`)*
- **Delivery Channel:** `PENDING` *(Confirmed manual/institutional channel — no automated email or DMS integration connected)*
- **Receipt Acknowledgement:** `PENDING`
- **Verified Engineering & CI Baseline:** `main` commit `e48f1fa201cfd2915d5e63dca735685d48ce3949` | Release Candidate `9448e45470c0` | Remote CI Run `52841704422` (`success`) | Handoff Docs `c87ba4de351b22a50e8cc191e1952e3eac1bf3a4`

---

**To:** ASTU Project Owner (`SH-08`), Campus ICT & Database Administration (`SH-07`), and ASTU HR / Academic / QA / Legal Representatives (`SH-01`–`SH-06`)  
**Subject:** Formal Submission of ASTU-EPMS Institutional Handoff Package for Staging Authorization (`AUTH-04S` A–F), Lead Appointments, Isolated Staging Provisioning, and HR Policy Validation (`REQ-01`–`REQ-17`)

---

## 1. Executive Summary & Verified Evidence

The ASTU Employee Performance Management System (**ASTU-EPMS**) application engineering, security hardening, dependency remediation, release packaging, and connected GitHub Actions verification are complete locally and in CI. **ASTU-EPMS is NOT deployed, NOT staging-ready (`npm run preflight:staging` exits `1` with `13` missing environment/authorization prerequisites), and NOT yet accepted by ASTU.**

Verified baseline evidence enclosed with this submission:
- **Remote Release CI (`52841704422`):** GitHub Actions workflow `ASTU-EPMS Release CI & OCI Scan` (#21 on `e48f1fa201cfd2915d5e63dca735685d48ce3949`) passed both jobs (`Application Verification & Audit Gate` and `Immutable Bundle, SBOM & Hardened OCI Build/Scan`), confirming strict `npm ci --ignore-scripts`, `0` production audit vulnerabilities, secret-free build, non-root `1001:1001` OCI execution, live `/api/health?probe=live` health check, and Trivy Critical/High + secret scan enforcement (`astu-epms-release-metadata-e48f1fa201cfd2915d5e63dca735685d48ce3949`, Artifact ID `18279020742`).
- **Release Bundle, SBOM & Security (`9448e45470c0`):** Immutable archive `astu-epms-v0.1.0-9448e45470c0.tar.gz` (`147,554,425` bytes, SHA-256 `4bba3b7d198ac1193e46ef3e0855a8b993da8011aa4aca631aaac1e2a08bba74`), CycloneDX `1.5` SBOM (`180` components / `25` direct dependencies, SHA-256 `b2720828f596cf2600c02bcf19f516d3d107e610b21a7907ecaaa4fa802eccdd`), `0` ESLint errors, `0` npm audit vulnerabilities (`prod` + `dev`), `15` models / `75` declared schema indexes (`autoIndex: false`), and local OCI digest `sha256:c3b1286422f876a56796848e5c0537ee3a042909e301ce929302a1388c67d57a` (Trivy `0` Critical / High / Medium / Low / Secrets).
- **Mandatory Safety & Separation Boundaries:** Staging is restricted exclusively to synthetic non-PII data. Production MongoDB Atlas (`DEC-02`), real employee PII, production deployment, campus pilot (`G-13`), and student evaluations (`DEC-08`) remain **strictly prohibited** and require separate authorization.

---

## 2. Formal Requests & Actions Required

This transmittal formally requests:
1. **Review and signature of Owner Decisions A–F (`SH-08`)** authorizing isolated synthetic-data staging and ratifying implemented controls (`WS04-003`, `WS04-004`, `WS04-005`, `75`-index additive rollout).
2. **Appointment of responsible institutional and technical leads (`SH-08` / `SH-07`)** with written acceptance and target schedules for Owner, ICT, DBA, SecOps, and Engineering slots (all currently `UNASSIGNED`).
3. **Issuance of a valid written staging authorization reference (`STAGING_AUTHORIZATION_REF`, `>= 6` non-placeholder characters)** before any staging host, secret, or database step starts.
4. **ICT staging infrastructure provisioning (`SH-07`)** covering isolated host (`Node.js 22 LTS` / OCI `1001:1001`), HTTPS reverse proxy overwriting `X-Forwarded-For`, encrypted `.env.staging`, private S3-compatible bucket (`evidence/` and `profiles/`), ClamAV/AV webhook, atomic Redis REST (`lua_eval` or Redis `>= 7.0` `multi_exec_v7`), restricted SMTP test relay, and `/api/health` monitoring (`IAT-04`–`IAT-10`).
5. **DBA staging replica-set and backup/restore preparation (`SH-07`)** provisioning an isolated non-Atlas MongoDB `7.0/8.0+` replica set (`STAGING_MONGODB_URI`), applying additive `75`-index parity (`scripts/ensure-staging-indexes.mjs`, never `syncIndexes()`), and executing the `IAT-03` backup/restore parity drill (`DEC-02` Production Atlas remains excluded).
6. **HR policy review and official responses (`SH-01`–`SH-06`)** confirming `REQ-01` through `REQ-17` with authoritative institutional directives (`HR-DEC-01`–`17` / `EVD-DOC-01`–`13`) prior to live pilot or production configuration.

---

## 3. Recipient-Specific Manual Submission Instructions

Because no automated institutional email or document-management integration is connected, the Project Coordinator must transmit the applicable files via the confirmed official ASTU channel and record receipt before execution advances:

| Recipient Office | Transmitted Files | Required Return Action Before Next Gate |
| --- | --- | --- |
| **ASTU Project Owner (`SH-08`)** | 1. This cover letter<br>2. [institutional_staging_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/institutional_staging_handoff_package.md)<br>3. [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md)<br>4. [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) | Complete and sign Decisions **A–F**, name accountable leads in Section B / Decision F, issue non-placeholder `STAGING_AUTHORIZATION_REF`, and return via confirmed channel. |
| **Campus ICT & SecOps (`SH-07`)** | 1. [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md)<br>2. [infrastructure_acceptance_test_procedures.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/infrastructure_acceptance_test_procedures.md)<br>3. [staging_deployment_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_deployment_runbook.md)<br>4. [.env.staging.example](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/.env.staging.example) | **Wait for signed Owner Decisions A–F.** Then provision `SBR-B1`–`B9`, inject staging secrets outside Git, confirm `npm run preflight:staging -- --live-probes` exits `0`, and archive `IAT-04`–`IAT-10` logs. |
| **Database Administration (`SH-07`)** | 1. [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md)<br>2. [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md)<br>3. [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md) | **Wait for signed Owner Decisions A–F.** Then provision isolated non-Atlas staging RS, run `ensure-staging-indexes.mjs --dry-run` -> `--apply` (`75/75`), execute `IAT-01`–`IAT-03` restore parity, and submit proposed RPO/RTO/retention for approval. **Keep Production Atlas (`DEC-02`) untouched.** |
| **ASTU HR, Academic, QA & Legal (`SH-01`–`SH-06`)** | 1. [hr_policy_cover_letter_and_submission_pack.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md)<br>2. [hr_policy_requirements_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md)<br>3. [astU_hr_policy_validation_questionnaire.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md)<br>4. [hr_policy_decision_log_template.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_decision_log_template.md) | Designate unit focal representatives, review `REQ-01`–`REQ-17`, and submit signed policy resolutions (`HR-DEC-01`–`17` + source directives `EVD-DOC-01`–`13`). *(Non-blocking for synthetic staging; mandatory before Phase `E`/`I` campus pilot or production.)* |
