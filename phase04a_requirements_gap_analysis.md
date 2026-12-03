# Phase 04A — Institutional Requirements & Gap Analysis (ASTU-EPMS)

**Phase:** Phase 04A — Audit, Architecture Design & Correction Round (Read-Only)  
**Revision:** `v2.0` (Updated during Correction Round 2 for `DEC-01`–`DEC-09` & `COR-03` / `COR-05` alignment)  
**Purpose:** Document every institutional policy, evaluation rule, organizational distinction, and governance requirement that **cannot be inferred from source code** and must remain strictly **unconfigured** until confirmed by ASTU HR / Academic Affairs / ICT / Project Owners.

### Revision History
| Version | Date | Summary |
|---|---|---|
| `v1.0` | 2026-12-03 | Initial 18-area requirements & gap analysis (`REQ-01`–`REQ-18`). |
| `v2.0` | 2026-12-03 | Removed placeholder numeric defaults (`appealWindowDays: 10`, `minGroupSizeForStats: 3`) (`COR-03`), aligned `REQ-04`/`REQ-06`/`REQ-07`/`REQ-08`/`REQ-10`/`REQ-11`/`REQ-14`/`REQ-18` with `DEC-01`–`DEC-09`, and recorded Atlas DB inspection `BLOCKED` status (`COR-05`). |

> **Strict Rule:** Zero official ASTU HR policies or substitute defaults are invented. Unconfirmed policy fields remain `null` / `[]` / `disabled` until explicit institutional approval.

---

## 1. Summary Assessment: Can Implementation Proceed?

| Category | Readiness | Summary |
|---|---|---|
| **Core Policy-Agnostic Platform** (Cycles, Versioned Templates, Snapshots, Draft/Submit/Review Lifecycle, Private Evidence Adapter, Audit Logs, Hardened Legacy Reporting) | **Conditionally Ready (Owner Actions Required)** | Architecture fixes (`COR-01`–`COR-15`) complete; safe to implement Phase 04B **only** with zero invented policy defaults and zero modifications to existing DB records. |
| **Legacy DB Migration / Schema Backfill (`REQ-18`, `DEC-02`)** | **BLOCKED — Read-Only DB Inspection Not Performed** | MongoDB Atlas cluster rejected connection from this host IP (IP whitelist). Zero `schemaVersion` backfill may run until inspection, backup, dry-run, rollback test, and owner sign-off complete. |
| **ASTU Default Seed Templates, Weights, Scales, Bands, Approver Chains & Official Transcript Specimens** | **Blocked Pending ASTU HR Policy Sign-Off** | Platform supports configuring these via Admin UI once HR supplies official policies; production cycles requiring unconfigured settings cannot launch. |

---

## 2. Detailed ASTU Policy & Requirements Gap Matrix (`REQ-01`–`REQ-18`)

### REQ-01 — Official Staff Classifications & Template Mapping
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official ASTU staff categories requiring distinct appraisal frameworks (e.g., Academic vs. Technical vs. Administrative vs. Management vs. Contract/Probation) and mapping to `User.employeeCategory`, `academicRank`, `employmentType`.
- **Why It Matters:** Different staff groups have distinct evaluation components, criteria, evaluators, and cycles.
- **Current Knowledge in Repo:** `User.js` contains `employeeCategory` (`['academic', 'administrative', 'technical', 'management', 'other']`, marked `"pending ASTU HR confirmation"`), `employmentType`, and `academicRank`, unused by evaluations.
- **Proposed Handling:** Template applicability engine (`applicableCategories`, `applicableEmploymentTypes`, `applicableUnitTypes`) remains policy-driven with zero hardcoded ASTU category templates.
- **Required Evidence / Approval:** Written ASTU HR staff classification charter.

### REQ-02 — Evaluation Cycles, Frequency, and Timing Windows
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official cycle cadence per staff group (annual, biannual, semester, quarterly, probation), Ethiopian/Gregorian calendar rules, submission/review windows, and late-submission grace policy.
- **Current Knowledge in Repo:** Contradictory `"Half Year"` label in UI vs Jan 1–Dec 31 fabrication in `/api/self-evaluation/submit` vs un-cycled aggregation in `/api/employee/evaluation-results`.
- **Proposed Handling:** `EvaluationCycle` defines explicit configurable dates/windows and `allowLateWithOverride: false` by default.
- **Required Evidence / Approval:** Official ASTU HR & Academic Affairs calendar directive.

### REQ-03 — Evaluation Components & Category Weightings
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official evaluation components per group and percentage weights, plus behavior when a component is N/A (`fail_completeness`, `renormalize`, `zero_fill`).
- **Current Knowledge in Repo:** Conflicting hardcoded formulas (`70/15/15`, `70/5/15/10`, `70/10/5`) in existing code; `/api/employee/evaluation-results` notes `"pending ASTU HR confirmation"`.
- **Proposed Handling:** `EvaluationTemplate.components[]` stores arbitrary components & weights; all hardcoded weights removed.
- **Required Evidence / Approval:** Signed ASTU HR weighting matrix per staff group.

### REQ-04 — Rating Scales, Anchors, Normalization Mode & Overall Performance Bands
- **Status Classification:** **Owner-approved technical decision (`DEC-06`, `DEC-07`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official scale bounds, anchors, rounding precision, normalization strategy (`raw / max` vs `(raw - min) / (max - min)` vs `percentage`), and final grading band cutoffs/labels.
- **Current Knowledge in Repo:** Forms display `1..4`, schema validates `0..100`, `team-leader/board` hardcodes `>=80 Excellent, >=60 Good, else Average`.
- **Proposed Handling (`DEC-06`, `DEC-07`):** `scoringEngine` supports configurable `normalizationMode` and `roundingPrecision`. `performanceBands` remains **unconfigured (`[]`)** (`performanceBand: null`) until HR approves official thresholds; cycles requiring band classification cannot launch without configured bands.
- **Required Evidence / Approval:** Official ASTU HR scoring rubric & grading band table.

### REQ-05 — Official Evaluation Criteria & Behavioral Dimensions per Group
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Approved criteria libraries per staff group and whether supervisors/employees may define cycle-specific `customGoals[]` alongside fixed criteria.
- **Current Knowledge in Repo:** Ad-hoc manual `Task.evaluationCriteria` per employee.
- **Proposed Handling:** Support fixed template sections and optional `EvaluationAssignment.customGoals[]` (disabled unless enabled per template; must never be treated as official ASTU criteria automatically).
- **Required Evidence / Approval:** Approved ASTU criteria catalogs & custom-KPI policy.

### REQ-06 — Student Evaluation Integration (Academic Staff Only)
- **Status Classification:** **Owner-approved technical decision (`DEC-08`)** & **Requires further stakeholder clarification**
- **What ASTU Requirement Is Needed:** Whether student course evaluations are in-scope for EPMS, imported from Registrar/SIS, entered by QA, or out of scope.
- **Proposed Handling (`DEC-08`):** Support optional `external_import` (`student_import`) component definition in schema, **strictly disabled by default** until ASTU authorizes student evaluation integration.
- **Required Evidence / Approval:** Joint sign-off from ASTU Academic VP, Registrar, QA Directorate, and ICT.

### REQ-07 — Multi-Level Review, Calibration & Approval Hierarchy
- **Status Classification:** **Owner-approved technical decision (`DEC-01`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official review/calibration/approval chain across ASTU org tiers (`Team -> Department -> College/Directorate -> HR`) and employee acknowledgment step.
- **Proposed Handling (`DEC-01`):** Retain strictly the 3 authentication roles (`admin`, `team-leader`, `employee`). Support configurable `approvalChainTemplate` on templates + delegated server-side unit scope via `Department.manager`, `Department.ancestors`, `Team.leader`, `User.supervisor`, keeping `approvalChainTemplate` **unconfigured (`[]`)** until HR confirms the hierarchy.
- **Required Evidence / Approval:** ASTU HR approval-chain directive per `unitType` & staff category.

### REQ-08 — Peer Evaluation Eligibility, Pairing & Anonymity Rules
- **Status Classification:** **Owner-approved technical decision (`DEC-03`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Who can evaluate whom, pairing authority, min/max peer count, minimum disclosure threshold (`minPeersForAggregate`), anonymity vs open policy, and leader 360 rules.
- **Proposed Handling (`DEC-03`):** Default strictly to **anonymous peer review** (suppressing `evaluator`, timestamps, submission order, and peer evidence metadata from evaluatees). Keep `minPeersForAggregate` **unconfigured (`null`)** unless HR specifies a threshold (`COR-03`, `COR-07`).
- **Required Evidence / Approval:** ASTU HR peer-evaluation & anonymity directive.

### REQ-09 — Visibility, Timing of Release, and Confidentiality Rules
- **Status Classification:** **Owner-approved technical decision (`DEC-03`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Stage-by-stage visibility rules (evaluatee comment/breakdown access, supervisor blind review prior to self-submission).
- **Proposed Handling (`DEC-03`):** Release detailed results to evaluatee ONLY after authorized finalization (`releaseDetailsToEvaluateeOn: 'finalized'`); support configurable `blindSupervisorUntilSelfSubmitted` enforced server-side in API projections (`COR-08`).
- **Required Evidence / Approval:** ASTU HR confidentiality & release timing policy.

### REQ-10 — Evidence / Supporting Document Requirements
- **Status Classification:** **Owner-approved technical decision (`DEC-04`)** & **Requires further stakeholder clarification**
- **What ASTU Requirement Is Needed:** Evidence necessity triggers, permitted file formats, file/dossier size quotas, and production object-storage configuration.
- **Proposed Handling (`DEC-04`):** Provider-neutral `EvidenceStorageProvider` (private persistent production object storage; local private storage outside `public/` for dev only), magic-byte + SHA-256 verification, and authorization prior to streaming.
- **Required Evidence / Approval:** ASTU HR + ICT confirmation of object storage environment, allowed MIME types, and quotas.

### REQ-11 — Revision, Dispute, Appeal & Re-evaluation Workflow
- **Status Classification:** **Owner-approved technical decision (`DEC-09`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Pre-approval revision loops, post-finalization appeal eligibility window (`windowDays`), appeal grounds, and adjudicating authority.
- **Proposed Handling (`DEC-09`, `COR-03`):** Configurable `appealConfig` (`enabled: false`, `windowDays: null`, `adjudicatorRule: null` by default — **zero invented deadlines or authorities**). Immutable original score snapshots preserved beside appeal amendment records.
- **Required Evidence / Approval:** Official ASTU HR grievance/appeal directive.

### REQ-12 — Handling Mid-Cycle Organizational Transfers, Leaves, Probation & Role Changes
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Pro-rata split vs. primary-unit cutoff rule on transfers, minimum active service days (`minTenureDays`), and exemptions for `on_leave` / `suspended` staff.
- **Proposed Handling:** Capture `orgSnapshot` from `EmploymentAssignment` at cycle launch + support audited admin `override` actions.
- **Required Evidence / Approval:** ASTU HR transfer & leave appraisal directive.

### REQ-13 — Probationary, Contract, and Special Evaluation Rules
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Special cycles, templates, or pass/confirmation thresholds for probationary/contract/temporary staff (`User.employmentType`).
- **Proposed Handling:** Supported via `cycleType: 'probation'` and `applicableEmploymentTypes` filtering (`minTenureDays: null` until confirmed).
- **Required Evidence / Approval:** ASTU HR probation & contract policy.

### REQ-14 — Official Appraisal Transcript / PDF Format & Signatures
- **Status Classification:** **Owner-approved technical decision (`DEC-05`)** & **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Official ASTU letterhead, verified contact info (replacing fake `+234890 747` / `example@astu.edu.et`), bilingual Amharic/English requirements, and digital signature/acknowledgment blocks.
- **Proposed Handling (`DEC-05`):** Server-side PDF renderer (`pdfkit` with embedded Noto Sans + Noto Sans Ethiopic TTF evaluated in `target_architecture.md`), implemented in Phase 04E after HR specimen sign-off.
- **Required Evidence / Approval:** Official ASTU HR transcript specimen & communications approval.

### REQ-15 — Notifications, Reminders & Escalation Channels
- **Status Classification:** **Requires further stakeholder clarification**
- **What ASTU Requirement Is Needed:** Availability of institutional SMTP vs in-app inbox only, plus reminder/escalation cadence.
- **Proposed Handling:** Action-inbox notification interface with optional `nodemailer` SMTP adapter disabled by default.
- **Required Evidence / Approval:** ASTU ICT SMTP readiness confirmation & HR reminder rules.

### REQ-16 — Data Retention, Archiving & Historical Amendment Rules
- **Status Classification:** **Requires official ASTU HR policy**
- **What ASTU Requirement Is Needed:** Statutory retention period for appraisal records and evidence files, archival transitions, and extraordinary closed-cycle amendment governance.
- **Proposed Handling:** Append-only `AuditLog`, soft-delete prohibition on finalized/closed records, non-destructive retention schema.
- **Required Evidence / Approval:** ASTU HR / Legal / Records Management retention directive.

### REQ-17 — HR Calibration, Completion SLAs & Executive Analytics Requirements
- **Status Classification:** **Requires further stakeholder clarification**
- **What ASTU Requirement Is Needed:** Official KPI definitions, calibration procedures, and minimum unit size threshold (`minGroupSizeForStats`) before showing unit averages.
- **Proposed Handling:** Configurable `minGroupSizeForStats` kept **`null` (unconfigured)** (`COR-03`) until HR/QA confirms statistical disclosure threshold; completion funnels decoupled from official scores.
- **Required Evidence / Approval:** ASTU HR & Quality Assurance KPI + disclosure threshold sign-off.

### REQ-18 — Legacy Data Disposition (Pre-Phase 04 Records)
- **Status Classification:** **Owner-approved technical decision (`DEC-02`)**
- **What ASTU Requirement Is Needed:** Disposition of existing `Evaluation` and `Task` records after mandatory read-only inspection (currently `BLOCKED — READ-ONLY DATABASE INSPECTION NOT PERFORMED` due to Atlas IP whitelist).
- **Proposed Handling (`DEC-02`, `COR-05`):** Preserve all existing records untouched; partition Phase 04 queries strictly via `{ schemaVersion: 2 }` vs `{ schemaVersion: { $ne: 2 } }`; execute **zero** `schemaVersion` writes/backfills until inspection, counts, status distribution, representative samples, backup verification, dry-run, rollback test, and Owner sign-off are complete.
- **Required Evidence / Approval:** Atlas read-only DB inspection + backup verification + Owner sign-off.
