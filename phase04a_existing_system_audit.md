# Phase 04A — Existing-System Audit Report (ASTU-EPMS)

**Phase:** Phase 04A — Audit and Architecture Design (Read-Only)  
**System:** ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Target Module:** Enterprise Performance Evaluation Framework  
**Baseline:** Completed Phase 01 (Auth/Security), Phase 02 (Enterprise Data Architecture), Phase 03 (Employee & Organizational Management)

---

## 1. Executive Summary

An exhaustive static and architectural audit of the current evaluation, task, reporting, and role/scope subsystems in ASTU-EPMS reveals that **while Phase 01–03 security, user, organizational hierarchy, and audit foundations are strong**, the legacy evaluation and reporting implementation is an **uncoordinated prototype unsuitable for institutional use** across academic and non-academic staff at Adama Science and Technology University (ASTU).

Key systemic findings:
1. **Severe Data Corruption in Legacy Evaluation Submission:** Both `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` mis-map table row serial numbers (`no`) into criterion weights (`t.no ?? t.weight ?? 0`) and directly store 1–4 Likert rank values into a `0..100` `score` schema field, collapsing calculated scores (e.g., to `1–4` instead of `25–100`) and failing to store raw weights accurately.
2. **Contradictory Hardcoded Weights Across Backend and UI:** Four incompatible weighting models coexist simultaneously across the codebase (`70/15/15` in `/api/employee/evaluation-results`, `70/5/15/10` in employee result UI and `/report`, `70/10/5` across team-leader forms, and naive unweighted arithmetic means in `/api/reports/generate-pdf`).
3. **Missing Cycle, Template, and Snapshot Architecture:** Evaluations have no `EvaluationCycle`, `EvaluationTemplate`, template versioning, or immutable criteria/employee-category snapshot. Any retroactive weight change or organizational transfer (`User.team` / `User.department`) corrupts historical reporting and scoping.
4. **Workflow, Approval, and Separation-of-Duties Gaps:** There is no supervisor evaluation submission UI (`/team-leader/leader-taskform1` creates `Task` records, discarding entered scores); `/api/evaluations/[id]/approve` lets a team leader approve evaluations they themselves submitted and writes no `AuditLog`; approved evaluations lack schema-level immutability guards; and no duplicate-submission unique constraints exist.
5. **Confidentiality & Reporting Defects:** `GET /api/evaluations` and `POST /api/reports/generate-pdf` (`user_performance`) return `draft`, `submitted`, and `rejected` peer evaluations **with populated evaluator names/emails** directly to evaluatees. `/api/admin/reports?type=performance` returns a placeholder message, `/api/reports/generate-pdf` returns JSON rather than a PDF binary, and `app/admin/reports/page.jsx` triggers a browser `alert(...)` on download.

---

## 2. Inventory of Audited Evaluation, Task, Report, and Foundation Files

| Layer | File | Primary Role in Current System |
|---|---|---|
| **Models** | [Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) | Stores individual `self`, `peer`, or `supervisor` evaluation scores & status |
| | [Task.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Task.js) | Stores assigned evaluation tasks (`self_evaluation`, `peer_evaluation`, `other`) & criteria |
| | [User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) | Phase 02/03 employee master (`role`, `employeeCategory`, `employmentType`, `department`, `team`, `supervisor`, `academicRank`) |
| | [Department.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js) | Multi-level org units (`unitType`, `parentUnit`, `ancestors`, `manager`) |
| | [EmploymentAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js) | Immutable historical org/role/supervisor assignment records |
| | [AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) | Append-only audit log (`EVALUATION_CONFIG_CHANGED`, `Evaluation`, `Task` already in enums) |
| **Libraries & Security** | [authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) | `requireAuth`, `assertTeamScope`, `assertDepartmentScope` (exact equality only), `assertSelfOrRoles` |
| | [audit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/audit.js) | `recordAudit` and `getCorrelationId` |
| | [upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js) | Magic-byte verified profile image upload pattern |
| | [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) | Route-prefix JWT/session & role enforcement |
| **APIs** | [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) | Evaluation listing (`GET`) and creation (`POST`) |
| | [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/[id]/approve/route.js) | Evaluation `approved` / `rejected` transition |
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
- **Current Behavior:** Schema tracks only `task`, `evaluator`, `evaluatee`, `evaluationType` (`self|peer|supervisor`), `evaluationPeriod` (`{ startDate, endDate }`), `criteria[]` (`criterion`, `weight` 0–100 default 10, `score` 0–100, `comment`, `evidence`), `overallScore`, narrative arrays, `status` (`draft|submitted|reviewed|approved|rejected`), `reviewedBy`, `reviewDate`, `reviewComments`, and `isActive`.
- **Expected Behavior:** Enterprise evaluations require linkage to `cycleId`, `templateId`/`templateVersion`, `assignmentId`, an **immutable snapshot** of template criteria/weights/scale and the evaluatee's organizational/category context (`department`, `team`, `position`, `employeeCategory`) at evaluation time, evidence attachment metadata, duplicate-prevention unique keys, and strict immutability guards once `approved` / `finalized`.
- **Impact:** Changing criteria, weights, templates, or transferring an employee between departments alters or mis-attributes historical evaluations. Already-approved evaluations can still be modified via `findByIdAndUpdate` / `updateOne` / `save` in future routes because the schema lacks immutability hooks like `AuditLog` and `EmploymentAssignment`.
- **Recommended Fix:** Retain existing fields for compatibility; add Phase 04 reference fields (`cycle`, `template`, `templateVersion`, `evaluationAssignment`, `configSnapshot`, `orgSnapshot`, `evidenceFiles`, `finalizedAt`, `returnedForRevisionReason`), compound unique indexes preventing duplicate submissions per assignment/evaluator/cycle, and pre-update/pre-save immutability guards once finalized/approved.

#### AUD-02 — Dual Weight/Score Storage Model (`Evaluation` vs `Task`) and Ambiguous Semantic Role of `Task`
- **Location:** [models/Task.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Task.js), [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js)
- **Current Behavior:** `Task` is simultaneously used as: (1) an assigned work task (`category: 'other'`, `maxScore: 70`), (2) a self-evaluation prompt container (`category: 'self_evaluation'`), and (3) a peer-evaluation criteria template container (`category: 'peer_evaluation'`, attached to an evaluatee's `assignedTo` and queried by teammates). Both `Task` and `Evaluation` implement identical weighted `pre('save')` / virtual calculations.
- **Expected Behavior:** Evaluation criteria, weights, and rating scales belong in versioned `EvaluationTemplate` definitions; assigned evaluator-to-evaluatee pairs belong in `EvaluationAssignment`; optional work goals/deliverables can remain in `Task` or goal items linked to the cycle.
- **Impact:** Admins cannot configure university-wide templates per employee category (`academic`, `administrative`, `technical`, `management`); team leaders must manually re-type criteria per employee on every task creation.
- **Recommended Fix:** Separate `EvaluationTemplate` + `EvaluationAssignment` from `Task` while supporting optional `Task` evidence linkage during coexistence.

---

### B. Scoring Logic, Scales, and Hardcoded Weights

#### AUD-03 — Data Corruption Bug: `no` (Row Serial Number) Written Into Criterion `weight`, and `rank` (1–4) Written Directly Into `score` (0–100)
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js), [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L92-L107)
- **Current Behavior:**
  - `/api/self-evaluation/submit` builds criteria using `weight: Number(t.no ?? t.weight ?? 0)` and `score: Number(t.score ?? t.rank ?? 0)`. When submitted from [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx), `t.no` is undefined so `weight` uses `t.weight`, **but `t.score` is undefined so `score` uses `t.rank` (1–4)**! `Evaluation.pre('save')` treats `score` as `0..100`, storing an `overallScore` of `1–4` instead of `25–100`.
  - When submitted from [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx) or [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx), the form literally submits `no` (a row serial number `1, 2, 3...`), which the backend writes into `criterion.weight`!
  - `/api/peer-evaluation/submit` also saves `score: Number(t.rank ?? 0)` when `tasks[0].task === undefined` (from [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx)), again corrupting `0..100` `overallScore` down to `1–4`.
- **Expected Behavior:** UI should only submit criterion identifier / raw rating (`rawValue`) on the configured scale (e.g., 1–4 or 1–5 or 0–100), and a centralized backend scoring engine should validate the scale, normalize scores onto `0–100`, look up authoritative weights from the frozen template/criteria definition (never trusting client-submitted weights or serial numbers), and compute both component scores and final weighted totals.
- **Impact:** **Critical data integrity defect.** Persisted `Evaluation.overallScore` values created via self/peer UI flows are wrong by up to 25x–100x and use row numbers as weights.
- **Recommended Fix:** Replace client-calculated and client-weighted submission logic with server-authoritative `EvaluationScoringService` bound to `EvaluationTemplate` snapshots.

#### AUD-04 — Contradictory Hardcoded Component Weights Across Backend & Frontend
- **Location:** [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L47-L48), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L152-L167), [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx#L38-L43), [components/forms/AdminEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationForm.jsx#L39-L70), [components/forms/AdminEvaluationBehavioral.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationBehavioral.jsx#L39-L70), [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx#L87), [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx#L70), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L61)
- **Current Behavior:** Different files display and calculate completely contradictory component weights:
  - `/api/employee/evaluation-results`: `supervisor * 0.7 + peer * 0.15 + self * 0.15` (and notes `"Preserving existing calculation formula pending ASTU HR confirmation"`).
  - `/employee/employee-result` UI labels: `Leader Mark (70%)`, `Self Mark (5%)`, `Peer Mark (15%)`, `Other Mark (10%)` (`70/5/15/10 = 100%`).
  - `/report` UI labels: `leaderMark70`, `selfMark5`, `leaderMark10`, `peerMark15`.
  - Team Leader task/eval forms: `AdminEvaluationForm` (`70%`, `0.7`), `AdminEvaluationBehavioral` (`10%`, `0.1` for peer!), `PeerSelectionTable` (`10%`), ` SelfEvaluationForm` (`5%`), while Employee `peer-evaluation` uses `* 0.15` (`15%`) and Employee `self-evaluation-form` applies no weight multiplier (`(rank * weight) / 4`).
- **Expected Behavior:** All component weights (Supervisor, Peer, Self, Behavioral, Student/Academic, Other — **exact values unconfirmed by ASTU HR**) must be defined once per `EvaluationTemplate` in the database, returned dynamically in result payloads, and rendered cleanly by the UI from API metadata.
- **Impact:** Employees see labels claiming `Self Mark (5%)` next to numbers computed at `15%`, and team-leader forms assume `10%` peer weight while employee forms assume `15%`.
- **Recommended Fix:** Eliminate all hardcoded `0.7`, `0.15`, `0.10`, `0.05` multipliers and static labels; drive UI labels and backend calculations solely from `EvaluationTemplate` + `Evaluation.configSnapshot`.

#### AUD-05 — Missing Server-Side Scoring Validation & Client-Side Formula Leakage
- **Location:** [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx#L69), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L61), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L94-L98)
- **Current Behavior:** Frontend pages compute `total` and `totalRank` and transmit them, while `/api/reports/generate-pdf` computes `averageScore` as a flat unweighted average of all `Evaluation.overallScore` records regardless of `evaluationType` or `status`. Additionally, `Evaluation.js` allows criterion weights that do not sum to 100 (re-normalizing by `totalWeight`), silently tolerating partial/malformed weights.
- **Expected Behavior:** Server rejects incomplete criteria submissions, enforces criterion weights summing to template expectations (e.g., 100% within each section), validates raw rating bounds against the configured scale, and uses one single shared `scoringEngine` service across evaluation submission, individual results, and aggregate team/department reports.
- **Impact:** Misleading average scores in department/team reports and acceptance of partial or unranked criteria.

---

### C. Cycle Management, Duplicate Prevention & Result Aggregation

#### AUD-06 — No `EvaluationCycle` Concept; Calendar-Year & Unbounded Cross-Time Aggregation
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L13-L17), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L115)
- **Current Behavior:**
  - `/api/self-evaluation/submit` fabricates `evaluationPeriod` as Jan 1–Dec 31 of `year`, whereas `employee-result/page.jsx` displays `"Evaluation Term: Half Year"`.
  - `/api/employee/evaluation-results` queries `Evaluation.find({ evaluatee: auth.user._id, status: { $in: ['submitted', 'reviewed', 'approved'] }, isActive: true })` **with zero cycle or date boundary** — averaging ALL historical evaluations from all years/semesters into a single score and stamping `new Date().getFullYear()`!
- **Expected Behavior:** Cycles must be explicit first-class records (`EvaluationCycle`) supporting academic semesters, half-year/biannual terms, annual reviews, or probation cycles with open/submission/review/grace/closed windows and target population scopes. Result aggregation must ALWAYS be scoped to a specific `cycleId`.
- **Impact:** Employees evaluated in Semester 1 and Semester 2 (or across years) have their scores blended together; old evaluations contaminate new results forever.

#### AUD-07 — No Duplicate Submission Prevention on Self or Peer Evaluations
- **Location:** [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js), [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js), [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js#L166-L177)
- **Current Behavior:** Only `POST /api/evaluations` checks for an existing evaluation, and ONLY `if (task)` is provided. `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` never link to a `task` or `cycle`, and perform **zero duplicate check**. Clicking submit twice or evaluating the same peer repeatedly inserts multiple unlimited `Evaluation` records, which `/api/employee/evaluation-results` then averages together (allowing peer score stuffing!).
- **Expected Behavior:** Enforce unique `(cycle, evaluator, evaluatee, evaluationType)` (or `(evaluationAssignment)`) database unique partial index (`isActive: true`) + transactional duplicate check returning `409 Conflict` on duplicate submissions, while supporting `draft` upsert prior to final `submit`.
- **Impact:** **High severity score-manipulation vulnerability** — a user can submit 10 positive peer evaluations for a friend in seconds to skew averages.

#### AUD-08 — Unapproved & Rejected Evaluations Included in Official Results and Reports
- **Location:** [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js#L15), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L71-L78)
- **Current Behavior:** `/api/employee/evaluation-results` explicitly includes `status: { $in: ['submitted', 'reviewed', 'approved'] }`, and `/api/reports/generate-pdf` queries `{ isActive: true }` across **all statuses** (including `draft` and `rejected`!).
- **Expected Behavior:** Official results and official appraisal transcripts/PDFs must only count `approved` / `finalized` (or officially released) evaluations, with drafts/submitted/in-review clearly separated as provisional progress metrics only for authorized managers/HR.
- **Impact:** Employees see unapproved/unverified scores as `"Your Official Performance Scores"`; rejected evaluations still inflate averages in `generate-pdf` reports.

---

### D. Workflow, Roles, Ownership, Privacy & Audit Logging

#### AUD-09 — Missing Supervisor Evaluation Submission Workflow in UI (`AdminEvaluationForm` Discards Scores)
- **Location:** [components/forms/AdminEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationForm.jsx#L33-L94), [components/forms/AdminEvaluationBehavioral.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/AdminEvaluationBehavioral.jsx#L33-L94), [app/team-leader/dashboard/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/dashboard/page.jsx)
- **Current Behavior:** Although `AdminEvaluationForm` and `AdminEvaluationBehavioral` display radio-button `Ranking (1–4)` inputs and calculate live `Total Rank` and `Total Score`, `handleSubmit` actually sends `POST /api/tasks` with ONLY `{ criterion, weight }`. All entered `rank` values are silently discarded, and no `Evaluation` document (`evaluationType: 'supervisor'`) is ever created from any team-leader UI page!
- **Expected Behavior:** Task/goal assignment and supervisor appraisal scoring must be distinct workflow actions, with dedicated supervisor evaluation forms persisting draft and submitted `Evaluation` records via API.
- **Impact:** Team leaders believe they evaluated an employee on the 70%/10% form, when in reality only a pending `Task` was created and zero supervisor score was saved.

#### AUD-10 — Peer Evaluator Identity Leak & Unauthorized Visibility of Draft/Peer Reviews
- **Location:** [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js#L196-L200), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L71-L78), [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx#L14-L37)
- **Current Behavior:**
  - `GET /api/evaluations` queries `$or: [{ evaluator: actor._id }, { evaluatee: actor._id }]` for employees and populates `evaluator` (`firstName lastName email employeeId`) regardless of `evaluationType` or `status`.
  - `POST /api/reports/generate-pdf` (`user_performance`) lets an employee fetch their own `userId` and returns `userEvaluations` populated with `evaluator: 'firstName lastName email'` across all statuses!
  - `/app/report/page.jsx` is accessible to employees (`middleware.js` line 39) and displays `evaluationLeader: evaluator.firstName + evaluator.lastName` for every evaluation returned by `/api/evaluations`.
- **Expected Behavior:** Evaluatees must NEVER see peer evaluator identities (unless ASTU policy explicitly mandates open non-anonymous peer review — **currently unconfirmed**), must never see unapproved/draft/internal reviewer evaluations about themselves, and must only see released/finalized result summaries according to visibility rules.
- **Impact:** **Confidentiality breach** exposing who wrote negative/positive peer evaluations and exposing unapproved drafts.

#### AUD-11 — Team Leader Approval Lacks Separation of Duties & `AuditLog` Coverage
- **Location:** [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js)
- **Current Behavior:** A `team-leader` can `POST /api/evaluations/[id]/approve` to approve **any** evaluation within their team, including a `supervisor` evaluation (or `self` evaluation) where `evaluation.evaluator === actor._id`. No multi-level dean/department-head/HR calibration or appeal state exists, and **no `AuditLog` record is written** on evaluation creation, submission, approval, or rejection! (Note: `models/AuditLog.js` already includes `'Evaluation'` in `targetEntity` and `'EVALUATION_CONFIG_CHANGED'` in `AUDIT_ACTIONS`, yet zero evaluation routes invoke `recordAudit`.)
- **Expected Behavior:** Strict separation of duties: an evaluator/evaluatee cannot approve their own evaluation; `return_for_revision`, `reviewed`, `approved`, `finalized`, and `disputed/appealed` transitions must be enforced server-side with full `AuditLog` entries (`actor`, `action`, `targetEntity: 'Evaluation'`, `changes`, `correlationId`).
- **Impact:** Self-approval vulnerability; zero audit trail for performance score approvals/rejections.

#### AUD-12 — Team/Department Scope Breaks on Org Hierarchy & Historical Transfers
- **Location:** [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L119-L185), [app/api/team/overview-stats/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/overview-stats/route.js#L28-L31), [app/api/team/calendar/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/calendar/route.js#L27-L31)
- **Current Behavior:**
  - `assertDepartmentScope` in `lib/authz.js` performs exact ID equality on `actor.department` and ignores `Department.ancestors` hierarchy (e.g., College Dean / Directorate Head managing child Departments/Sections).
  - Team-leader evaluation queries (`GET /api/evaluations`, `overview-stats`, `calendar`, `generate-pdf`) resolve scope dynamically from **current** `User.team` / `User.department` membership instead of the evaluation's point-in-time org assignment snapshot (`EmploymentAssignment` / `Evaluation.orgSnapshot`), AND `team_performance`/`department_performance` match `$or: [{ evaluator: { $in: memberIds } }, { evaluatee: { $in: memberIds } }]` which pulls in evaluations of *external* evaluatees if a member evaluated someone outside the unit.
- **Expected Behavior:** Evaluation visibility, reviewer scoping, and aggregate reporting must bind to point-in-time `orgSnapshot` (`department`, `departmentAncestors`, `team`, `supervisor`) captured from `EmploymentAssignment` for the cycle, and unit/college reports must aggregate strictly by `evaluatee`'s unit snapshot (`ancestors` inclusive for rollups).
- **Impact:** Transferring an employee mid-year or post-cycle shifts all their historical evaluation metrics to the new team/department; college-level rollups cannot traverse child departments.

#### AUD-13 — `peer-evaluation` Allows Self-Selection via `/api/team/members` & Team Leader Only Sees Single Team
- **Location:** [app/api/team/members/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/team/members/route.js), [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx#L17-L143)
- **Current Behavior:** `/api/team/members` returns all active users in `auth.user.team` **including the logged-in user themselves** and `team-leader`s. Peer evaluation dropdown populates all returned users without filtering out self or using explicit peer nomination/assignment (`EvaluationAssignment`). While `POST /api/evaluations` checks `evaluator !== evaluatee`, `peer-evaluation/page.jsx` wastes a round-trip and fails awkwardly only on submit.
- **Expected Behavior:** Peer evaluators should only see their explicit `EvaluationAssignment` targets for the active cycle (populated per ASTU peer-pairing rules).

---

### E. Evidence Attachments, Reporting, PDF Export, and UI/UX Quality

#### AUD-14 — Evidence Upload Capability Does Not Exist (`Evaluation.criteria[].evidence` Is Unused Plain String)
- **Location:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js), [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js)
- **Current Behavior:** `Evaluation.criteria[].evidence` is a plain string field unused by any API or UI. `lib/upload.js` supports profile images only (`public/uploads/profiles` up to 2MB JPG/PNG/WEBP). There is no file-evidence upload route, storage quota, authorization check, or MIME/magic-byte check for PDF/document evidence needed by academic/administrative evaluations (e.g., publications, certificates, project deliverables).
- **Expected Behavior:** Controlled `EvaluationEvidence` model + secure authenticated upload/download route (reusing magic-byte validation pattern from `lib/upload.js` without trusting user filenames or serving raw unauthenticated files).

#### AUD-15 — Broken Reporting Endpoints, Client-Only `html2canvas` PDFs, and Non-Functional Admin Actions
- **Location:** [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js#L151-L173), [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js), [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx#L69-L72), [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx#L37-L47)
- **Current Behavior:**
  - `GET /api/admin/reports?type=performance` explicitly admits: `"Performance metrics will be available once evaluation data is added to the system"` and returns `lastLogin` counts instead of evaluation metrics!
  - `GET /api/admin/reports?type=departments` uses `Department.employees` array rather than `User` / `EmploymentAssignment` or `Evaluation` completion/scores.
  - `POST /api/reports/generate-pdf` returns JSON, not a binary PDF or CSV.
  - `app/admin/reports/page.jsx` `downloadReport()` triggers `alert("Downloading ...")`.
  - `app/employee/employee-result/page.jsx` captures a DOM screenshot via `html2canvas` + `jsPDF` (prone to clipping/DPI/dark-mode styling glitches and lacks official cycle verification/approval metadata).
- **Expected Behavior:** Authoritative server-computed cycle analytics for Admin, College/Department Heads, and Team Leaders; deterministic server-generated PDF/CSV exports scoped by RBAC and sanitized against CSV formula injection.

#### AUD-16 — Dead Routes, Empty Fetch Calls, and Naming/UX Bugs
- **Location:**
  - [app/team-leader/peer-and-self-report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx#L12): calls `fetch('')` (fetches own HTML page, throws JSON parse error, always renders empty `[]`).
  - [app/team-leader/overview/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/overview/page.jsx#L68): links to `/employee/evaluations` which **does not exist** (`404`).
  - [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx): filename starts with a literal leading space (` SelfEvaluationForm.jsx`), imported via `'@/components/forms/ SelfEvaluationForm'`.
  - [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx#L78-L86): if an employee has zero pending self-evaluation tasks, `!user || taskData.length === 0` keeps rendering an infinite `"Loading tasks..."` spinner forever!
  - [app/team-leader/board/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/board/page.jsx#L16): hardcodes `overallScore >= 80 ? 'Excellent' : >= 60 ? 'Good' : 'Average'` (unconfirmed grading bands, plus due to AUD-03 `overallScore` of `1..4` always renders `'Average'`).

#### AUD-17 — Role & Access Model vs. ASTU Multi-Tier Governance
- **Location:** [models/User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js#L70-L74), [app/api/roles/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/roles/route.js), [app/admin/setting/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/setting/page.jsx)
- **Current Behavior:** Only 3 roles exist (`admin`, `team-leader`, `employee`). `POST /api/roles` does not persist permission changes (`"Roles are predefined in the system"`). Phase 02 added `Department.unitType` (`university`, `college`, `school`, `institute`, `faculty`, `directorate`, `department`, `administrative_office`, `section`, `team`), `Department.manager`, and `User.employeeCategory` (`academic`, `administrative`, `technical`, `management`, `other`), but the evaluation layer does not yet use `Department.manager`, `User.supervisor`, or `User.employeeCategory`.
- **Expected Behavior:** Scope evaluation and approval capabilities cleanly across ASTU's organizational hierarchy (using existing `role` + `Department.manager` / `Team.leader` / `User.supervisor` + fine-grained capability checks, or HR/Dean/Directorate role extensions if approved in ASTU policy discovery).
