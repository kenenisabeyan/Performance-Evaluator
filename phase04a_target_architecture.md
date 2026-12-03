# Phase 04A — Target Enterprise Architecture (ASTU-EPMS Phase 04)

**Phase:** Phase 04A — Audit and Architecture Design (Read-Only)  
**System:** ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Stack Constraints:** Next.js 15 App Router, React 19, JavaScript (ESM), MongoDB 8, Mongoose 8.17, NextAuth.js 4, Tailwind CSS 4, Radix UI.

---

## 1. Architectural Principles & Phase 02/03 Integration

1. **Zero Policy Hardcoding:** Criteria, component weights, rating scales, cycles, peer rules, and performance bands live exclusively in versioned `EvaluationTemplate` and `EvaluationCycle` documents—never hardcoded in UI forms or API route constants.
2. **Immutable Historical Snapshots:** Once an evaluation cycle/assignment binds a template or an evaluation is submitted/approved/finalized, criteria, weights, rating scales, and the evaluatee's point-in-time organizational placement (`orgSnapshot`) are copied verbatim so later template edits or department transfers never corrupt history.
3. **Reuse Phase 02/03 Enterprise Foundations (No Duplication):**
   - **Identity & Category Metadata:** Reuse [User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) (`role`, `employeeCategory`, `employmentType`, `employmentStatus`, `academicRank`, `department`, `team`, `supervisor`).
   - **Multi-Level Org Hierarchy:** Reuse [Department.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js) (`unitType`, `parentUnit`, `ancestors[]`, `manager`) and [Team.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Team.js) (`leader`, `department`).
   - **Historical Org Assignments:** Reuse [EmploymentAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js) to resolve point-in-time `department`, `team`, `supervisor`, and `employeeCategory` at cycle enrollment.
   - **Append-Only Audit Trail:** Reuse [AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) and [lib/audit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/audit.js) (`recordAudit`, `getCorrelationId`).
   - **Secure Upload Validation Pattern:** Extend the magic-byte & UUID storage pattern established in [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js).
4. **Backend Authority:** All scores, completeness checks, state transitions, and RBAC/scope filters are computed and enforced server-side.
5. **Non-Destructive Coexistence:** Existing `Evaluation` and `Task` records remain intact (`schemaVersion: 1`) and isolated from Phase 04 cycle calculations (`schemaVersion: 2`).

---

## 2. Entity Relationship Overview

```mermaid
erDiagram
    Department ||--o{ Department : "ancestors / parentUnit"
    Department ||--o{ Team : "contains"
    User ||--o{ EmploymentAssignment : "has history"
    Department ||--o{ EmploymentAssignment : "unit"

    EvaluationTemplate ||--o{ EvaluationCycle : "default / allowed templates"
    EvaluationCycle ||--o{ EvaluationAssignment : "scopes evaluatees"
    EvaluationTemplate ||--o{ EvaluationAssignment : "snapshots version"
    User ||--o{ EvaluationAssignment : "evaluatee"

    EvaluationAssignment ||--o{ Evaluation : "tracks component evaluations"
    EvaluationCycle ||--o{ Evaluation : "cycle"
    User ||--o{ Evaluation : "evaluator"
    User ||--o{ Evaluation : "evaluatee"
    Task ||--o{ Evaluation : "optional deliverable link"

    Evaluation ||--o{ EvaluationEvidence : "supports criteria"
    User ||--o{ EvaluationEvidence : "uploadedBy"
    User ||--o{ AuditLog : "actor"
```

---

## 3. Data Architecture & Schema Specifications

### 3.1 `EvaluationCycle` (`models/EvaluationCycle.js`)
Defines a formal institutional appraisal period.

| Field | Type / Constraint | Purpose |
|---|---|---|
| `code` | `String`, required, unique, uppercase | e.g., `2018-EC-SEM1` or `2026-H1-ADMIN` |
| `name` | `String`, required | Human-readable cycle title |
| `cycleType` | `String` enum: `annual`, `biannual`, `semester`, `quarterly`, `probation`, `custom` | Period classification |
| `academicYear` / `calendarLabel` | `String` (optional) | Institutional calendar label (e.g., EC / Gregorian) |
| `periodStart` / `periodEnd` | `Date`, required | Assessed performance window |
| `selfEvalWindow` | `{ openAt: Date, closeAt: Date }` | Self-evaluation submission window |
| `peerEvalWindow` | `{ openAt: Date, closeAt: Date }` | Peer-evaluation submission window |
| `supervisorEvalWindow` | `{ openAt: Date, closeAt: Date }` | Supervisor evaluation submission window |
| `reviewWindow` | `{ openAt: Date, closeAt: Date }` | Calibration / manager approval window |
| `appealWindowDays` | `Number` (default configurable, e.g., `10`) | Days after `finalizedAt` evaluatee may submit appeal |
| `allowLateWithOverride` | `Boolean` (default `false`) | Allows Admin/HR deadline extension per assignment |
| `eligibilityRules` | `{ categories: [String], employmentTypes: [String], unitIds: [ObjectId], minTenureDays: Number, excludeStatuses: [String] }` | Controls auto-enrollment eligibility |
| `templateBindings` | `[{ employeeCategory: String, employmentType: String, unitId: ObjectId, templateId: ObjectId, templateVersion: Number }]` | Maps target employee groups to exact published template versions |
| `visibilityPolicy` | `{ peerAnonymity: 'anonymous' \| 'supervisor_visible' \| 'open', minPeersForAggregate: Number, blindSupervisorUntilSelfSubmitted: Boolean, releaseDetailsToEvaluateeOn: 'approved' \| 'finalized' }` | Privacy & release configuration (defaults strictest: `'anonymous'`, `'finalized'`) |
| `status` | `String` enum: `draft`, `scheduled`, `active`, `review_locked`, `closed`, `archived` | Cycle lifecycle state |
| `createdBy`, `closedBy`, `closedAt` | `ObjectId` (`User`), `Date` | Governance accountability |
| `isActive` | `Boolean`, default `true` | Soft archive flag |

**Indexes:** `{ code: 1 }` (unique), `{ status: 1, periodStart: -1 }`, `{ 'eligibilityRules.unitIds': 1 }`.

---

### 3.2 `EvaluationTemplate` (`models/EvaluationTemplate.js`)
Versioned, policy-driven blueprint for evaluating an employee category. **Templates become strictly immutable once `status === 'published'` and referenced by any cycle/evaluation**; edits create a new `version` under the same `templateKey`.

| Field | Type / Constraint | Purpose |
|---|---|---|
| `templateKey` | `String`, required | Logical family identifier (e.g., `ASTU-ACAD-TEACH`, `ASTU-ADMIN-STAFF`) |
| `version` | `Number`, required, `min: 1` | Monotonic version (`templateKey + version` unique) |
| `name` / `description` | `String` | Display metadata |
| `applicableCategories` | `[String]` (`academic`, `administrative`, `technical`, `management`, `other`) | Target staff categories |
| `applicableEmploymentTypes` | `[String]` | e.g., `full_time`, `contract` |
| `applicableUnitTypes` | `[String]` (`Department.unitType` values) | Optional unit scoping |
| `status` | `String` enum: `draft`, `published`, `retired` | Governance state |
| `ratingScale` | `{ scaleType: 'discrete_likert' \| 'percentage', min: Number, max: Number, step: Number, anchors: [{ value: Number, label: String, description: String }], normalizationMode: 'proportional_max' \| 'zero_anchored_range', roundingPrecision: Number }` | Authoritative rating scale & normalization rule |
| `components` | `[ComponentSchema]` | Defines evaluator sources (see below) |
| `performanceBands` | `[{ code: String, label: String, minScore: Number, maxScore: Number }]` | Ordered non-overlapping 0–100 bands |
| `missingComponentPolicy` | `String` enum: `fail_completeness`, `renormalize`, `zero_fill` | How missing/N/A components behave |
| `approvalChainTemplate` | `[{ stepOrder: Number, approverRule: 'unit_manager' \| 'parent_unit_manager' \| 'hr_admin' \| 'committee' }]` | Configurable approval steps |
| `publishedBy`, `publishedAt` | `ObjectId`, `Date` | Change control |

**`ComponentSchema` Structure:**
- `componentKey`: `String` (`self`, `peer`, `supervisor`, `behavioral`, `student_import`, `committee`, etc.)
- `evaluationType`: `String` (`self`, `peer`, `supervisor`, `external_import`, `committee`)
- `label`: `String`
- `weight`: `Number` (`0..100`; sum of active component weights in a template MUST equal `100` unless flagged optional/bonus)
- `required`: `Boolean`
- `minRaters` / `maxRaters`: `Number` (e.g., peer min/max count)
- `allowCustomGoals`: `Boolean` + `maxCustomGoalWeight`: `Number` (allows supervisor/employee goal-setting alongside fixed criteria)
- `sections`: `[{ sectionKey: String, title: String, weight: Number, criteria: [{ criterionKey: String, title: String, description: String, weight: Number, requiresEvidence: Boolean, evidenceHint: String }] }]`
  - **Invariant:** Within each component, `sum(sections[].weight) === 100` (or criterion weights sum to `100`), enforced on template publish.

---

### 3.3 `EvaluationAssignment` (`models/EvaluationAssignment.js`)
The **authoritative cycle dossier** for one evaluatee in one cycle. Eliminates dynamic `User.team` lookup bugs on transfer and tracks multi-rater progress & final composite scores.

| Field | Type / Constraint | Purpose |
|---|---|---|
| `cycle` | `ObjectId` (`EvaluationCycle`), required | Target cycle |
| `evaluatee` | `ObjectId` (`User`), required | Employee being evaluated |
| `template` | `ObjectId` (`EvaluationTemplate`), required | Bound template |
| `templateVersion` | `Number`, required | Explicit version pin |
| `orgSnapshot` | `{ department: ObjectId, departmentName: String, departmentAncestors: [ObjectId], team: ObjectId, teamName: String, position: String, employeeCategory: String, employmentType: String, academicRank: String, supervisor: ObjectId, assignmentSourceId: ObjectId }` | Point-in-time snapshot from `User` + `EmploymentAssignment` at enrollment |
| `templateSnapshot` | `Mixed` (frozen copy of template `ratingScale`, `components`, `performanceBands`, `missingComponentPolicy`, `approvalChainTemplate`) | Guarantees historical immunity |
| `raters` | `[{ componentKey: String, evaluator: ObjectId, evaluationType: String, status: 'pending' \| 'in_progress' \| 'submitted' \| 'exempt', evaluationId: ObjectId, dueAt: Date }]` | Explicit assignment roster (self, supervisor, nominated/assigned peers, committee) |
| `overallStatus` | `String` enum: `pending`, `in_progress`, `ready_for_review`, `under_review`, `revision_requested`, `approved`, `finalized`, `appealed`, `appeal_resolved`, `exempt` | Aggregate appraisal status for the evaluatee |
| `finalScoreSummary` | `{ componentScores: [{ componentKey: String, rawAverage: Number, normalizedScore: Number, weight: Number, weightedContribution: Number, count: Number, status: String }], compositeScore: Number, performanceBand: String, calculatedAt: Date, engineVersion: String }` | Persisted official result after approval/finalization |
| `approvalSteps` | `[{ stepOrder: Number, approverRule: String, actor: ObjectId, decision: 'pending' \| 'approved' \| 'revision_requested' \| 'rejected', comments: String, decidedAt: Date }]` | Multi-level approval audit trail |
| `evaluateeAcknowledgment` | `{ acknowledged: Boolean, acknowledgedAt: Date, comments: String }` | Optional employee acknowledgment |
| `appeal` | `{ status: 'none' \| 'submitted' \| 'under_review' \| 'upheld' \| 'denied', reason: String, submittedAt: Date, resolvedBy: ObjectId, resolutionNotes: String, adjustedScore: Number, resolvedAt: Date }` | Formal grievance workflow |
| `version` | `Number` (optimistic locking `__v` / `lockVersion`) | Prevents concurrent transition races |

**Indexes:**
- `{ cycle: 1, evaluatee: 1 }` — **UNIQUE** (`partialFilterExpression: { isActive: true }`) preventing duplicate evaluatee enrollment per cycle.
- `{ cycle: 1, 'orgSnapshot.departmentAncestors': 1, overallStatus: 1 }` — fast hierarchical unit rollups.
- `{ 'raters.evaluator': 1, cycle: 1 }` — fast "My Assigned Evaluations" inbox queries.

---

### 3.4 `Evaluation` (`models/Evaluation.js` — Extended Non-Destructively)
Preserves existing fields (`task`, `evaluator`, `evaluatee`, `evaluationType`, `evaluationPeriod`, `criteria`, `overallScore`, `status`, `reviewedBy`, `reviewDate`, `reviewComments`, `isActive`) for `schemaVersion: 1`, and adds Phase 04 fields for `schemaVersion: 2`:

| New Field | Type / Constraint | Purpose |
|---|---|---|
| `schemaVersion` | `Number`, default `1` (`2` for Phase 04 cycle evaluations) | Cleanly partitions legacy vs. Phase 04 records |
| `cycle` | `ObjectId` (`EvaluationCycle`), index | Cycle scoping |
| `evaluationAssignment` | `ObjectId` (`EvaluationAssignment`), index | Parent dossier link |
| `template` / `templateVersion` | `ObjectId` (`EvaluationTemplate`), `Number` | Template provenance |
| `componentKey` | `String` | e.g., `'self'`, `'peer'`, `'supervisor'` |
| `criteria[]` additions | `criterionKey: String`, `sectionKey: String`, `rawRating: Number`, `normalizedScore: Number`, `evidenceIds: [{ type: ObjectId, ref: 'EvaluationEvidence' }]` | Stores raw scale input + server-computed normalized score + file references |
| `configSnapshot` | `{ ratingScale: Mixed, componentWeight: Number, criterionDefinitions: [Mixed] }` | Frozen evaluation-time config |
| `orgSnapshot` | `{ department: ObjectId, departmentAncestors: [ObjectId], team: ObjectId, position: String, employeeCategory: String }` | Point-in-time unit context |
| `submittedAt` / `lockedAt` | `Date` | Lifecycle timestamps |
| `revisionHistory` | `[{ revisionNumber: Number, returnedBy: ObjectId, reason: String, returnedAt: Date, priorScore: Number }]` | Tracks pre-approval corrections |
| `status` enum extension | Keep `['draft', 'submitted', 'reviewed', 'approved', 'rejected']` + add `'under_review'`, `'revision_requested'`, `'finalized'` | Full enterprise workflow compatibility |

**Duplicate Prevention & Immutability Guards:**
- **Unique Index:** `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` (`unique: true`, `partialFilterExpression: { schemaVersion: 2, isActive: true }`) — makes duplicate peer/self/supervisor submission mathematically impossible in MongoDB even under race conditions.
- **Immutability Pre-Hooks:** `pre('save')` and `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` reject criterion/score/weight mutations when the persisted record is already `'approved'` or `'finalized'` (unless explicitly transitioning to `'appeal_resolved'` via an authorized administrative appeal service with mandatory audit logging).

---

### 3.5 `EvaluationEvidence` (`models/EvaluationEvidence.js`)
Replaces unused plain-string `criteria[].evidence` with governed, access-controlled evidence attachments.

| Field | Type | Purpose |
|---|---|---|
| `cycle`, `evaluationAssignment`, `evaluation` | `ObjectId` refs | Scope and ownership binding |
| `criterionKey` | `String` | Links file to specific criterion |
| `uploadedBy` | `ObjectId` (`User`) | Uploader identity |
| `originalName` | `String` | Sanitized display name (never used as disk path) |
| `storageKey` | `String`, unique | UUID filename stored **outside** `public/` (e.g., `storage/uploads/evidence/<uuid>.<ext>`) |
| `mimeType`, `sizeBytes`, `sha256` | `String`, `Number`, `String` | Magic-byte verified metadata & integrity hash |
| `virusScanStatus` | `String` enum: `not_configured`, `clean`, `quarantined` | Extensible security hook |
| `isActive` | `Boolean` | Soft-delete before submission only (locked once submitted/finalized) |

---

## 4. Flexible Template & Employee Group Design

To accommodate ASTU's diverse workforce without hardcoding policies, `EvaluationTemplate` decouples **template structure** from **institutional policy values**:

1. **Applicability Resolution Order (Specificity Precedence):**
   1. Cycle explicit unit + category override (`cycle.templateBindings`)
   2. Active published template matching `(employeeCategory + employmentType + unitType)`
   3. Active published template matching `(employeeCategory)`
   4. Organization fallback template (only if permitted by cycle config)
2. **Illustrative Group Configurations (**[ILLUSTRATIVE EXAMPLE ONLY — NOT AN OFFICIAL ASTU POLICY]**):**
   - *Academic Staff Example:* Might configure components such as Teaching & Course Delivery, Research & Scholarly Output, Institutional/Community Service, Peer Review, and Self Reflection — **exact weights, criteria, and inclusion of student scores require ASTU Academic Affairs & HR confirmation**.
   - *Administrative / Support Staff Example:* Might configure Job Task Execution, Service Punctuality & Quality, Behavioral Competencies, Supervisor Evaluation, Peer Collaboration, and Self-Evaluation — **exact weights and scale require ASTU HR confirmation**.
   - *Laboratory / Technical Staff Example:* Might include Lab Safety & Equipment Maintenance, Practical Instruction Support, and Supervisor/Peer ratings.
   - *Academic/Admin Management Example:* Might include Strategic Unit KPIs, Budget/Resource Stewardship, and Multi-Rater/Upward Feedback.

---

## 5. Centralized Scoring Engine Architecture (`lib/evaluation/scoringEngine.js`)

All score math is removed from React components, Mongoose hooks, and ad-hoc API handlers into one deterministic pure-function module (`lib/evaluation/scoringEngine.js`).

### 5.1 Calculation Pipeline
1. **Input Validation:** Verify all required criteria for the component exist (`rawRating` within `[scale.min, scale.max]` and conforms to `scale.step` for discrete scales). Reject unknown criteria or client-supplied weights (`422`).
2. **Raw-to-Normalized Conversion (0–100 Scale):**
   - `proportional_max`: `normalized = (rawRating / scale.max) * 100` (e.g., on 1–4 scale, 4 = 100, 3 = 75, 2 = 50, 1 = 25).
   - `zero_anchored_range`: `normalized = ((rawRating - scale.min) / (scale.max - scale.min)) * 100` (e.g., on 1–4 scale, 4 = 100, 1 = 0).
   - `percentage`: `normalized = rawRating` (where scale is already `0..100`).
   - *(Note: Choice of normalization mode is configurable per template pending ASTU HR confirmation — see Gap REQ-04.)*
3. **Component Score Calculation:**
   - Given template criterion weights $w_i$ summing to $100$:
     $$\text{componentNormalized} = \sum_{i} \left(\text{normalized}_i \times \frac{w_i}{100}\right)$$
   - When multiple raters exist for the same component (e.g., $k$ approved peer evaluations):
     $$\text{componentMean} = \frac{1}{k}\sum_{j=1}^{k} \text{componentNormalized}_j$$
4. **Composite Assignment Score:**
   - Applies template component weights $W_c$ (summing to $100$):
   - Handles any missing/exempt component via `template.missingComponentPolicy`:
     - `fail_completeness`: blocks finalization until component submitted/waived.
     - `renormalize`: divides sum of `(componentMean_c * W_c)` by `sum(activeWeights)` so valid components scale proportionally to `100`.
     - `zero_fill`: treats missing required component as `0` (only when explicitly configured for missed deadlines).
   - Rounds according to `ratingScale.roundingPrecision` (default 2 decimal places) and maps to `performanceBands[]`.

### 5.2 Illustrative Worked Example
> **[ILLUSTRATIVE EXAMPLE ONLY — NOT AN OFFICIAL ASTU POLICY]**
> Suppose a hypothetical template uses a `1–4` scale with `proportional_max` normalization, and hypothetical weights `Supervisor = 70%`, `Peer = 15%`, `Self = 15%`:
> - **Supervisor Evaluation** (2 criteria, weights 60% and 40%): rated `4` (`100`) and `3` (`75`). Component normalized score = `100 * 0.60 + 75 * 0.40 = 90.00`.
> - **Peer Evaluations** (2 raters completed): Rater A normalized = `80.00`, Rater B normalized = `84.00`. Component mean = `82.00`.
> - **Self Evaluation**: normalized = `88.00`.
> - **Composite Score:** `(90.00 * 0.70) + (82.00 * 0.15) + (88.00 * 0.15) = 63.00 + 12.30 + 13.20 = 88.50 / 100`.
> *Notice how in the legacy codebase, raw rating `3` was stored directly as `score = 3` instead of `75`, producing `3.0` instead of `75.0`!*

---

## 6. Workflow & State Machines

### 6.1 Evaluation Cycle State Machine

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> scheduled: Publish Cycle & Bind Templates
    scheduled --> active: Start Date Reached / Manual Open
    active --> review_locked: Submission Windows Closed
    review_locked --> active: Admin Reopen Extension (Audited)
    review_locked --> closed: All Pending Resolved / Admin Close
    closed --> archived: Retention Archive
```

### 6.2 Individual Evaluation (`Evaluation`) State Machine

```mermaid
stateDiagram-v2
    [*] --> draft: Auto-created / First Save
    draft --> submitted: Evaluator Submits (Lock Inputs)
    submitted --> under_review: Reviewer Opens / Enters Review
    under_review --> revision_requested: Reviewer Returns (Reason Required)
    revision_requested --> submitted: Evaluator Resubmits (Revision Count++)
    under_review --> approved: Authorized Approver (Not Self/Evaluatee)
    under_review --> rejected: Reviewer Rejects (Replaced or Waived)
    approved --> finalized: Parent Assignment Released
```

### 6.3 Composite Assignment & Appeal State Machine (`EvaluationAssignment`)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> in_progress: First Component Started
    in_progress --> ready_for_review: Required Components Complete
    ready_for_review --> under_review: Approver Review Started
    under_review --> revision_requested: Component Returned
    revision_requested --> ready_for_review: Resubmitted
    under_review --> approved: Final Chain Approver Approves
    approved --> finalized: Released to Evaluatee (Score Snapshot Locked)
    finalized --> appealed: Evaluatee Files Appeal Within Window
    appealed --> appeal_resolved: Appeal Committee / HR Decision (Audited)
```

**Strict Separation-of-Duties Guards:**
1. `evaluator` can mutate ONLY while `status` is `draft` or `revision_requested` and cycle window permits.
2. Nobody (`team-leader`, `department_head`, `admin`) may approve an `Evaluation` where `evaluator === actor._id` or `evaluatee === actor._id` (unless a distinct next-tier approver signs off on a composite assignment step; evaluator cannot sign their own step).
3. Once `Evaluation.status` reaches `approved` or `finalized`, no score/criteria field can change except through a formal `appeal_resolved` amendment entry that preserves `originalScore` alongside `adjustedScore` and writes a mandatory `AuditLog`.

---

## 7. Authorization & Organizational Visibility Matrix

Replaces exact-equality `assertDepartmentScope` in [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) with **Hierarchy-Aware Scope Helpers** (`assertHierarchyDepartmentScope`, using `Department.ancestors` + `Department.manager` + `Team.leader` + point-in-time `orgSnapshot`).

| Capability | `employee` | `team-leader` | Unit Manager / Dept Head / Dean* | `admin` / HR Admin |
|---|---|---|---|---|
| **Manage Cycles & Templates** | Denied (`403`) | Denied (`403`) | Read published templates only | Full CRUD / Publish / Close |
| **Assign Peers / Goals in Cycle** | Nominate (if template allows) | Own team members (`Team.leader` / `orgSnapshot.team`) | Subtree units via `Department.ancestors` | Institutional |
| **Submit Self Evaluation** | Own assignment only (`403` otherwise) | Own assignment only | Own assignment only | Denied (unless own employee assignment) |
| **Submit Peer Evaluation** | Assigned peer pairs only; never self | Assigned peer pairs only | Assigned peer pairs only | Denied (unless explicitly assigned peer) |
| **Submit Supervisor Evaluation** | Denied (`403`) | Direct reports / team members (`orgSnapshot`) | Subtree direct reports (`Department.manager`) | Override only when unit lacks manager (audited) |
| **View Peer Evaluator Identity** | **REDACTED** (anonymized aggregate when `>= minPeers`) | Policy-controlled (default redacted or count-only in review) | Policy-controlled | Allowed for audit/integrity investigation |
| **Review / Request Revision / Approve** | Denied (`403`) | Team scope, **cannot approve own submitted eval** | Subtree scope (`ancestors`), **cannot approve own** | Institutional, **cannot approve own** |
| **File Appeal** | Own `finalized` assignment within window | Own `finalized` assignment | Own `finalized` assignment | N/A (adjudicates or routes) |
| **View Reports & Export PDF/CSV** | Own released/finalized results only | Team historical snapshot analytics (`orgSnapshot.team`) | Subtree historical analytics (`orgSnapshot.departmentAncestors`) | Full university analytics & exports |

*\*Note:* Whether College Deans / Department Heads use the existing `team-leader` role scoped via `Department.manager` or new dedicated role enum values is flagged in Gap REQ-07 / Phase 04A Decision #4. Using `Department.manager` + `Department.ancestors` works seamlessly even before adding new `User.role` enum values!

---

## 8. Reporting, Analytics & Secure Export Architecture

1. **Server-Computed Cycle Analytics (`/api/reports/evaluations/...`):**
   - Replaces the broken placeholder in [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js) and JSON-only [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js).
   - Queries `EvaluationAssignment` indexed by `{ cycle, 'orgSnapshot.departmentAncestors', overallStatus }` — **filtering strictly by `evaluatee`'s unit snapshot**, preventing cross-team evaluator pollution (fixing AUD-12).
   - Separates **Completion Funnel Metrics** (`pending`, `in_progress`, `under_review`, `finalized`) from **Official Score Distributions** (computed strictly from `approved` / `finalized` / `appeal_resolved` assignments).
   - Enforces a configurable minimum unit anonymity threshold (`minGroupSizeForStats`, default e.g. `3` for peer/aggregate score distributions) so tiny units do not leak individual scores.
2. **Server-Side PDF & CSV Export Pipeline:**
   - Generates PDFs server-side (e.g., via `pdfkit` or server-side `jspdf` structured table generator — avoiding brittle client-side `html2canvas` DOM screenshots) with dynamic ASTU headers/stamps, cycle metadata, component breakdown, and redacted peer identities.
   - CSV exports escape leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) to neutralize spreadsheet formula injection, stream with `Content-Disposition: attachment`, and log export events to `AuditLog`.

---

## 9. Non-Functional Requirements

- **Concurrency & Idempotency:** Unique partial index on `(cycle, evaluationAssignment, evaluator, componentKey)` prevents double submissions; `EvaluationAssignment.lockVersion` rejects stale concurrent approvals with `409 Conflict`.
- **Performance & Indexing:** All list/report endpoints enforce bounded pagination (`limit <= 100`), projection, and compound indexes on `cycle`, `orgSnapshot.departmentAncestors`, `evaluatee`, `raters.evaluator`, and `overallStatus`.
- **Evidence File Security:** Magic-byte validation + size caps + SHA-256 checksum + UUID filenames stored outside `public/` + authenticated authorization check on `GET /api/evaluation-evidence/[id]` (never unauthenticated direct static serving).
- **Comprehensive Auditability:** Expand `AUDIT_ACTIONS` in [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) with evaluation actions (`EVALUATION_CYCLE_CREATED`, `EVALUATION_CYCLE_STATE_CHANGED`, `EVALUATION_TEMPLATE_PUBLISHED`, `EVALUATION_SUBMITTED`, `EVALUATION_REVISION_REQUESTED`, `EVALUATION_APPROVED`, `EVALUATION_FINALIZED`, `EVALUATION_APPEAL_SUBMITTED`, `EVALUATION_APPEAL_RESOLVED`, `EVALUATION_REPORT_EXPORTED`, `EVALUATION_LEGACY_REMEDIATED`) and invoke `recordAudit` on every mutation.

---

## 10. Non-Destructive MongoDB Migration & Legacy Coexistence Strategy

1. **Zero Data Loss:** Existing `Evaluation` and `Task` documents remain in MongoDB untouched, tagged with `schemaVersion: 1` (via non-destructive backfill script `scripts/migrate-phase04.mjs`).
2. **Isolation of Corrupted Legacy Scores:** Because legacy `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` wrote `1–4` ranks into `0–100` `score` fields (AUD-03), legacy `schemaVersion: 1` records MUST NOT be merged into `schemaVersion: 2` cycle averages.
3. **Coexistence View:** Legacy records remain readable in a clearly badged **"Legacy Pre-Cycle Archive (Read-Only)"** view for historical audit purposes while all active Phase 04 workflows operate strictly on `schemaVersion: 2` `EvaluationCycle` + `EvaluationAssignment` + `Evaluation` records.
4. **Rollback Plan:** Because Phase 04 introduces new collections (`evaluationcycles`, `evaluationtemplates`, `evaluationassignments`, `evaluationevidences`) and adds optional nullable fields + sparse/partial indexes to `Evaluation`, rolling back code or Phase 04 collections leaves all Phase 01–03 collections (`users`, `departments`, `teams`, `employmentassignments`, `auditlogs`, legacy `evaluations`, `tasks`) 100% functional.
