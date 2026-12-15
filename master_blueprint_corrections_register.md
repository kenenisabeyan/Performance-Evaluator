# Master Blueprint Corrections Register (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-IR-02`  
**Audit Date:** 2026-12-15  
**Revision Status:** **`v1.1` Reconciled & Verified (`COR-BP-01`–`COR-BP-07` RESOLVED)**  
**Mode:** Owner-Authorized Blueprint `v1.1` Documentation Reconciliation (`docs/blueprint/` ONLY) — Zero code, model, dependency, or database edits.

---

## 1. Corrections Summary

| ID | Severity | Title | Affected Document(s) | Status |
|---|---|---|---|---|
| `COR-BP-01` | **Medium** | `master_system_requirements.md` §3 Summary Counts, Missing `API`/`NFR-PRV` Prefixes, Missing `BR-09`, and Missing `OPS-01..08` Identifiers | [master_system_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_system_requirements.md), [business_rules_catalog.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/business_rules_catalog.md), [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md), [testing_and_quality_strategy.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/testing_and_quality_strategy.md), [system_workflows_and_use_cases.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/system_workflows_and_use_cases.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-02` | **High** | Dangling Cross-References (`SEC-12`, `FR-REP-07/08`), Omitted `FR-ORG-05` / `L10N-02..04` / `NFR-*` Rows, and Coarse Grouping in Traceability Matrix | [requirements_traceability_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/requirements_traceability_matrix.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-03` | **Medium** | Security Remediation Sequencing Needs Explicit 4-Tier Classification (`Immediate` vs `Before Next Phase` vs `Before Prod` vs `Long-Term`) | [security_threat_model.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/security_threat_model.md), [implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-04` | **Medium** | Sharpen Separation of Isolated Dev vs ASTU HR Policies vs Infra vs Production DB vs Deployment Auth | [implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md), [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-05` | **Medium** | Missing Explicit `DR-01`–`DR-07` Identifiers in Data Architecture Assessment (Referenced as `DR-01` in `FR-EMP-07`) | [database_and_data_architecture_assessment.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/database_and_data_architecture_assessment.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-06` | **Low** | Hosting-Tier Context Missing on `NFR-PRF-04` (Batch Timeout) & Monitoring Assumption on `NFR-AVL-01` | [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) | **Resolved (`Blueprint v1.1`)** |
| `COR-BP-07` | **Low** | `master_system_requirements.md` §1 Scope Label `REQ-01`–`REQ-17` vs Full `REQ-01`–`REQ-18` Mapping Note | [master_system_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_system_requirements.md), [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) | **Resolved (`Blueprint v1.1`)** |

---

## 2. Detailed Correction Specifications

### `COR-BP-01` — Summary Index Count & Numbering Discrepancies (`master_system_requirements.md` §3, `business_rules_catalog.md`)
- **Verified Discrepancies Observed:**
  1. `master_system_requirements.md` `L52` states `FR-*`: `60+` — exact count in `functional_requirements_specification.md` is **`57`** (`FR-IAM` `8` + `FR-EMP` `7` + `FR-ORG` `5` + `FR-ESS` `5` + `FR-EVL` `12` + `FR-REP` `6` + `FR-NTF` `4` + `FR-EVD` `5` + `FR-ADM` `5`).
  2. `L53` states `NFR-*`: `39` — exact count in `non_functional_requirements_specification.md` is **`36`** (`9+6+4+5+5+4+3`) and `NFR-PRV` is omitted from the Prefix list (`NFR-PRV-01..03`).
  3. `L54` states `UX, A11Y, L10N`: `21` — exact defined count is **`12`** (`UX-01..04`, `A11Y-01..04`, `L10N-01..04`).
  4. `L55` states `BR`: `22` — `business_rules_catalog.md` skips **`BR-09`** (`BR-01..08`, then `BR-10..22` = **`21`** defined rules).
  5. `L58` states `SEC, THREAT`: `12` — `security_threat_model.md` actually defines **`10`** `SEC` + **`12`** `THREAT` = **`22`**.
  6. `L59` lists `INT`: `6` — omits `API-01..04` (`4` API rules in `api_and_integration_requirements.md`).
  7. `L61` lists `OPS, QA`: `18` — `testing_and_quality_strategy.md` defines **`10`** `QA-01..10`, while operational items live under `NFR-AVL-01..05` with **`0`** explicit `OPS-*` IDs.
- **Required Correction (`v1.1`):** Add explicit `BR-09` (or renumber `BR-10..22` cleanly / document `[Reserved]`), define explicit `OPS-01..08` rows cleanly (extracting deployment/index/backup/secrets/health/rate-limit ops criteria), list `API` and `NFR-PRV` in §3, and update exact automated table counts in `master_system_requirements.md`.
- **Verification Check:** Re-run ID scanner script verifying exact `tableCount` matches §3 counts 100%.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Applied exact counts (`57` `FR`, `36` `NFR`, `12` `UX/A11Y/L10N`, `21` active `BR` + `BR-09` `[RESERVED]`, `6` `UR`, `10` `UC`, `12` `DR`, `22` `SEC/THREAT`, `10` `API/INT`, `8` `REP`, `10` `QA`, `16` `GOV/RSK`) in `master_system_requirements.md` §3, marked `BR-09` reserved without inventing policies in `business_rules_catalog.md`, split `UC-10` in `system_workflows_and_use_cases.md`, reconciled `NFR-AVL` heading cleanly without phantom `OPS` counts in `non_functional_requirements_specification.md` & `testing_and_quality_strategy.md`. PowerShell validator verified `0` duplicates and `100%` count parity (`Exit code 0`).

---

### `COR-BP-02` — Dangling Traceability References & Coarse Grouping (`requirements_traceability_matrix.md`)
- **Verified Discrepancies Observed:**
  1. `requirements_traceability_matrix.md` `L23` (`INT-01..06` row) references **`SEC-12`**, which does **not** exist in `security_threat_model.md` (`SEC-01`..`SEC-10` only).
  2. `L20` (`FR-REP-01..08, REP-01..08`) references non-existent **`FR-REP-07`** and **`FR-REP-08`** (`functional_requirements_specification.md` defines `FR-REP-01..06` only).
  3. `L14` (`FR-ORG-01..04`) omits **`FR-ORG-05`** (`organizational reporting`).
  4. Broad range rows (`FR-IAM-01..03, 05..08`, `FR-EVL-01..04`) obscure the distinction between implemented requirements vs sub-items (`FR-ADM-03` audit-log Phase 04 filter defect; `L10N-02..04` UTF-8/Ethiopic/Calendar gaps) and leave `NFR-PRF-*`, `NFR-SCL-*`, `NFR-AVL-*`, `NFR-MNT-*`, `NFR-PRV-*`, and `QA-*` untraced by individual row.
- **Required Correction (`v1.1`):** Fix `SEC-12` -> `N/A` or add explicit `SEC-11`/`SEC-12` integration & CSV/header security rules; fix `FR-REP-01..08` -> `FR-REP-01..06`; include `FR-ORG-05`; split mixed-status grouped rows (`FR-ADM-03`, `FR-EMP-06`, `FR-EVL-12`) and trace `NFR-*`, `OPS-*`, `L10N-*`, `QA-*` cleanly.
- **Verification Check:** Programmatic cross-ref checker confirms zero undefined IDs in RTM and 100% coverage of every defined ID.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Replaced `requirements_traceability_matrix.md` cleanly (`v1.1`), eliminating `SEC-12` and `FR-REP-07`/`FR-REP-08`, adding `FR-ORG-05` plus individual rows across `FR-NTF-01..04`, `FR-EVD-01..05`, `NFR-SEC-01..09`, `NFR-PRF-01..06`, `NFR-SCL-01..04`, `NFR-AVL-01..05`, `NFR-DAT-01..05`, `NFR-MNT-01..04`, `NFR-PRV-01..03`, `UX-01..04`, `A11Y-01..04`, `L10N-01..04`, `API-01..04`, `INT-01..06`, `QA-01..10`, `GOV-01..08`, and `RSK-01..08`, keeping `FR-ADM-03` (`audit-logs L32`), `FR-IAM-04`, and `NFR-SEC-04` defects visible. PowerShell cross-ref validator reported `DanglingCount=0` and `MissingInRTMCount=0`.

---

### `COR-BP-03` — Explicit 4-Tier Security Priority Matrix (`security_threat_model.md`, `implementation_dependency_roadmap.md`)
- **Verified Observation:** `implementation_dependency_roadmap.md` mixes `audit-logs L32` & `forgot-password` fixes in Stage 3 without clearly categorizing every control across the 4 operational urgency tiers (`Immediate` vs `Before next implementation phase` vs `Before production deployment` vs `Long-term enhancement`).
- **Required Correction (`v1.1`):** Embed the 4-tier classification table verified in [master_blueprint_independent_review.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_independent_review.md) §3.B directly into `security_threat_model.md` & `implementation_dependency_roadmap.md` (notably flagging `audit-logs L32` whitelist fix and `EvidenceStorageProvider`/SoD before Phase 04D, while placing Redis rate limiting, CSP/HSTS, `forgot-password`, and shared avatar storage before production deployment).
- **Verification Check:** Every `SEC-*` / `THREAT-*` item maps cleanly to one of the 4 release urgency tiers.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Fixed `security_threat_model.md` subtitle (`SEC-01..10`, `THREAT-01..12`), added Section 3 (`Four-Tier Security Priority Schedule`), and cross-referenced Tiers 2–4 cleanly inside `implementation_dependency_roadmap.md` §4 (`Immediate Baseline`, `Before Next Phase`, `Before Production Deployment`, `Long-Term Enhancements`).

---

### `COR-BP-04` — Explicit 5-Layer Dependency Separation (`implementation_dependency_roadmap.md`)
- **Verified Observation:** `implementation_dependency_roadmap.md` §1 (`G_HR -.-> P4D`) accurately notes HR policies gate institutional cycle launch, while §2 Dependencies (`L40`) could be misread as blocking isolated Phase 04D software construction on all HR policy approvals (`REQ-07`/`09`/`10`/`11`).
- **Required Correction (`v1.1`):** Explicitly split Phase 04D prerequisites into: (a) **Isolated Dev** (requires Gate 2 Owner Auth + `ACT-02` dev interface only), (b) **ASTU HR Institutional Pilot / Config** (`REQ-01..17`), (c) **Production Infra** (`ACT-02` S3, `INT-02` SMTP, Redis), (d) **Production DB Gate** (`DEC-02`/`ACT-01`), and (e) **Production Deployment Auth**.
- **Verification Check:** Roadmap clearly confirms policy-agnostic local Phase 04D engineering is independent of HR weights/chains while institutional rollout remains blocked until HR sign-off.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Added `§1.1 Five-Layer Prerequisite Separation` and updated the Mermaid dependency graph in `implementation_dependency_roadmap.md` plus `§4` in `risks_assumptions_and_open_decisions.md`, separating Layer 1 (Isolated Dev — Gate 2 still `NOT AUTHORIZED — ON HOLD`), Layer 2 (`REQ-01..17` Institutional Policies), Layer 3 (Infrastructure), Layer 4 (`DEC-02`/`REQ-18`/`ACT-01` Production DB `BLOCKED`), and Layer 5 (Production Go-Live Sign-Off).

---

### `COR-BP-05` — Undefined `DR-01`–`DR-07` Identifiers (`database_and_data_architecture_assessment.md`)
- **Verified Observation:** `functional_requirements_specification.md` (`FR-EMP-07`) explicitly depends on **`DR-01`**, and `master_system_requirements.md` §3 lists `DR: 12`, yet `database_and_data_architecture_assessment.md` §1–§2 leaves the existing 11 models & integrity controls unnumbered and only labels proposed changes `DR-08`–`DR-12`.
- **Required Correction (`v1.1`):** Assign explicit `DR-01`–`DR-07` identifiers cleanly in `database_and_data_architecture_assessment.md` §1–§2 (e.g., `DR-01` Non-Destructive Retention/Archival, `DR-02` Identity & HR Master Ownership, `DR-03` Hierarchy & `ancestors[]` Consistency, `DR-04` Immutable `EmploymentAssignment` History, `DR-05` Immutable `AuditLog` & PII Stripping, `DR-06` Dual-Version `schemaVersion` & Partial Unique Index Isolation, `DR-07` Production `autoIndex: false` & Optimistic Concurrency).
- **Verification Check:** All 12 `DR-01`–`DR-12` IDs resolve cleanly in ID scan.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Added `§2.1 Verified Existing Data Requirements Inventory (DR-01–DR-07)` inside `database_and_data_architecture_assessment.md`, preserving `DR-08`–`DR-12` intact and aligning `FR-EMP-07` (`DR-01`) cleanly (`12` unique `DR` definitions verified).

---

### `COR-BP-06` — Deployment-Runtime Clarification on `NFR-PRF-04` & `NFR-AVL-01` (`non_functional_requirements_specification.md`)
- **Verified Observation:** `NFR-PRF-04` specifies `<= 10s` cycle launch for up to `5,000` staff, which exceeds standard Hobby/default serverless HTTP execution timeouts (`10s` on some edge/serverless hosts unless deployed on long-running Node or queued batch worker), and `NFR-AVL-01` assumes agreed `99.5%` SLA monitoring logs.
- **Required Correction (`v1.1`):** Annotate `NFR-PRF-04` explicitly with batch-size chunking / async worker recommendation for serverless targets above `1,000` staff, and tie `NFR-AVL-01` monitoring explicitly to `/api/health` (`FR-ADM-04`).
- **Resolution Evidence (`v1.1` — 2026-12-15):** Updated `non_functional_requirements_specification.md` `§4.2 Notice`, `NFR-PRF-04` (explicitly distinguishing serverless `10s–15s` timeout async batch chunking vs dedicated Node LTS capacity while keeping numbers tagged `TECHNICAL RECOMMENDATION`, not SLAs), and `NFR-AVL-01` (`/api/health` linkage).

---

### `COR-BP-07` — Minor Reference Scope Note on `REQ-18` (`master_system_requirements.md`)
- **Verified Observation:** `master_system_requirements.md` `L20` summarizes ASTU HR Policies as `REQ-01`–`REQ-17`, while `phase04a_owner_decision_register.md` lists `REQ-01`–`REQ-18` where `REQ-18` is the legacy MongoDB disposition (`DEC-02`).
- **Required Correction (`v1.1`):** Clarify `ASTU HR Policies (REQ-01–REQ-17)` alongside `REQ-18 / DEC-02 (Legacy MongoDB Atlas Disposition)` for zero ambiguity.
- **Resolution Evidence (`v1.1` — 2026-12-15):** Updated `master_system_requirements.md` §1 (`DEC-02 / REQ-18`), `database_and_data_architecture_assessment.md` (`DR-06`), `implementation_dependency_roadmap.md` (§1 & §3), and `risks_assumptions_and_open_decisions.md` (§4) keeping Atlas inspection, backup restore drill, and production modifications explicitly `BLOCKED` & `NOT AUTHORIZED`.
