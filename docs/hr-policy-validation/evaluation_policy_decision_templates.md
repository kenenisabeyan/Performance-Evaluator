# ASTU-EPMS — Evaluation Policy Decision Templates & Pilot Readiness Prerequisites

**Document ID:** `ASTU-EPMS-HRV-09`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Baseline Reference:** Branch `main` — commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Policy Rule:** **Zero institutional rules, numbers, categories, weights, bands, or pilot cohorts are pre-populated or approved here.** All `[ ]` fields await signed ASTU institutional confirmation backed by evidence (`EVD-DOC-*`).

---

## A. Employee & Organizational Classification Template (`REQ-01`, `REQ-12`, `REQ-13`)
- **Official Staff Categories Recognized (`EVD-DOC-01`):** `[List official ASTU tracks — e.g., Academic / Admin / Technical / Leadership, plus rank/grade distinctions]`  
  *(Current system enums in `lib/validation.js`: `academic`, `administrative`, `technical`, `management`, `other`; employment types: `full_time`, `part_time`, `contract`, `temporary`.)*
- **Department & Team Mapping:** `[Define how colleges/schools/directorates/offices/teams assign managers vs team leaders]`
- **Supervisory Relationship Rule:** `[Define immediate supervisor vs unit manager authority]`
- **Eligibility, Probation & Transfers:**
  - Minimum active tenure (`minTenureDays`): `[Pending number of days]`
  - Probation cycle schedule & template separation: `[Pending]`
  - Mid-cycle unit transfer rule (evaluate in old unit / new unit / split / override): `[Pending]`
  - Leave statuses excluded from cycle (`on_leave`, `suspended`, etc.): `[Pending]`

---

## B. Evaluation Components Participation Template (`REQ-03`, `REQ-05`)

| Component Type | Implemented in Software? | Authorized by ASTU HR? (`Yes / No`) | Eligible Staff Group(s) | Exact Weight (`%`) |
|---|---|---|---|---|
| **Self-Evaluation (`self`)** | **Yes** (v2 draft, submit, blind option) | `[Pending]` | `[Pending]` | `[Pending]` |
| **Supervisor Evaluation (`supervisor`)** | **Yes** (v2 score, review, comments) | `[Pending]` | `[Pending]` | `[Pending]` |
| **Team-Leader Evaluation** | **Yes** (delegated `team-leader` / unit manager scope via `supervisor` / `approvalSteps`) | `[Pending]` | `[Pending]` | `[Pending]` |
| **Peer Evaluation (`peer`)** | **Yes** (explicit `raters[]`, anonymous masking) | `[Pending]` | `[Pending]` | `[Pending]` |
| **Committee Review (`committee`)** | **Schema Supported** (`EvaluationTemplate.components` enum + `approvalSteps`) | `[Pending]` | `[Pending]` | `[Pending]` |
| **Student Course Evaluation (`external_import`)** | **Locked Disabled (`DEC-08` — `422`)** | **`BLOCKED / PENDING DEC-08`** | `[Pending — Section F]` | `[Pending]` |

---

## C. Scoring, Weighting & Normalization Decision Template (`REQ-03`, `REQ-04`, `REQ-05`, `REQ-08`, `REQ-17`)

> **Important Notice:** No numerical weights, cutoffs, or thresholds are recommended or approved here. Any numbers shown in parentheses are strictly **illustrative formatting examples**, not ASTU institutional policy.

1. **Component Weight Totals (`REQ-03`):** Active component weights per template must sum strictly to **`100%`**.  
   - Missing-component rule (`missingComponentPolicy`): `[ ] fail_completeness` | `[ ] renormalize` | `[ ] zero_fill`
2. **Criterion Structure & Custom Goals (`REQ-05`):**  
   - Attach official criteria/competency table & sub-weights (`sections[].criteria[]`): `[Pending EVD-DOC-03]`
   - Custom employee-proposed goals permitted (`allowCustomGoals`): `[ ] Yes (Max weight %: [Pending])` | `[ ] No`
3. **Rating Scale & Normalization (`REQ-04` / `DEC-06`):**  
   - Numeric scale bounds (`min` to `max`, `step`) & descriptive anchor labels: `[Pending EVD-DOC-04]`
   - Normalization mode onto `0–100%`:
     - `[ ] proportional_max` *(Illustrative example only, not approved: on 1–5 scale, 1 = 20%)*
     - `[ ] zero_anchored_range` *(Illustrative example only, not approved: on 1–5 scale, 1 = 0%)*
     - `[ ] percentage` *(direct 0–100 entry)*
   - Decimal rounding (`roundingPrecision`, `0`–`4` decimals): `[Pending]`
4. **Qualitative Performance Bands (`REQ-04` / `DEC-07` — Currently Unconfigured `[]`):**
   | Band Code | Official Band Label | Inclusive Min Score (`0–100`) | Max Score (`0–100`) |
   |---|---|---|---|
   | `[BAND_1]` | `[Pending Official Label]` | `[Pending]` | `[Pending]` |
5. **Minimum Participation & Statistical Thresholds (`REQ-08`, `REQ-17`):**  
   - Minimum / maximum peer raters (`minRaters` / `maxRaters`): `[Pending]`
   - Minimum completed peers before aggregate peer display (`minPeersForAggregate`): `[Pending numeric cutoff]`
   - Minimum unit headcount before aggregated analytics display (`minGroupSizeForStats`): `[Pending numeric cutoff]`

---

## D. Approval, Finalization, Visibility & Appeals Template (`REQ-07`, `REQ-09`, `REQ-11`)
- **Authorized Evaluators & Rater Assignment Authority:** `[Pending]`
- **Pre-Approval Revision Loops (`revision_requested`):** Max cycles / response days: `[Pending]`
- **Multi-Step Sequential Approval Chain (`approvalChainTemplate` — Strictly Within `DEC-01` 3 Auth Roles):**  
  `Step 1: [Pending: supervisor / unit_manager / parent_unit_manager / committee / hr_admin]` -> `Step 2: [Pending]` -> ...
- **Finalization Authority (`/finalize`):** `[Pending authorized role / HR admin rule]`
- **Result Visibility & Blinding (`visibilityPolicy`):**
  - Hide self-eval from supervisor until submitted (`blindSupervisorUntilSelfSubmitted`): `[ ] Yes (system default)` | `[ ] No`
  - Peer evaluator identity mode (`peerAnonymity`): `[ ] anonymous (default)` | `[ ] supervisor_visible` | `[ ] open`
  - Release details to evaluatee (`releaseDetailsToEvaluateeOn`): `[ ] finalized (default)` | `[ ] approved`
  - Mandatory employee acknowledgment (`/acknowledge`): `[ ] Yes` | `[ ] No`
- **Appeals (`appealConfig` — Locked Disabled `DEC-09`):**  
  - Formal appeals permitted (`enabled`): `[ ] No` | `[ ] Yes` -> Window days: `[Pending]` | Adjudicator rule: `[Pending]` | Grounds: `[Pending]`

---

## E. Institutional Documents, Transcripts & Retention Template (`REQ-14`, `REQ-15`, `REQ-16`)
- **Official Printed Transcript Letterhead (`REQ-14`):** Attach approved university crest artwork, official address/contact footer replacing dev placeholder (`Pending REQ-14`), and signature line labels (`EVD-DOC-10`).
- **Report & UI Language Mandate (`REQ-14` / `L10N-01..04`):** PDF reports (`English + Amharic Ge'ez` active via Noto TTF); Web UI (`English` default — confirm whether `Amharic` / `Afaan Oromoo` UI chrome or dual Ethiopian Calendar display is mandatory for V1.0): `[Pending]`.
- **Notifications & Reminders (`REQ-15`):** System inbox only vs institutional email (`INT-02`), reminder days before close, overdue escalation recipient: `[Pending EVD-DOC-11]`.
- **Retention & Archival Schedule (`REQ-16`):** Statutory retention years for evaluations, evidence blobs (`retentionLockUntil`), quarantine blobs (`EVIDENCE_QUARANTINE_RETENTION`), appeals, and `AuditLog`: `[Pending Legal/HR EVD-DOC-12]`.

---

## F. Student Course Evaluation Governance Template (`REQ-06` / `DEC-08` — `BLOCKED / LOCKED DISABLED`)
> **Strict Rule:** Student course evaluation remains **disabled (`enableStudentEvaluation: false`)**. Zero student-facing endpoints or scoring weights may be enabled without written authorization below.
- **Policy Decision:** `[ ] Remains Disabled for V1.0` | `[ ] Authorized for Future Implementation`
- **Required Joint Authorizations:** Academic Vice President / Senate `[ ]`, Quality Assurance `[ ]`, Academic Registrar (`INT-06` data source) `[ ]`, Project Owner `[ ]`.

---

## 2. Controlled Campus Pilot Policy Readiness Prerequisites (Section 10)
*(No pilot cohort is selected and no pilot is authorized by this checklist. Every item below must carry written institutional confirmation prior to Stage P2/P3 pilot approval.)*

| # | Pilot Policy Prerequisite | Required Institutional Specification | Approval Authority | Status |
|---|---|---|---|---|
| 1 | **Authorized Pilot Organizational Unit** | Explicit named college/school/directorate(s) — never guessed by engineering | `SH-01`, `SH-02`, `SH-08` | `PENDING INSTITUTIONAL RESPONSE` |
| 2 | **Employee Eligibility** | Categories, employment types, active statuses, and probation/leave rules for pilot cohort (`REQ-01`, `REQ-12`, `REQ-13`) | `SH-01`, `SH-03` | `PENDING INSTITUTIONAL RESPONSE` |
| 3 | **Approved Evaluation Components** | Participating components & 100% weight table for pilot unit(s) (`REQ-03`, `DEC-08`) | `SH-01`, `SH-02` | `PENDING INSTITUTIONAL RESPONSE` |
| 4 | **Evaluation Period & Windows** | Start/end dates & component window deadlines (`REQ-02`, calendar format) | `SH-01`, `SH-02` | `PENDING INSTITUTIONAL RESPONSE` |
| 5 | **Authorized Evaluators** | Supervisor, unit manager, and peer selection/bounds (`REQ-07`, `REQ-08`) | `SH-01`, `SH-03`, `SH-04` | `PENDING INSTITUTIONAL RESPONSE` |
| 6 | **Approval Sequence** | Validated `approvalChainTemplate` steps & calibration authority (`REQ-07`) | `SH-01`, `SH-02` | `PENDING INSTITUTIONAL RESPONSE` |
| 7 | **Result Visibility** | Blinding, peer anonymity, release trigger, and small-group cutoffs (`REQ-08`, `REQ-09`, `REQ-17`) | `SH-01`, `SH-05`, `SH-06` | `PENDING INSTITUTIONAL RESPONSE` |
| 8 | **Appeals** | Disabled (`DEC-09`) or explicitly configured `windowDays` + adjudicator rule (`REQ-11`) | `SH-01`, `SH-06` | `PENDING INSTITUTIONAL RESPONSE` |
| 9 | **Data Access & Retention** | Who exports pilot reports/evidence & retention rules (`REQ-10`, `REQ-16`) | `SH-01`, `SH-06`, `SH-07` | `PENDING INSTITUTIONAL RESPONSE` |
| 10 | **Institutional Supervision** | Designated non-technical HR/Unit pilot monitors & escalation contacts | `SH-01`, `SH-03` | `PENDING INSTITUTIONAL RESPONSE` |
| 11 | **Written Owner & ASTU HR Authorization** | Signed Pilot Scope Authorization referencing closed Gates `G-01`–`G-12` (`G-13` entry) | `SH-01`, `SH-02`, `SH-08` | **`NOT AUTHORIZED`** |
