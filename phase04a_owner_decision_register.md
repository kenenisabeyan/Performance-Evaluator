# Phase 04A — Owner Decision & HR Policy Register (ASTU-EPMS)

**Phase:** Phase 04A — Architecture Review & Correction Round 2 (Read-Only)  
**Revision:** `v2.0` (Updated with DB Inspection Blocked Disclosure & Deployment Confirmations)  
**Purpose:** Maintain the single authoritative record of all 9 Owner Architectural Baselines (`DEC-01`–`DEC-09`), operational/deployment confirmations required prior to Phases 04B/04D/04E, and all 18 Institutional HR Policy Requirements (`REQ-01`–`REQ-18`).

---

## 1. Owner-Approved Architectural Baselines (`DEC-01`–`DEC-09`)

| Decision ID | Topic | Owner Baseline Directive | Verification in `v2.0` Architecture |
|---|---|---|---|
| **DEC-01** | **Governance Roles** | Keep strictly 3 authentication roles (`admin`, `team-leader`, `employee`). Do NOT add `dean`, `department-head`, or `hr-admin`. | Verified (`COR-04`): 3 auth roles preserved; delegated `Department.manager` / `Team.leader` / `supervisor` resolved server-side in `assertEvaluationScope()` with unified `/evaluations/**` UI routing. |
| **DEC-02** | **Legacy Evaluation Records** | Preserve all existing `Evaluation` records. Never classify as test data without evidence. Require counts, status distribution, representative inspection, backup, dry-run, and rollback before backfill. **Do not apply `schemaVersion` yet.** | Verified (`COR-05`): Zero DB writes performed. Layered read-only probe showed DNS/SRV/TXT/A succeeded on `cluster0.8imbnbu.mongodb.net`, whereas TCP/TLS port `27017` timed out (`ETIMEDOUT`) across all 3 shard hosts (`MongoServerSelectionError`, `ReplicaSetNoPrimary`); status remains **`BLOCKED — READ-ONLY DATABASE INSPECTION NOT PERFORMED`**, and backup restoration is **UNVERIFIED**. Queries partitioned safely (`2` vs `$ne: 2`). |
| **DEC-03** | **Peer-Review Privacy** | Default to anonymous peer review (subject to ASTU HR policy). Distinguish anonymity from confidentiality and document disclosure limits. Release results only after authorized finalization. | Verified (`COR-07`, `COR-08`): Full section in `target_architecture.md` §7.3; peer evaluator IDs, timestamps, ordering, and peer evidence metadata stripped for evaluatees; unapproved/draft scores hidden. |
| **DEC-04** | **Evidence Storage** | Private persistent storage—never publicly accessible URLs (`public/`). Support production object storage; local dev storage only if strictly access-controlled. | Verified (`COR-13`): `EvidenceStorageProvider` comparing `ObjectStorageAdapter` (S3-compatible private bucket) vs `LocalPrivateStorageAdapter` (`storage/uploads/evidence/`). Authenticated streaming via `GET /api/evaluation-evidence/[id]`. |
| **DEC-05** | **PDF Generation** | Server-side PDF evaluated on maintainability, security, deployment compatibility, tables, and multilingual (Amharic/Ethiopic) text. Do NOT install during 04A. | Verified (`COR-14`): Evaluated `pdfkit` + Noto Sans Ethiopic vs `jspdf` vs Chromium; recommended `pdfkit + Noto Sans Ethiopic TTF` for Phase 04E with automated UTF-8 Amharic/table test plan. |
| **DEC-06** | **Scoring Normalization** | Do not hardcode normalization. Support configurable normalization per template (`raw / max`, `(raw - min) / (max - min)`, `percentage`). | Verified (`COR-12`): Template & component-level `normalizationMode` configurable in `scoringEngine.js`. |
| **DEC-07** | **Grading Bands** | Do not invent ASTU grading bands/classifications. Configurable, kept unconfigured until HR approval. | Verified (`COR-03`): `performanceBands` defaults `[]`; template publish allows `[]`; `scoringEngine` returns `performanceBand: null`; cycle launch blocks if `requirePerformanceBands` enabled with empty bands. |
| **DEC-08** | **Student Evaluation** | Support as optional component source, disabled until ASTU authorizes student evaluation. | Verified: `enableStudentEvaluation` & `external_import` disabled by default (`false`); rejected on cycle enablement until authorized. |
| **DEC-09** | **Appeals** | Configurable appeal workflow support without inventing windows, deadlines, or authority. | Verified (`COR-03`): `appealConfig: { enabled: false, windowDays: null, adjudicatorRule: null }` defaults; zero invented `10`-day window. |

---

## 2. Operational & Owner Action Items Outstanding

| Action ID | Gate Timing | Owner / Stakeholder Action Needed | Blocking Impact |
|---|---|---|---|
| **ACT-01** | **Pre-Migration / Pre-04B Completion Gate** | Verify outbound TCP port `27017` network/firewall path, Atlas IP allowlist / cluster active state, and database credentials/authorization, plus verify Atlas/mongodump backup & restoration evidence so `DEC-02` inspection of `evaluations` and `tasks` can run cleanly. | Blocks executing any `schemaVersion` backfill (`COR-05`); backup restoration remains **UNVERIFIED**. Does not block greenfield `schemaVersion: 2` coding under non-destructive `{ $ne: 2 }` isolation. |
| **ACT-02** | **Before Phase 04D (Gate 2)** | Confirm production `EvidenceStorageProvider` infrastructure (S3-compatible bucket endpoint/provider vs managed persistent volume) & file size/MIME limits (`REQ-10`). | Blocks Phase 04D `ObjectStorageAdapter` deployment config. |
| **ACT-03** | **Before Phase 04E (Gate 3)** | Approve Phase 04E dependency addition (`pdfkit` + Noto Sans / Noto Sans Ethiopic TTF font bundle) and supply official ASTU HR printed transcript letterhead, contact details, and bilingual requirements (`REQ-14`). | Blocks Phase 04E official PDF transcript layout & install. |
| **ACT-04** | **Before Production Cycle Launch (`REQ-01`–`REQ-17`)** | Obtain official written ASTU HR / Academic Affairs / ICT policy sign-offs listed in Section 3 below. | Cycles relying on unconfigured policies (`performanceBands`, `appealConfig`, `approvalChainTemplate`, `student_import`) are cleanly blocked from launch (`422`). |

---

## 3. Institutional HR Policy & Requirements Decision Register (`REQ-01`–`REQ-18`)

| Requirement | Description | Current Status | Proposed Technical Handling | Required Evidence / Approval |
|---|---|---|---|---|
| **REQ-01** | Official ASTU staff classifications (`academic`, `administrative`, `technical`, `management`, ranks) & template mapping | **Requires official ASTU HR policy** | Generic `EvaluationTemplate` applicability rules reusing `User.employeeCategory`, `employmentType`, `academicRank`; zero hardcoded categories. | Written ASTU HR staff classification charter. |
| **REQ-02** | Evaluation cycles, cadence (annual, biannual, semester, probation), calendar & windows | **Requires official ASTU HR policy** | `EvaluationCycle` arbitrary date/window configuration; no hardcoded calendar year or half-year. | Official ASTU HR & Academic Calendar directive. |
| **REQ-03** | Evaluation components & category weightings | **Requires official ASTU HR policy** | `EvaluationTemplate.components[]` configurable weights summing to `100` + `missingComponentPolicy`; hardcoded `70/15/15`, `70/5/15/10`, `70/10/5` removed. | Signed ASTU HR weighting matrix per staff category. |
| **REQ-04** | Rating scales, anchors, normalization mode (`raw/max` vs `(raw-min)/(max-min)`), rounding, and grading bands | **Owner-approved technical decision** (`DEC-06`, `DEC-07`) & **Requires official ASTU HR policy** | Configurable `normalizationMode` & `roundingPrecision`; `performanceBands: []` unconfigured (`performanceBand: null`) until approved. | Official ASTU HR rubric, normalization rule & grading band table. |
| **REQ-05** | Official criteria catalogs & custom goal-setting rules | **Requires official ASTU HR policy** | Fixed template sections + optional `EvaluationAssignment.customGoals[]` (`allowCustomGoals` disabled unless template opts in). | Approved ASTU criteria catalogs & custom-KPI policy. |
| **REQ-06** | Student course evaluation inclusion | **Owner-approved technical decision** (`DEC-08`) & **Requires further stakeholder clarification** | Optional `external_import` (`student_import`) component kept **disabled** until ASTU Academic VP / Registrar / QA authorize scope. | Joint Academic VP, Registrar, QA & ICT sign-off. |
| **REQ-07** | Multi-level review, calibration & approval hierarchy across units | **Owner-approved technical decision** (`DEC-01`) & **Requires official ASTU HR policy** | Retain 3 auth roles (`admin`, `team-leader`, `employee`); delegated unit scope via `Department.manager`/`ancestors`/`Team.leader`/`supervisor`; `approvalChainTemplate` unconfigured (`[]`) until HR defines chain. | Official ASTU HR approval hierarchy directive per `unitType` & staff group. |
| **REQ-08** | Peer eligibility, pairing, min/max raters, upward feedback & peer anonymity threshold | **Owner-approved technical decision** (`DEC-03`) & **Requires official ASTU HR policy** | Default strictly anonymous peer review; explicit `raters[]`; peer breakdown suppressed below threshold if configured (`minPeersForAggregate: null` until HR confirms `N`). | Official ASTU HR peer-evaluation & anonymity directive. |
| **REQ-09** | Visibility & release timing (`blindSupervisorUntilSelfSubmitted`, comments) | **Owner-approved technical decision** (`DEC-03`) & **Requires official ASTU HR policy** | Default release only on `finalized` + `blindSupervisorUntilSelfSubmitted: true` enforced in API projections. | Official ASTU HR confidentiality & release policy. |
| **REQ-10** | Evidence attachment rules, file types, size quotas & persistent storage target | **Owner-approved technical decision** (`DEC-04`) & **Requires further stakeholder clarification** | Provider-neutral `EvidenceStorageProvider` (`ObjectStorageAdapter` prod / restricted local dev); magic-byte & SHA-256 checks; private `/api/evaluation-evidence/[id]` streaming. | ASTU HR + ICT confirmation on S3/object storage, allowed MIME types & quotas. |
| **REQ-11** | Revision loops, appeal window, adjudicating authority & amendment rules | **Owner-approved technical decision** (`DEC-09`) & **Requires official ASTU HR policy** | `revision_requested` pre-approval loop + `appealConfig` (`enabled: false`, `windowDays: null`, `adjudicatorRule: null`) unconfigured until HR confirms rules; original scores preserved. | Official ASTU HR grievance/appeal directive. |
| **REQ-12** | Mid-cycle transfers, leaves (`on_leave`, `suspended`) & minimum tenure eligibility | **Requires official ASTU HR policy** | Point-in-time `orgSnapshot` from `EmploymentAssignment` + audited HR `/override` (`exempt`, `reassign_supervisor`). | ASTU HR transfer & leave appraisal directive. |
| **REQ-13** | Probationary, contract & temporary staff rules | **Requires official ASTU HR policy** | `cycleType: 'probation'` + `applicableEmploymentTypes` filtering (`minTenureDays: null` until confirmed). | ASTU HR probation & contract policy. |
| **REQ-14** | Official printed PDF transcript format, contact info, Amharic/bilingual text & signatures | **Owner-approved technical decision** (`DEC-05`) & **Requires official ASTU HR policy** | Phase 04E server-side `pdfkit` + Noto Sans Ethiopic TTF; configurable institutional header replacing placeholder `+234890 747` / `example@astu.edu.et`. | Official ASTU HR printed specimen & bilingual confirmation. |
| **REQ-15** | Notification channels & overdue escalation (`nodemailer` SMTP vs in-app inbox) | **Requires further stakeholder clarification** | In-app action inbox + optional SMTP adapter disabled until campus SMTP verified. | ASTU ICT SMTP confirmation & HR reminder rules. |
| **REQ-16** | Data retention duration, archival lock & extraordinary closed-cycle amendment rules | **Requires official ASTU HR policy** | Append-only `AuditLog`, soft-delete blocked on finalized/closed records, non-destructive retention schema. | ASTU HR / Legal / Records statutory retention directive. |
| **REQ-17** | Executive analytics KPIs & small-unit statistical anonymity threshold | **Requires further stakeholder clarification** | `minGroupSizeForStats: null` until HR/QA supplies numeric cutoff; unit completion funnels separated from score distributions. | ASTU HR & QA KPI + statistical disclosure cutoff sign-off. |
| **REQ-18** | Legacy `Evaluation` & `Task` data disposition in MongoDB | **Owner-approved technical decision** (`DEC-02`) | **`BLOCKED — READ-ONLY DATABASE INSPECTION NOT PERFORMED`** (DNS SRV/A ok; TCP/TLS `27017` `ETIMEDOUT` across all 3 shard hosts — egress firewall or Atlas network/cluster access block; auth & backup restoration **UNVERIFIED**). Zero `schemaVersion` backfill allowed until 8-step inspection/backup/dry-run/rollback gate completes. | Network/Atlas access verification + read-only inspection + tested backup restoration + Owner sign-off. |

---

## 4. Formal Phase Governance & Closure Log

| Date | Milestone / Control | Recorded Status | Formal Decision Notes |
|---|---|---|---|
| `2026-12-15` | **Phase 04C — Evaluation Management UI & Workspace** | **`APPROVED — CLOSED`** | Owner formally accepted Phase 04C based on `npm run lint` (PASS), `npm test` (`75/75` across 6 suites), `npm run build` (PASS, `75/75` static pages), isolated Chrome E2E (`14/14` hydrated scenarios + Desktop/Tablet/Mobile responsive & accessibility checks), silent-refresh regression fix, and all 5 updated Phase 04C reports. |
| `2026-12-15` | **Phase 04D — Execution, Evidence, Approvals & Appeals** | **`NOT AUTHORIZED — ON HOLD`** | Evaluation submission, review, multi-step approvals, finalization, appeals, and private binary evidence workflows remain strictly deferred pending separate Owner approval. |
| `2026-12-15` | **`DEC-02` (Production MongoDB Atlas)** | **`BLOCKED`** | Production MongoDB Atlas remains inaccessible & uninspected; zero connections allowed. |
| `2026-12-15` | **Production Database Changes** | **`NOT AUTHORIZED`** | No production migrations, backfills, record edits, or index synchronization authorized. |
| `2026-12-15` | **Official ASTU HR Policy Confirmation** | **`PENDING`** | Unconfirmed weights, grading bands, cycles, approval chains, staff classifications, appeal deadlines, and student evaluation rules remain unconfigured. |


