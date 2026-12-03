# Phase 04A — Existing-System Audit Report (ASTU-EPMS)

**Phase:** Phase 04A — Audit, Architecture Design & Correction Round (Read-Only)  
**Revision:** `v2.0` (Updated during Correction Round 2 for cross-document consistency)  
**System:** ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Target Module:** Enterprise Performance Evaluation Framework  
**Baseline:** Completed Phase 01 (Auth/Security), Phase 02 (Enterprise Data Architecture), Phase 03 (Employee & Organizational Management)

### Revision History
| Version | Date | Summary |
|---|---|---|
| `v1.0` | 2026-12-03 | Initial 17-point static & architectural audit (`AUD-01`–`AUD-17`). |
| `v2.0` | 2026-12-03 | Cross-checked against [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`withTransaction` already present), [lib/validation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/validation.js), and [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js); aligned `AUD-10`/`AUD-15` remediation timing with Phase 04B immediate hardening (`COR-06`) and `DEC-02` non-destructive inspection rules (`COR-05`). |

---

## 1. Executive Summary

An exhaustive static and architectural audit of the current evaluation, task, reporting, and role/scope subsystems in ASTU-EPMS reveals that **while Phase 01–03 security, user, organizational hierarchy, transaction helper (`withTransaction`), and audit foundations are strong**, the legacy evaluation and reporting implementation is an **uncoordinated prototype unsuitable for institutional use** across academic and non-academic staff at Adama Science and Technology University (ASTU).

Key systemic findings:
1. **Severe Data Corruption in Legacy Evaluation Submission:** Both `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` mis-map table row serial numbers (`no`) into criterion weights (`t.no ?? t.weight ?? 0`) and directly store 1–4 Likert rank values into a `0..100` `score` schema field, collapsing calculated scores (e.g., to `1–4` instead of `25–100`) and failing to store raw weights accurately.
2. **Contradictory Hardcoded Weights Across Backend and UI:** Four incompatible weighting models coexist simultaneously across the codebase (`70/15/15` in `/api/employee/evaluation-results`, `70/5/15/10` in employee result UI and `/report`, `70/10/5` across team-leader forms, and naive unweighted arithmetic means in `/api/reports/generate-pdf`).
3. **Missing Cycle, Template, and Snapshot Architecture:** Evaluations have no `EvaluationCycle`, `EvaluationTemplate`, template versioning, or immutable criteria/employee-category snapshot. Any retroactive weight change or organizational transfer (`User.team` / `User.department`) corrupts historical reporting and scoping.
4. **Workflow, Approval, and Separation-of-Duties Gaps:** There is no supervisor evaluation submission UI (`/team-leader/leader-taskform1` creates `Task` records, discarding entered scores); `/api/evaluations/[id]/approve` lets a team leader approve evaluations they themselves submitted and writes no `AuditLog`; approved evaluations lack schema-level immutability guards; and no duplicate-submission unique constraints exist.
5. **Confidentiality & Reporting Defects:** `GET /api/evaluations` and `POST /api/reports/generate-pdf` (`user_performance`) return `draft`, `submitted`, and `rejected` peer evaluations **with populated evaluator names/emails** directly to evaluatees (requiring **immediate Phase 04B security hardening**). `/api/admin/reports?type=performance` returns a placeholder message, `/api/reports/generate-pdf` returns JSON rather than a PDF binary, and `app/admin/reports/page.jsx` triggers a browser `alert(...)` on download.

---

## 2. Inventory of Audited Evaluation, Task, Report, and Foundation Files

| Layer | File | Primary Role in Current System |
|---|---|---|
| **Models** | [Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) | Stores individual `self`, `peer`, or `supervisor` evaluation scores & status (`schemaVersion` absent in current model) |
| | [Task.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Task.js) | Stores assigned evaluation tasks (`self_evaluation`, `peer_evaluation`, `other`) & criteria |
| | [User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) | Phase 02/03 employee master (`role`, `employeeCategory`, `employmentType`, `department`, `team`, `supervisor`, `academicRank`) |
| | [Department.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js) | Multi-level org units (`unitType`, `parentUnit`, `ancestors`, `manager`) |
| | [Team.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Team.js) | Team units (`department`, `leader`, `members`) |
| | [EmploymentAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js) | Immutable historical org/role/supervisor assignment records |
| | [AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) | Append-only audit log (`EVALUATION_CONFIG_CHANGED`, `Evaluation`, `Task` in enums; lacks new Phase 04 entity enums) |
| **Libraries & Security** | [mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) | Pooled Mongoose connection + `withTransaction(workFn)` (auto-fallback on standalone MongoDB code `20`) |
| | [authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) | `requireAuth`, `assertTeamScope`, `assertDepartmentScope` (exact equality only), `assertSelfOrRoles` |
| | [validation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/validation.js) | `VALID_ROLES`, `VALID_EMPLOYEE_CATEGORIES`, `VALID_UNIT_TYPES`, `sanitizeString`, `isValidObjectId` |
| | [audit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/audit.js) | `recordAudit` and `getCorrelationId` |
| | [upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js) | Magic-byte verified profile image upload pattern |
| | [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) | Route-prefix JWT/session & role enforcement (`/admin`, `/team-leader`, `/employee`, `/api`) |
| **APIs** | [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) | Evaluation listing (`GET`) and creation (`POST`) |
| | [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js) | Evaluation `approved` / `rejected` transition |
| | [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js) | Legacy self-evaluation submission endpoint |
| | [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js) | Legacy peer-evaluation submission endpoint |
| | [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js) | Aggregates final evaluation scores for logged-in employee |
| | [app/api/tasks/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/tasks/route.js) | Task listing (`GET`) and task/criteria creation (`POST`) |
| | [app/api/employee/tasks/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/tasks/route.js) | Fetches pending/in-progress self-evaluation tasks for employee |
| | [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js) | Admin analytics reports (`overview`, `users`, `departments`, `performance`) |
| | [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js) | JSON report builder for `user_performance`, `team_performance`, `department_performance` |
| | [app/api/team/overview-stats/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/overview-stats/route.js) | Team leader overview counters |
| | [app/api/team/calendar/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/calendar/route.js) | Team task & evaluation calendar feed |
| | [app/api/team/members/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/members/route.js) | Active team member lookup |
| | [app/api/roles/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/roles/route.js) | Predefined role inspection & stub permission endpoint |
| **Frontend Pages & Components** | [app/employee/employee-dashboard/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-dashboard/page.jsx) | Employee evaluation hub |
| | [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx) | Employee self-evaluation submission UI |
| | [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx) | Employee peer-evaluation submission UI |
| | [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx) | Employee result card & client-side `jsPDF`/`html2canvas` export |
| | [app/team-leader/dashboard/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/dashboard/page.jsx) | Team leader task/evaluation navigation hub |
| | [app/team-leader/leader-taskform1/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/leader-taskform1/page.jsx) | Wraps `AdminEvaluationForm` (70% leader tasks) |
| | [app/team-leader/leader-taskform2/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/leader-taskform2/page.jsx) | Wraps `AdminEvaluationBehavioral` (10% peer tasks) |
| | [app/team-leader/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-evaluation/page.jsx) | Wraps `PeerSelectionTable` |
| | [app/team-leader/self-evaluationform/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/self-evaluationform/page.jsx) | Wraps ` SelfEvaluationForm.jsx` |
| | [app/team-leader/peer-and-self-report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx) | Team leader report view (broken empty fetch) |
| | [app/team-leader/overview/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/overview/page.jsx) | Team overview (links to non-existent `/employee/evaluations`) |
| | [app/team-leader/board/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/board/page.jsx) | Displays `submitted` evaluations board |
| | [app/team-leader/calendar/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/calendar/page.jsx) | Displays due-date calendar with external Google Calendar links |
| | [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx) | Admin report dashboard (`alert(...)` placeholder download) |
| | [app/admin/setting/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/setting/page.jsx) | Static role/permission matrix table |
| | [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx) | Shared dark-mode report view fetching `/api/evaluations` |
| | [components/forms/AdminEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationForm.jsx) | Leader 70% task creator (discards entered ranks) |
| | [components/forms/AdminEvaluationBehavioral.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationBehavioral.jsx) | Peer 10% task creator (discards entered ranks) |
| | [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx) | Team leader peer form (`no` / `score` table) |
| | [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx) | Team leader self form (leading space in filename) |

---

## 3. Detailed Findings Register (17 Audit Dimensions)

### A. Data Models & Integrity

#### AUD-01 — `Evaluation` Model Missing Cycle, Template, Assignment, Snapshot, and Immutability Controls
- **Location:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js)
- **Current Behavior:** Schema tracks only `task`, `evaluator`, `evaluatee`, `evaluationType` (`self|peer|supervisor`), `evaluationPeriod` (`{ startDate, endDate }`), `criteria[]` (`criterion`, `weight` 0–100 default 10, `score` 0–100 `required: true`, `comment`, `evidence`), `overallScore`, narrative arrays, `status` (`draft|submitted|reviewed|approved|rejected`), `reviewedBy`, `reviewDate`, `reviewComments`, and `isActive`. `pre('save')` unconditionally runs `Math.round((totalScore / totalWeight) * 100)`.
- **Expected Behavior:** Enterprise evaluations require linkage to `cycle`, `template`/`templateVersion`, `evaluationAssignment`, an **immutable snapshot** of template criteria/weights/scale and the evaluatee's point-in-time organizational context (`orgSnapshot`), evidence attachment metadata, duplicate-prevention unique keys, version-scoped `pre('save')` math (`schemaVersion: 2` bypasses legacy rounding), and strict immutability guards once `approved` / `finalized`.
- **Impact:** Changing criteria, weights, templates, or transferring an employee between departments alters or mis-attributes historical evaluations; legacy `pre('save')` + `criteria[].score` `required` validator would corrupt or block `v2` drafts and decimal rounding precision.
- **Recommended Fix:** Preserve existing `v1` documents and legacy behavior under `{ schemaVersion: { $ne: 2 } }`; add `v2` reference/snapshot fields, `lockVersion`, `superseded`, conditional draft validation, version-aware hooks, and immutability pre-hooks once `approved`/`finalized`.

#### AUD-02 — Dual Weight/Score Storage Model (`Evaluation` vs `Task`) and Ambiguous Semantic Role of `Task`
- **Location:** [models/Task.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Task.js), [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js)
- **Current Behavior:** `Task` is simultaneously used as: (1) an assigned work task (`category: 'other'`, `maxScore: 70`), (2) a self-evaluation prompt container (`category: 'self_evaluation'`), and (3) a peer-evaluation criteria template container (`category: 'peer_evaluation'`, attached to an evaluatee's `assignedTo` and queried by teammates). Both `Task` and `Evaluation` implement identical weighted `pre('save')` / virtual calculations.
- **Expected Behavior:** Evaluation criteria, weights, and rating scales belong in versioned `EvaluationTemplate` definitions; assigned evaluator-to-evaluatee pairs and cycle goals belong in `EvaluationAssignment`; optional work goals/deliverables can remain in `Task` linked as evidence/context without owning official appraisal criteria.
- **Impact:** Admins cannot configure university-wide templates per employee category (`academic`, `administrative`, `technical`, `management`); team leaders must manually re-type criteria per employee on every task creation.
- **Recommended Fix:** Separate `EvaluationTemplate` + `EvaluationAssignment` from `Task` while supporting optional `Task` linkage during coexistence.

---

### B. Scoring Logic, Scales, and Hardcoded Weights

#### AUD-03 — Data Corruption Bug: `no` (Row Serial Number) Written Into Criterion `weight`, and `rank` (1–4) Written Directly Into `score` (0–100)
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js), [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L92-L107)
- **Current Behavior:**
  - `/api/self-evaluation/submit` builds criteria using `weight: Number(t.no ?? t.weight ?? 0)` and `score: Number(t.score ?? t.rank ?? 0)`. When submitted from [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx), `t.no` is undefined so `weight` uses `t.weight`, **but `t.score` is undefined so `score` uses `t.rank` (1–4)**! `Evaluation.pre('save')` treats `score` as `0..100`, storing an `overallScore` of `1–4` instead of `25–100`.
  - When submitted from [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx) or [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx), the form literally submits `no` (a row serial number `1, 2, 3...`), which the backend writes into `criterion.weight`!
  - `/api/peer-evaluation/submit` also saves `score: Number(t.rank ?? 0)` when `tasks[0].task === undefined` (from [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx)), again corrupting `0..100` `overallScore` down to `1–4`.
- **Expected Behavior:** UI must only submit criterion key and raw rating (`rawRating`) on the configured scale; the centralized backend `scoringEngine` must validate scale bounds, apply template normalization, look up authoritative weights from the frozen template/goal snapshot, and store reproducible raw + normalized results.
- **Impact:** **Critical data integrity defect.** Existing `Evaluation` records created via self/peer UI flows may contain `1–4` values in `0..100` fields and serial numbers in `weight`, requiring pre-migration inspection (`DEC-02`) and strict isolation from Phase 04 (`schemaVersion: 2`) computations.
- **Recommended Fix:** Replace client-calculated and client-weighted submission logic with server-authoritative `scoringEngine` bound to `EvaluationTemplate` snapshots, and decommission legacy submit endpoints only after Phase 04D UI cutover.

#### AUD-04 — Contradictory Hardcoded Component Weights Across Backend & Frontend
- **Location:** [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L47-L48), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L152-L167), [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx#L38-L43), [components/forms/AdminEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationForm.jsx#L39-L70), [components/forms/AdminEvaluationBehavioral.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationBehavioral.jsx#L39-L70), [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx#L87), [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx#L70), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L61)
- **Current Behavior:** Different files display and calculate completely contradictory component weights:
  - `/api/employee/evaluation-results`: `supervisor * 0.7 + peer * 0.15 + self * 0.15` (and notes `"Preserving existing calculation formula pending ASTU HR confirmation"`).
  - `/employee/employee-result` UI labels: `Leader Mark (70%)`, `Self Mark (5%)`, `Peer Mark (15%)`, `Other Mark (10%)` (`70/5/15/10 = 100%`).
  - `/report` UI labels: `leaderMark70`, `selfMark5`, `leaderMark10`, `peerMark15`.
  - Team Leader task/eval forms: `AdminEvaluationForm` (`70%`, `0.7`), `AdminEvaluationBehavioral` (`10%`, `0.1` for peer!), `PeerSelectionTable` (`10%`), ` SelfEvaluationForm` (`5%`), while Employee `peer-evaluation` uses `* 0.15` (`15%`) and Employee `self-evaluation-form` applies no weight multiplier (`(rank * weight) / 4`).
- **Expected Behavior:** All component weights (Supervisor, Peer, Self, Behavioral, Student/Academic, Other — **exact values unconfirmed by ASTU HR**) must be defined exclusively per published `EvaluationTemplate` in MongoDB, returned dynamically in result payloads, and rendered cleanly by the UI from API metadata.
- **Impact:** Employees see labels claiming `Self Mark (5%)` next to numbers computed at `15%`, and team-leader forms assume `10%` peer weight while employee forms assume `15%`.
- **Recommended Fix:** Eliminate all hardcoded `0.7`, `0.15`, `0.10`, `0.05` multipliers and static labels; drive UI labels and backend calculations solely from `EvaluationTemplate` + `Evaluation.configSnapshot`.

#### AUD-05 — Missing Server-Side Scoring Validation & Client-Side Formula Leakage
- **Location:** [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx#L69), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L61), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L94-L98)
- **Current Behavior:** Frontend pages compute `total` and `totalRank` and transmit them, while `/api/reports/generate-pdf` computes `averageScore` as a flat unweighted average of all `Evaluation.overallScore` records regardless of `evaluationType` or `status`. Additionally, `Evaluation.js` allows criterion weights that do not sum to 100 (re-normalizing by `totalWeight`), silently tolerating partial/malformed weights.
- **Expected Behavior:** Server rejects incomplete criteria submissions, enforces criterion + custom goal weights summing to `100%`, validates raw rating bounds against the configured scale, and uses `scoringEngine` consistently across submission, results, and reports.
- **Impact:** Misleading average scores in department/team reports and acceptance of partial or unranked criteria.

---

### C. Cycle Management, Duplicate Prevention & Result Aggregation

#### AUD-06 — No `EvaluationCycle` Concept; Calendar-Year & Unbounded Cross-Time Aggregation
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L13-L17), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L115)
- **Current Behavior:**
  - `/api/self-evaluation/submit` fabricates `evaluationPeriod` as Jan 1–Dec 31 of `year`, whereas `employee-result/page.jsx` displays `"Evaluation Term: Half Year"`.
  - `/api/employee/evaluation-results` queries `Evaluation.find({ evaluatee: auth.user._id, status: { $in: ['submitted', 'reviewed', 'approved'] }, isActive: true })` **with zero cycle or date boundary** — averaging ALL historical evaluations from all years/semesters into a single score and stamping `new Date().getFullYear()`!
- **Expected Behavior:** Cycles must be explicit first-class records (`EvaluationCycle`) supporting configurable terms with explicit open/submission/review/close windows and eligibility rules. Result aggregation must ALWAYS be scoped to a specific `cycleId`.
- **Impact:** Employees evaluated in different terms have their scores blended together; historical appraisals contaminate current results.

#### AUD-07 — No Duplicate Submission Prevention on Self or Peer Evaluations
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js), [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js#L166-L177)
- **Current Behavior:** Only `POST /api/evaluations` checks for an existing evaluation, and ONLY `if (task)` is provided. `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` never link to a `task` or `cycle`, and perform **zero duplicate check**. Clicking submit twice or evaluating the same peer repeatedly inserts multiple unlimited `Evaluation` records, which `/api/employee/evaluation-results` then averages together (allowing peer score stuffing!).
- **Expected Behavior:** Enforce unique `(cycle, evaluationAssignment, evaluator, componentKey)` (`{ schemaVersion: 2, isActive: true, superseded: false }`) database unique partial index + optimistic locking (`lockVersion`) returning `409 Conflict` on duplicate submissions, while supporting idempotent `draft` upsert prior to `submit`.
- **Impact:** **High severity score-manipulation vulnerability.**

#### AUD-08 — Unapproved & Rejected Evaluations Included in Official Results and Reports
- **Location:** [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L15), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L71-L78)
- **Current Behavior:** `/api/employee/evaluation-results` explicitly includes `status: { $in: ['submitted', 'reviewed', 'approved'] }`, and `/api/reports/generate-pdf` queries `{ isActive: true }` across **all statuses** (including `draft` and `rejected`!).
- **Expected Behavior:** Official results and official appraisal transcripts/PDFs must only count `finalized` (or configured released `approved`/`finalized`) evaluations; evaluatees must never see `draft`, `submitted`, `under_review`, or `rejected` scores.
- **Impact:** Employees see unapproved/rejected scores as official performance scores.

---

### D. Workflow, Roles, Ownership, Privacy & Audit Logging

#### AUD-09 — Missing Supervisor Evaluation Submission Workflow in UI (`AdminEvaluationForm` Discards Scores)
- **Location:** [components/forms/AdminEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationForm.jsx#L33-L94), [components/forms/AdminEvaluationBehavioral.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationBehavioral.jsx#L33-L94), [app/team-leader/dashboard/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/dashboard/page.jsx)
- **Current Behavior:** Although `AdminEvaluationForm` and `AdminEvaluationBehavioral` display radio-button `Ranking (1–4)` inputs and calculate live `Total Rank` and `Total Score`, `handleSubmit` actually sends `POST /api/tasks` with ONLY `{ criterion, weight }`. All entered `rank` values are silently discarded, and no `Evaluation` document (`evaluationType: 'supervisor'`) is ever created from any team-leader UI page!
- **Expected Behavior:** Task/goal assignment and supervisor appraisal scoring must be distinct workflow actions, with dedicated supervisor evaluation forms persisting draft and submitted `Evaluation` records via API.
- **Impact:** Team leaders believe they evaluated an employee, when in reality only a pending `Task` was created and zero supervisor score was saved.

#### AUD-10 — Peer Evaluator Identity Leak & Unauthorized Visibility of Draft/Peer Reviews
- **Location:** [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js#L196-L200), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L71-L78), [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx#L14-L37)
- **Current Behavior:**
  - `GET /api/evaluations` queries `$or: [{ evaluator: actor._id }, { evaluatee: actor._id }]` for employees and populates `evaluator` (`firstName lastName email employeeId`) regardless of `evaluationType` or `status`.
  - `POST /api/reports/generate-pdf` (`user_performance`) lets an employee fetch their own `userId` and returns `userEvaluations` populated with `evaluator: 'firstName lastName email'` across ALL statuses (`draft`, `submitted`, `rejected`, `approved`)!
  - `/app/report/page.jsx` is accessible to employees (`middleware.js` line 39) and displays `evaluationLeader: evaluator.firstName + evaluator.lastName` for every evaluation returned by `/api/evaluations`.
- **Expected Behavior:** Under anonymous peer review (`DEC-03`), evaluatees must NEVER see peer evaluator identities, timestamps, or peer evidence metadata (`uploadedBy`, filenames, storage paths), must never see unapproved/draft/rejected evaluations about themselves, and `/api/reports/generate-pdf` + `/api/evaluations` must be hardened immediately in **Phase 04B**.
- **Impact:** **Active Critical Confidentiality Breach** exposing peer identities and unreleased/rejected evaluations.

#### AUD-11 — Team Leader Approval Lacks Separation of Duties & `AuditLog` Coverage
- **Location:** [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js)
- **Current Behavior:** A `team-leader` can `POST /api/evaluations/[id]/approve` to approve **any** evaluation within their team, including a `supervisor` evaluation (or `self` evaluation) where `evaluation.evaluator === actor._id`. No multi-step configurable approval chain or appeal workflow exists, and **no `AuditLog` record is written** on evaluation creation, submission, approval, or rejection (`models/AuditLog.js` includes `'Evaluation'` in `targetEntity` and `'EVALUATION_CONFIG_CHANGED'` in `AUDIT_ACTIONS`, yet zero evaluation routes invoke `recordAudit`, and `targetEntity` lacks new Phase 04 collections).
- **Expected Behavior:** Strict separation of duties: an evaluator/evaluatee can NEVER approve their own evaluation; configurable workflow transitions must be enforced server-side with full `AuditLog` entries (`actor`, `action`, `targetEntity`, `changes`, `correlationId`).
- **Impact:** Self-approval vulnerability; zero audit trail for performance score approvals/rejections.

#### AUD-12 — Team/Department Scope Breaks on Org Hierarchy & Historical Transfers
- **Location:** [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L119-L185), [app/api/team/overview-stats/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/overview-stats/route.js#L28-L31), [app/api/team/calendar/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/calendar/route.js#L27-L31)
- **Current Behavior:**
  - `assertDepartmentScope` in `lib/authz.js` performs exact ID equality on `actor.department` and ignores `Department.ancestors` hierarchy and `Department.manager`.
  - Team-leader evaluation queries resolve scope dynamically from **current** `User.team` / `User.department` membership instead of point-in-time `EmploymentAssignment` / `orgSnapshot`, AND `team_performance`/`department_performance` match `$or: [{ evaluator: { $in: memberIds } }, { evaluatee: { $in: memberIds } }]` which pulls in evaluations of *external* evaluatees.
- **Expected Behavior:** Evaluation visibility, delegated unit-manager scoping (under the 3 auth roles `admin`, `team-leader`, `employee` per `DEC-01`), and aggregate reporting must bind to point-in-time `orgSnapshot` (`department`, `departmentAncestors`, `team`, `supervisor`), and unit reports must aggregate strictly by `evaluatee`'s unit snapshot.
- **Impact:** Mid-cycle transfers shift historical metrics to new units; department managers with `employee` or teamless `team-leader` accounts are blocked or un-scoped.

#### AUD-13 — `peer-evaluation` Allows Self-Selection via `/api/team/members` & Team Leader Only Sees Single Team
- **Location:** [app/api/team/members/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/members/route.js), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L17-L143)
- **Current Behavior:** `/api/team/members` returns all active users in `auth.user.team` **including the logged-in user themselves** and `team-leader`s. Peer evaluation dropdown populates all returned users without filtering out self or using explicit peer pairing (`EvaluationAssignment`).
- **Expected Behavior:** Peer evaluators must only see their explicit `EvaluationAssignment` targets for the active cycle.

---

### E. Evidence Attachments, Reporting, PDF Export, and UI/UX Quality

#### AUD-14 — Evidence Upload Capability Does Not Exist (`Evaluation.criteria[].evidence` Is Unused Plain String)
- **Location:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js), [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js)
- **Current Behavior:** `Evaluation.criteria[].evidence` is a plain string field unused by any API or UI. `lib/upload.js` supports profile images only (`public/uploads/profiles` up to 2MB JPG/PNG/WEBP). No private persistent evidence storage (`DEC-04`), magic-byte document checks, quotas, or authorized streaming exists.
- **Expected Behavior:** Provider-neutral private `EvidenceStorageProvider` (`ObjectStorageProvider` for production, restricted private dev storage outside `public/`), magic-byte validation, SHA-256 verification, and strict authorization prior to download.

#### AUD-15 — Broken Reporting Endpoints, Client-Only `html2canvas` PDFs, and Non-Functional Admin Actions
- **Location:** [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js#L151-L173), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js), [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx#L69-L72), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L37-L47)
- **Current Behavior:**
  - `GET /api/admin/reports?type=performance` returns `"Performance metrics will be available once evaluation data is added to the system"` with `lastLogin` counts.
  - `GET /api/admin/reports?type=departments` uses `Department.employees` array rather than `User` / `EmploymentAssignment` or `Evaluation` data.
  - `POST /api/reports/generate-pdf` returns JSON instead of binary PDF/CSV AND leaks drafts/rejected/evaluator identities.
  - `app/admin/reports/page.jsx` `downloadReport()` triggers `alert("Downloading ...")`.
  - `app/employee/employee-result/page.jsx` screenshots DOM via `html2canvas` + `jsPDF` (unsuitable for multi-page UTF-8/Amharic transcripts).
- **Expected Behavior:** Hardened `/api/reports/generate-pdf` in Phase 04B; authoritative server-computed cycle analytics and UTF-8/Ethiopic-capable server-side PDF + CSV exports in Phase 04E.

#### AUD-16 — Dead Routes, Empty Fetch Calls, and Naming/UX Bugs
- **Location:**
  - [app/team-leader/peer-and-self-report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx#L12): calls `fetch('')`.
  - [app/team-leader/overview/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/overview/page.jsx#L68): links to non-existent `/employee/evaluations` (`404`).
  - [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx): filename starts with a literal leading space.
  - [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx#L78-L86): infinite `"Loading tasks..."` spinner when task list is empty.
  - [app/team-leader/board/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/board/page.jsx#L16): hardcodes unconfirmed `'Excellent' / 'Good' / 'Average'` grading bands.

#### AUD-17 — Role & Access Model vs. ASTU Multi-Tier Governance
- **Location:** [models/User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js#L70-L74), [lib/validation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/validation.js#L44), [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js), [app/api/roles/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/roles/route.js), [app/admin/setting/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/setting/page.jsx)
- **Current Behavior:** Authentication supports exactly 3 roles (`admin`, `team-leader`, `employee`). `middleware.js` enforces role prefixes (`/admin`, `/team-leader`, `/employee`). Phase 02 added `Department.unitType`, `Department.manager`, `Department.ancestors`, and `User.supervisor`, but evaluation routes do not check delegated unit management responsibilities.
- **Expected Behavior:** Preserve the 3 auth roles (`DEC-01`) while resolving delegated organizational responsibilities (`Department.manager`, `Department.ancestors`, `Team.leader`, `User.supervisor`, `EmploymentAssignment`) inside server-side API authorization helpers (`COR-04`).

