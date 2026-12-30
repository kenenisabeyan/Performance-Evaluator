# ASTU-EPMS — Institutional Submission Control & Owner Decision Tracking Log

**Document ID:** `ASTU-EPMS-WS04S-SUBLOG`  
**Date Prepared:** 2026-12-30 *(Updated from `2026-12-23` baseline)*  
**Submission Docs Baseline:** `c4780a1b4e68a3971fbae64b9e6a4bc96ad429d5` (`main`) | **Verified App & CI Baseline:** `e48f1fa201cfd2915d5e63dca735685d48ce3949` (`9448e45470c0`, Remote CI Run `52841704422` `success`)  
**Operational Status:** **`SUBMISSION READY — NOT SUBMITTED / WRITTEN RECEIPT PENDING / DECISIONS A–F PENDING`**

---

## 1. Formal Submission Control Record (`Unchanged Until Actual Institutional Receipt Exists`)

> [!IMPORTANT]
> **External Action Required by Coordinator:** No automated institutional email or document-management connector is available (`list_plugin_accounts`: none connected). Zero external communications have been sent, and zero institutional receipt or approval exists.

| Control Field | Verified Current Value | Governance Notes |
| --- | --- | --- |
| **Submission reference** | **`PENDING`** | Assign unique institutional tracking ID upon actual manual transmission |
| **Submitting authority** | **`UNCONFIRMED`** | Requires named sender authorized to transmit package to `SH-08` / `SH-07` / `SH-01`–`06` |
| **Receiving authorities** | **`SH-08` / `SH-07` / `SH-01`–`06`** | Individual lead names remain `UNASSIGNED` until written acceptance exists |
| **Submission date (UTC / EAT)** | **`PENDING`** | Recorded solely from timestamped transmission/counter-stamp receipt proof |
| **Delivery channel** | **`PENDING`** | Confirmed institutional email, DMS/memo registry, or ticketing queue |
| **Verified package baseline** | **`c4780a1b4e68a3971fbae64b9e6a4bc96ad429d5`** | Docs commit sealing the cover letter & submission package (`app/CI`: `e48f1fa` / `52841704422`) |
| **Written delivery receipt** | **`PENDING` (`NOT RECEIVED`)** | Required for External Response Gate 1 (never treated as authorization) |
| **Owner decisions (`A–F`)** | **`PENDING` (`NOT PROVIDED`)** | Evaluated strictly via [workstream_04s_owner_response_verification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md) |

### Transmittal Package Integrity Manifest (`SHA-256` at `c4780a1b4e68a3971fbae64b9e6a4bc96ad429d5`)

| File | Verified `SHA-256` Digest | Target Recipient |
| --- | --- | --- |
| [workstream_04s_owner_submission_cover_letter.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_submission_cover_letter.md) | `AA0FA02528A7D734248BADE8C9E3E97A6CBAD9702EC2A3E7A13BAC7F25F4061C` | All Recipients (`SH-08`, `SH-07`, `SH-01`–`06`) |
| [institutional_staging_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/institutional_staging_handoff_package.md) | `D7DD99C7D5CD160681BF58772BCEE4314906050636D0A4AC829CD7500C615278` | `SH-08` Owner + Cross-Department Brief |
| [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md) | `0FFF6B97547C2BBA6E3A12F96F68F0F7654D3BC0336FAC8876B0E4F488EF054E` | `SH-08` Owner + `SH-07` ICT/DBA Specs |
| [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) | `DCFE7369403AAA5CD2DD00707D75EDF6AADBE0F6ECDE84A39C12255E9D266852` | `SH-08` Project Owner (`Decisions A–F`) |
| [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md) | `A035DD3AB294EC9153ADDAC803AF179CD6E5F591F5C2E2F0FA790D4F1B918B74` | `SH-07` Campus ICT & SecOps |
| [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md) | `5BD7CC9A1B5FC8161E824A2D0F3F8FC139CCAF3890659508C9C9387D6161D736` | `SH-07` DBA |
| [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md) | `7BF5C4973633E887BB73E3453C9DE8826830204EFF358BC7A224F6698356CA97` | `SH-07` DBA / ICT + `SH-08` |
| [hr_policy_cover_letter_and_submission_pack.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md) | `2362EC4F00D65089885014EFEB809190ABBC0271764D71405836CEC4E3B70BF2` | `SH-01`–`SH-06` HR / Academic / QA / Legal |
| [hr_policy_requirements_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md) | `CED7DE459E80B4BD0EEEA63F8B5E14BFD4054D1E32E54A1BB38C9061F924C7EC` | `SH-01`–`SH-06` HR / Academic / QA / Legal |

---

## 2. Independent Decision A–F Tracking Ledger (`All PENDING Until Institutional Evidence Received`)

| Decision | Scope | Actual Status | Authorized Decision-Maker | Evidence Document | Signature / Approval Date | Outstanding Clarification / Closure Requirement |
| --- | --- | --- | --- | --- | --- | --- |
| **Decision A** | Isolated synthetic-only staging authorization (`AUTH-04S-01` / `SBR-A1`) | **`PENDING`** *(`NOT SUBMITTED`)* | `SH-08` Project Owner (`UNASSIGNED`) | [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (unsigned) | `NOT PROVIDED` | Explicit written selection (`Approve`/`Approve w/ conditions`/`Reject`/`Amend`) + valid non-placeholder `STAGING_AUTHORIZATION_REF` |
| **Decision B** | Production & Atlas exclusions (`DEC-02`, `G-13`, `DEC-08`), expiry window, & emergency halt/rollback authority | **`PENDING`** *(`NOT SUBMITTED`)* | `SH-08` Project Owner (`UNASSIGNED`) | [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (unsigned) | `NOT PROVIDED` | Signed ratification of synthetic-only boundary, Atlas/prod exclusion, expiry/review window, and halt authority |
| **Decision C** | `WS04-003` (`SBR-E1`) S3 `MediaAsset` replica-set transactional profile storage ratification (`object_storage`) | **`PENDING`** *(`NOT SUBMITTED`)* | `SH-08` Project Owner (`UNASSIGNED`) | [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (unsigned) | `NOT PROVIDED` | Signed Owner ratification for staging use (`local_private` blocked by preflight); live `IAT-04` pending staging S3 |
| **Decision D** | `WS04-004` (`SBR-E2`) atomic Redis REST rate-limit ratification (`lua_eval` / `multi_exec_v7`, `REDIS_STRICT_MODE=true`) | **`PENDING`** *(`NOT SUBMITTED`)* | `SH-08` Project Owner (`UNASSIGNED`) | [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (unsigned) | `NOT PROVIDED` | Signed Owner ratification for staging use; live `IAT-06` probe pending staging Redis REST |
| **Decision E** | `WS04-005` S3 raw-path `%` parser hardening & `WS04-006` additive `75`-index rollout (`autoIndex: false`) ratification | **`PENDING`** *(`NOT SUBMITTED`)* | `SH-08` Project Owner (`UNASSIGNED`) | [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (unsigned) | `NOT PROVIDED` | Signed Owner ratification; additive `ensure-staging-indexes.mjs --apply` pending staging RS |
| **Decision F** | Responsible institutional & technical lead appointments (`F1` Owner, `F2` ICT, `F3` DBA, `F4` SecOps, `F5` Engineering) | **`PENDING`** *(`UNASSIGNED`)* | `SH-08` Owner + `SH-07` Directorate (`UNASSIGNED`) | [staging_authorization_and_infra_request.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_authorization_and_infra_request.md) §B (blank) | `NOT PROVIDED` | Confirmed full names, titles, offices, acceptance marks (`Yes`), and agreed target dates |

---

## 3. Appointment & Downstream Infrastructure / Policy Status Ledger

| Track / Gate | Governance Office | Assigned Individual | Actual Status | Required Evidence Before Transition |
| --- | --- | --- | --- | --- |
| **F1 — Project Owner Lead** | `SH-08` | **`UNASSIGNED`** | **`PENDING`** | Written appointment & signature on Decision Sheet |
| **F2 — Campus ICT Lead** | `SH-07` | **`UNASSIGNED`** | **`PENDING`** | Written name + role acceptance + `SBR-B1`–`B9` execution ownership |
| **F3 — DBA Lead** | `SH-07` | **`UNASSIGNED`** | **`PENDING`** | Written name + role acceptance + `SBR-C1`–`C4` execution ownership |
| **F4 — SecOps Lead** | `SH-07` / `SH-08` | **`UNASSIGNED`** | **`PENDING`** | Written name + role acceptance + `.env.staging` / AV / Redis / TLS sign-off ownership |
| **F5 — Application Engineering Lead** | `SH-08` | **`UNASSIGNED`** | **`PENDING`** | Written name + role acceptance + staging smoke / E2E verification ownership |
| **Gate 5 — ICT Infra (`SBR-B1`–`B9`)** | `SH-07` | **`UNASSIGNED`** | **`BLOCKED`** | `npm run preflight:staging -- --live-probes` exit `0` + `IAT-04`–`IAT-10` logs |
| **Gate 6 — DBA Staging DB & Restore** | `SH-07` | **`UNASSIGNED`** | **`BLOCKED`** | Isolated `STAGING_MONGODB_URI` (`?replicaSet=...`), `rs.status()`, `--apply` `75/75`, `IAT-03` restore parity |
| **Gate 7 — HR Policies (`REQ-01`–`17`)** | `SH-01`–`SH-06` | **`UNASSIGNED`** | **`PENDING`** | Signed `HR-DEC-01`–`17` & source `EVD-DOC-01`–`13` *(required before live pilot/production)* |
| **Production Atlas (`DEC-02`) & Launch (`Phase G`)** | `SH-08` / `SH-07` | **`UNASSIGNED`** | **`BLOCKED`** | Separate written production authorization + `:27017` audit + PITR restore proof |

---

## 4. Staging Execution Protection Boundary

Even after written receipt (Gate 1) and Owner signature (Gates 2–4), **no deployment, database index write, secret generation, or staging service start may execute** until named ICT and DBA leads provision isolated staging infrastructure and archive Gate 5 & Gate 6 proof. Production Atlas (`DEC-02`), production PII, and production deployment remain **strictly prohibited**.
