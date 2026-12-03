# Phase 04A — Target Enterprise Architecture (ASTU-EPMS Phase 04)

**Phase:** Phase 04A — Audit, Architecture Design & Correction Round (Read-Only)  
**Revision:** `v2.0` (Updated during Correction Round 2 resolving `COR-01`–`COR-15`)  
**System:** ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Stack Constraints:** Next.js 15 App Router, React 19, JavaScript (ESM), MongoDB 8, Mongoose 8.17, NextAuth.js 4, Tailwind CSS 4, Radix UI.

### Revision History
| Version | Date | Summary |
|---|---|---|
| `v1.0` | 2026-12-03 | Initial target data architecture, scoring engine, workflows, and migration design. |
| `v2.0` | 2026-12-03 | Resolved `COR-01`–`COR-15`: expanded `AuditLog.targetEntity` + full audit metadata (`COR-01`); added version-aware `Evaluation` v1/v2 save-hook isolation + fixed `appeal_resolved` placement (`COR-02`); removed all unapproved defaults (`performanceBands`, `appealConfig`, `minGroupSizeForStats`, `approvalChainTemplate`, `minPeersForAggregate`) + added cycle launch unapproved-policy blockers (`COR-03`); specified 3-role auth + delegated org-unit resolvers + `middleware.js` boundary (`COR-04`); added `DEC-02` 8-step migration gates + `{ schemaVersion: { $ne: 2 } }` query rules + Atlas DB `BLOCKED` status (`COR-05`); specified Anonymity vs Confidentiality + peer evidence redaction + threshold suppression (`COR-07`); added `EvaluationAssignment.customGoals[]` + `blindSupervisorUntilSelfSubmitted` API redaction (`COR-08`); standardized `lockVersion`, multi-step `approvalSteps` delegation/escalation, and reuse of existing `withTransaction` in [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`COR-09`, `COR-10`); added `superseded: false` unique index fix (`COR-10`); specified mixed-scale & `roundHalfUp` determinism (`COR-12`); added `EvidenceStorageProvider` comparison (`COR-13`) and server-side PDF / Noto Sans Ethiopic Amharic evaluation + test plan (`COR-14`). |

---

## 1. Architectural Principles & Phase 02/03 Integration

1. **Zero Policy Hardcoding or Substitute Defaults:** Criteria, component weights, rating scales, cycles, grading bands, approval chains, appeal rules, student evaluation toggles, and anonymity thresholds MUST remain **explicitly unconfigured (`null`, `[]`, `disabled`)** until official ASTU HR approval. A template/cycle cannot become active if it enables a policy-dependent feature whose configuration is unapproved.
2. **Immutable Historical Snapshots:** Once an assignment binds a template or an evaluation is submitted/approved/finalized, criteria, custom goals, weights, rating scales, and point-in-time org placement (`orgSnapshot`) are frozen so subsequent edits or transfers never alter historical records.
3. **Reuse Existing Phase 01–03 Infrastructure (No Duplication):**
   - **Identity & Category Metadata:** Reuse [User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) (`role` strictly `['admin', 'team-leader', 'employee']`, `employeeCategory`, `employmentType`, `employmentStatus`, `academicRank`, `department`, `team`, `supervisor`).
   - **Multi-Level Org Hierarchy:** Reuse [Department.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js) (`unitType`, `parentUnit`, `ancestors[]`, `manager`) and [Team.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Team.js) (`leader`, `department`).
   - **Historical Assignments:** Reuse [EmploymentAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js) to resolve point-in-time `orgSnapshot`.
   - **Transaction Manager:** Reuse existing `withTransaction(workFn)` in [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js#L42-L76) (supports MongoDB Replica Set sessions and standalone fallback).
   - **Append-Only Audit Trail:** Reuse [AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) and [lib/audit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/audit.js) (`recordAudit`, `getCorrelationId`).
   - **Validation & Security Patterns:** Reuse [lib/validation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/validation.js) and extend magic-byte validation concepts from [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js).
4. **Backend Authority:** Every API independently calls `requireAuth()` and resource-level scope assertions; `middleware.js` is strictly an edge authentication/prefix layer, never the sole security boundary.

---

## 2. Entity Relationship Overview

```mermaid
erDiagram
    Department ||--o{ Department : "ancestors / parentUnit"
    Department ||--o{ Team : "contains"
    User ||--o{ EmploymentAssignment : "has history"
    Department ||--o{ EmploymentAssignment : "unit"

    EvaluationTemplate ||--o{ EvaluationCycle : "binds published version"
    EvaluationCycle ||--o{ EvaluationAssignment : "enrolls evaluatees"
    EvaluationTemplate ||--o{ EvaluationAssignment : "snapshots config"
    User ||--o{ EvaluationAssignment : "evaluatee"

    EvaluationAssignment ||--o{ Evaluation : "tracks component evaluations"
    EvaluationCycle ||--o{ Evaluation : "cycle"
    User ||--o{ Evaluation : "evaluator"
    User ||--o{ Evaluation : "evaluatee"
    Task ||--o{ Evaluation : "optional context link"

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
| `code` | `String`, required, unique, uppercase | Cycle identifier |
| `name` | `String`, required | Cycle title |
| `cycleType` | `String` enum: `annual`, `biannual`, `semester`, `quarterly`, `probation`, `custom` | Period classification |
| `calendarLabel` | `String` (optional) | Institutional calendar label (e.g., EC / Gregorian) |
| `periodStart` / `periodEnd` | `Date`, required | Assessed performance window |
| `selfEvalWindow` / `peerEvalWindow` / `supervisorEvalWindow` / `reviewWindow` | `{ openAt: Date, closeAt: Date }` | Configurable submission & review dates |
| `appealConfig` | `{ enabled: Boolean (default false), windowDays: Number (default null), adjudicatorRule: String (default null) }` | **`DEC-09` / `COR-03`:** Disabled & unconfigured until HR policy confirmed; cannot set `enabled: true` without explicit `windowDays >= 1` and `adjudicatorRule` |
| `requirePerformanceBands` | `Boolean`, default `false` | **`DEC-07` / `COR-03`:** Must remain `false` unless bound templates define valid `performanceBands` |
| `enableStudentEvaluation` | `Boolean`, default `false` | **`DEC-08`:** Disabled unless ASTU authorizes student course evaluation scope |
| `requireMultiStepApproval` | `Boolean`, default `false` | **`COR-09`:** When `true`, launch requires bound templates to have non-empty `approvalChainTemplate` |
| `allowLateWithOverride` | `Boolean`, default `false` | Audited HR deadline extension flag |
| `eligibilityRules` | `{ categories: [String], employmentTypes: [String], unitIds: [ObjectId], minTenureDays: Number (default null), excludeStatuses: [String] }` | Eligibility filters |
| `templateBindings` | `[{ employeeCategory: String, employmentType: String, unitId: ObjectId, templateId: ObjectId, templateVersion: Number }]` | Maps target employee groups to exact published templates |
| `visibilityPolicy` | `{ peerAnonymity: 'anonymous' \| 'supervisor_visible' \| 'open', minPeersForAggregate: Number (default null), blindSupervisorUntilSelfSubmitted: Boolean (default true), releaseDetailsToEvaluateeOn: 'finalized' \| 'approved', minGroupSizeForStats: Number (default null) }` | **`DEC-03` / `COR-03`:** Strict defaults (`anonymous`, `finalized`, `blindSupervisorUntilSelfSubmitted: true`); numeric thresholds remain `null` (unconfigured) until HR/QA confirms |
| `status` | `String` enum: `draft`, `scheduled`, `active`, `review_locked`, `closed`, `archived` | Cycle lifecycle state |
| `lockVersion` | `Number`, default `0` | Optimistic concurrency token |
| `createdBy`, `closedBy`, `closedAt` | `ObjectId` (`User`), `Date` | Governance accountability |
| `isActive` | `Boolean`, default `true` | Soft archive flag |

**Indexes:** `{ code: 1 }` (unique), `{ status: 1, periodStart: -1 }`, `{ 'eligibilityRules.unitIds': 1 }`.

---

### 3.2 `EvaluationTemplate` (`models/EvaluationTemplate.js`)
Versioned, immutable-once-published blueprint.

| Field | Type / Constraint | Purpose |
|---|---|---|
| `templateKey` | `String`, required | Logical template family |
| `version` | `Number`, required, `min: 1` | Monotonic version (`{ templateKey: 1, version: 1 }` unique) |
| `name` / `description` | `String` | Display metadata |
| `applicableCategories` / `applicableEmploymentTypes` / `applicableUnitTypes` | `[String]` | Scope matching rules |
| `status` | `String` enum: `draft`, `published`, `retired` | Governance state (`published` is immutable) |
| `ratingScale` | `{ scaleType: 'discrete_likert' \| 'percentage', min: Number, max: Number, step: Number, anchors: [{ value: Number, label: String, description: String }], normalizationMode: 'proportional_max' \| 'zero_anchored_range' \| 'percentage', roundingPrecision: Number (default 2) }` | **`DEC-06`:** Configurable scale & normalization strategy |
| `components` | `[ComponentSchema]` | Evaluator sources (supports optional per-component `ratingScale` override — `COR-12`) |
| `performanceBands` | `[{ code: String, label: String, minScore: Number, maxScore: Number }]` (default `[]`) | **`DEC-07` / `COR-03`:** Intentionally unconfigured (`[]`) on publish unless supplied; contiguous non-overlapping validation runs ONLY when `length > 0` |
| `missingComponentPolicy` | `String` enum: `fail_completeness`, `renormalize`, `zero_fill` | Behavior when optional/exempt component missing |
| `approvalChainTemplate` | `[{ stepOrder: Number, approverRule: 'supervisor' \| 'unit_manager' \| 'parent_unit_manager' \| 'hr_admin' \| 'committee' }]` (default `[]`) | **`COR-09`:** Unconfigured (`[]`) until official ASTU approval hierarchy is confirmed |
| `lockVersion` | `Number`, default `0` | Optimistic concurrency token |
| `publishedBy`, `publishedAt` | `ObjectId`, `Date` | Change provenance |

**`ComponentSchema` Structure:**
- `componentKey`, `evaluationType` (`self`, `peer`, `supervisor`, `external_import`, `committee`), `label`, `weight` (`0..100`), `required`, `enabled` (default `false` for `external_import` per `DEC-08`), `minRaters`, `maxRaters`, `ratingScale` (optional component-level scale override per `COR-12`), `allowCustomGoals` (`Boolean`), `maxCustomGoalWeight` (`Number`, `0..100`), `sections[] -> criteria[]` (`criterionKey`, `title`, `description`, `weight`, `requiresEvidence`).
- **Publish Mathematical Invariant (`COR-12`):**
  1. Sum of active enabled `components[].weight` MUST equal `100` (within integer exactness or `1e-6` epsilon).
  2. Within each component, `sum(fixedCriteriaWeights) + (allowCustomGoals ? maxCustomGoalWeight : 0) === 100`.

---

### 3.3 `EvaluationAssignment` (`models/EvaluationAssignment.js`)
Authoritative cycle dossier for one evaluatee in one cycle.

| Field | Type / Constraint | Purpose |
|---|---|---|
| `cycle` | `ObjectId` (`EvaluationCycle`), required | Target cycle |
| `evaluatee` | `ObjectId` (`User`), required | Employee evaluated |
| `template` / `templateVersion` | `ObjectId`, `Number`, required | Bound template provenance |
| `orgSnapshot` | `{ department: ObjectId, departmentName: String, departmentAncestors: [ObjectId], team: ObjectId, teamName: String, position: String, employeeCategory: String, employmentType: String, academicRank: String, supervisor: ObjectId, assignmentSourceId: ObjectId }` | Point-in-time snapshot from `User` + `EmploymentAssignment` |
| `templateSnapshot` | `Mixed` | Frozen template `ratingScale`, `components`, `performanceBands`, `missingComponentPolicy`, `approvalChainTemplate` |
| `customGoals` (`COR-08`) | `[{ goalId: String, componentKey: String, title: String, description: String, weight: Number, status: 'draft' \| 'submitted' \| 'approved' \| 'locked', createdBy: ObjectId, approvedBy: ObjectId, approvedAt: Date, lockedAt: Date }]` | Cycle-specific custom goals (only populated when template sets `allowCustomGoals: true`; weights must equal `maxCustomGoalWeight` before locking evaluation) |
| `raters` | `[{ componentKey: String, evaluator: ObjectId, evaluationType: String, status: 'pending' \| 'in_progress' \| 'submitted' \| 'exempt', evaluationId: ObjectId, dueAt: Date }]` | Explicit rater assignment roster |
| `overallStatus` | `String` enum: `pending`, `in_progress`, `ready_for_review`, `under_review`, `revision_requested`, `approved`, `finalized`, `appealed`, `appeal_resolved`, `exempt` | Authoritative composite lifecycle state (owns `appealed` & `appeal_resolved`) |
| `finalScoreSummary` | `{ componentScores: [{ componentKey, rawAverage, normalizedScore, weight, weightedContribution, count, status, includedEvaluationIds: [ObjectId] }], compositeScore: Number, performanceBand: String \| null, calculatedAt: Date, engineVersion: String }` | Immutable final output + full calculation provenance (`performanceBand: null` when bands unconfigured) |
| `approvalSteps` (`COR-09`) | `[{ stepOrder: Number, approverRule: String, assignedApproverIds: [ObjectId], delegatedTo: ObjectId \| null, actor: ObjectId, decision: 'pending' \| 'approved' \| 'revision_requested' \| 'rejected', comments: String, decidedAt: Date }]` | Multi-step approval audit trail |
| `evaluateeAcknowledgment` | `{ acknowledged: Boolean, acknowledgedAt: Date, comments: String }` | Employee receipt acknowledgment |
| `appeal` | `{ status: 'none' \| 'submitted' \| 'under_review' \| 'upheld' \| 'denied', reason: String, disputedComponentKeys: [String], supportingEvidenceIds: [ObjectId], submittedAt: Date, resolvedBy: ObjectId, resolutionNotes: String, originalCompositeScore: Number, adjustedCompositeScore: Number, resolvedAt: Date }` | Immutable grievance amendment record (preserves original score) |
| `lockVersion` (`COR-09`) | `Number`, default `0` | Unified optimistic concurrency token |
| `isActive` | `Boolean`, default `true` | Retention flag (cannot flip to `false` once `finalized`) |

**Indexes:**
- `{ cycle: 1, evaluatee: 1 }` (**UNIQUE**, `partialFilterExpression: { isActive: true }`)
- `{ cycle: 1, 'orgSnapshot.departmentAncestors': 1, overallStatus: 1 }`
- `{ 'raters.evaluator': 1, cycle: 1 }`
- `{ 'approvalSteps.assignedApproverIds': 1, overallStatus: 1 }`

---

### 3.4 `Evaluation` (`models/Evaluation.js` — Version-Aware Non-Destructive Extension, `COR-02`, `COR-10`)
**Version Compatibility Strategy (`COR-02`):**
- Existing `v1` records remain **untouched** (`schemaVersion` absent / `{ $ne: 2 }`) and continue using legacy field behavior during UI transition.
- **New fields added for `schemaVersion: 2`:** `schemaVersion` (Number, default `1` on legacy schema, explicitly set `2` by all Phase 04 services), `cycle` (`ObjectId`), `evaluationAssignment` (`ObjectId`), `template` (`ObjectId`), `templateVersion` (`Number`), `componentKey` (`String`), `criteria[].criterionKey`, `criteria[].sectionKey`, `criteria[].rawRating`, `criteria[].normalizedScore`, `criteria[].evidenceIds[]`, `configSnapshot`, `orgSnapshot`, `submittedAt`, `lockedAt`, `revisionHistory[]`, `superseded` (Boolean, default `false`), `lockVersion` (Number, default `0`), and `status` enum extended to `['draft', 'submitted', 'reviewed', 'under_review', 'revision_requested', 'approved', 'rejected', 'finalized']` (note: `'appeal_resolved'` does **NOT** belong on `Evaluation` — it lives solely on `EvaluationAssignment.overallStatus`).
- **Save-Hook & Validation Isolation (`COR-02`):**
  1. `criteria[].score` `required` validator is scoped conditionally: required ONLY when `schemaVersion !== 2` OR status is outside `['draft', 'revision_requested']`; for `v2`, `criteria[].score` mirrors server-computed `normalizedScore`.
  2. Existing `pre('save')` math hook explicitly guards at entry: `if (this.schemaVersion === 2) return next();` so legacy `Math.round(...)` NEVER executes on `v2` drafts/submissions or overrides `scoringEngine` rounding precision.
  3. `evaluationPeriod` (`startDate`, `endDate`) is auto-populated server-side from `EvaluationCycle.periodStart` / `periodEnd` on `v2` draft creation.
  4. **Immutability Pre-Hooks:** `pre('save')` and `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` reject any mutation to `criteria`, `overallScore`, `configSnapshot`, `orgSnapshot`, or `rawRating` once persisted status is `'approved'` or `'finalized'` (post-finalization appeals create immutable adjustments on `EvaluationAssignment.appeal` without modifying underlying `Evaluation` scores).
- **Duplicate Prevention & Replacement Index (`COR-10`):**
  - **Unique Index:** `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `unique: true`, `partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: false }`.
  - When the same evaluator must correct an evaluation, transitions use `revision_requested` on the same document (no duplicate created). If a reviewer rejects an evaluation and replaces the rater/submission, the rejected record is atomically marked `status: 'rejected'` AND `superseded: true` (audit reference kept in `EvaluationAssignment`), unblocking replacement without violating uniqueness.

---

### 3.5 `EvaluationEvidence` (`models/EvaluationEvidence.js`)
Private, access-controlled evidence metadata decoupled from storage location (`COR-13`).

| Field | Type | Purpose |
|---|---|---|
| `cycle`, `evaluationAssignment`, `evaluation` | `ObjectId` refs | Scope and ownership |
| `criterionKey` | `String` | Criterion linkage |
| `uploadedBy` | `ObjectId` (`User`) | Uploader (redacted on peer evals!) |
| `originalName` | `String` | Sanitized display name (redacted on peer evals!) |
| `storageProvider` | `String` enum: `object_storage`, `local_private` | Provider abstraction (`DEC-04`) |
| `storageKey` | `String`, unique | Random UUID object key (`evidence/<cycleId>/<uuid>.<ext>`), NEVER under `public/` |
| `mimeType`, `sizeBytes`, `sha256` | `String`, `Number`, `String` | Magic-byte validated type, size, and SHA-256 digest |
| `retentionLockUntil` | `Date \| null` | Prevents deletion after submission/finalization |
| `isActive` | `Boolean`, default `true` | Mutable ONLY while parent evaluation is `draft`/`revision_requested` |

---

### 3.6 `AuditLog` Integration Specification (`COR-01`)
Without editing [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) during Phase 04A, Phase 04B expands its enums non-destructively:
- **Expanded `targetEntity` Enum:** Add `'EvaluationCycle'`, `'EvaluationTemplate'`, `'EvaluationAssignment'`, `'EvaluationEvidence'` alongside existing `['User', 'Department', 'Team', 'EmploymentAssignment', 'Evaluation', 'Task']`.
- **Expanded `AUDIT_ACTIONS` Enum:** Add:
  - *Cycle:* `EVALUATION_CYCLE_CREATED`, `EVALUATION_CYCLE_LAUNCHED`, `EVALUATION_CYCLE_STATE_CHANGED`, `EVALUATION_CONFIG_CHANGED` (already exists)
  - *Template:* `EVALUATION_TEMPLATE_CREATED`, `EVALUATION_TEMPLATE_UPDATED`, `EVALUATION_TEMPLATE_PUBLISHED`, `EVALUATION_TEMPLATE_RETIRED`
  - *Assignment & Goals:* `EVALUATION_GOALS_UPDATED`, `EVALUATION_PEER_ASSIGNED`, `EVALUATION_OVERRIDE_APPLIED`, `EVALUATION_APPROVAL_STEP_DECIDED`, `EVALUATION_FINALIZED`, `EVALUATION_ACKNOWLEDGED`, `EVALUATION_APPEAL_SUBMITTED`, `EVALUATION_APPEAL_RESOLVED`
  - *Evaluation & Evidence:* `EVALUATION_DRAFT_CREATED`, `EVALUATION_SUBMITTED`, `EVALUATION_REVISION_REQUESTED`, `EVALUATION_APPROVED`, `EVALUATION_REJECTED`, `EVALUATION_EVIDENCE_UPLOADED`, `EVALUATION_EVIDENCE_DELETED`, `EVALUATION_EVIDENCE_ACCESSED`, `EVALUATION_REPORT_EXPORTED`, `EVALUATION_LEGACY_REMEDIATED`
- **Mandatory Audit Record Contract:** Every write passes `{ actor: user._id, actorRole: user.role, action, targetEntity, targetId, summary, changes: { before, after, orgContext: { department, team, cycle } }, correlationId: getCorrelationId(req) }` (`createdAt` auto-recorded). **Never log passwords, raw tokens, binary file payloads, sensitive personal DOB/emergency contacts, or unredacted peer evaluator identities in evaluatee-visible payloads.**

---

## 4. Flexible Template & Employee Group Design

Supports ASTU's diverse workforce via `EvaluationTemplate` applicability rules (`employeeCategory`, `employmentType`, `unitType`) resolved in precedence: (1) Cycle explicit `templateBindings`, (2) Category + EmploymentType + UnitType match, (3) Category match. Zero ASTU group templates are pre-seeded or hardcoded before HR confirmation (`REQ-01`–`REQ-05`).

---

## 5. Centralized Scoring Engine (`lib/evaluation/scoringEngine.js`, `COR-02`, `COR-12`)

Pure deterministic module — zero Math in React UI or `Evaluation` v2 Mongoose hooks.
1. **Validation:** Verifies every required criterion has `rawRating` in `[scale.min, scale.max]` matching `scale.step`, validates `sum(weights) === 100` (fixed + approved `customGoals`), and rejects client-supplied weights (`422`).
2. **Scale Selection & Normalization (`DEC-06`, `COR-12`):** Resolves `component.ratingScale || template.ratingScale`. Computes:
   - `proportional_max`: `(rawRating / max) * 100`
   - `zero_anchored_range`: `((rawRating - min) / (max - min)) * 100`
   - `percentage`: `rawRating`
3. **Deterministic Arithmetic & Precision (`COR-12`):** Uses exact `roundHalfUp(val, 6)` for intermediate criterion/component weighted products to prevent IEEE-754 binary float drift, applying `ratingScale.roundingPrecision` (default `2`) once at final component & composite output.
4. **Missing Component & Grading Band Handling (`DEC-07`, `COR-03`):** Applies `missingComponentPolicy` (`fail_completeness`, `renormalize`, `zero_fill`). Resolves `performanceBand` strictly from `template.performanceBands[]` — returning `null` if `performanceBands.length === 0`.
5. **Audit Provenance:** Stores `engineVersion`, `includedEvaluationIds[]`, per-criterion `rawRating` + `normalizedScore`, and `componentScores[]` in `EvaluationAssignment.finalScoreSummary`.

---

## 6. Workflow & State Machines (`COR-02`, `COR-09`)

### 6.1 Individual Evaluation (`Evaluation`) Lifecycle
`draft` → `submitted` → `under_review` → (`revision_requested` → `submitted` | `approved` | `rejected` [+ `superseded: true` if replaced]) → `finalized` (mirrors assignment release; zero `'appeal_resolved'` on `Evaluation`).

### 6.2 Assignment & Multi-Step Approval Lifecycle (`EvaluationAssignment`, `COR-09`)
`pending` → `in_progress` → `ready_for_review` → `under_review` (sequential `approvalSteps[]`) → (`revision_requested` → `ready_for_review` | `approved`) → `finalized` → (optional if `appealConfig.enabled`: `appealed` → `appeal_resolved`).

- **Configurable Chain & Unavailable Approver Handling (`COR-09`):** `approvalChainTemplate` remains `[]` until HR confirmation. Approvers resolve dynamically from `orgSnapshot` (`Department.manager`, parent `Department.manager` via `ancestors`, `Team.leader`, or `admin`). Delegation requires explicit active assignment/admin delegation override (`POST /override` audited); unavailable approvers escalate via audited admin override to parent `Department.manager` or `admin`.
- **Self-Approval Prohibition:** An actor (`employee`, `team-leader`, `admin`) can NEVER approve an `Evaluation` or `approvalStep` where `actor === evaluatee` or `actor === evaluator` (`403 Forbidden`).

---

## 7. Security, Privacy & Organizational Authorization (`COR-04`, `COR-07`, `COR-08`)

### 7.1 Strictly 3 Authentication Roles + Delegated Org Authorization (`DEC-01`, `COR-04`)
- Authentication enum (`User.role`) stays strictly `['admin', 'team-leader', 'employee']`. **Zero new auth roles.**
- **Middleware vs API Authorization Boundary:**
  - `middleware.js` performs edge JWT validity checks and top-level path checks (`/admin`, `/team-leader`, `/employee`, `/evaluations`, `/api`). **Middleware is NOT a resource authorization boundary.** Unified Phase 04 evaluation UI routes live under `/evaluations/**` (accessible to all 3 authenticated roles) so an `employee`-role `Department.manager` or a teamless `team-leader` is never blocked at the edge.
  - **Every API route independently executes `requireAuth()` + server-side `assertEvaluationScope(...)`** resolving:
    1. `actor.role === 'admin'`: Institutional governance (still blocked from self-evaluation approval).
    2. `Team.leader === actor._id` or (`actor.role === 'team-leader' && actor.team === orgSnapshot.team`): Team scope (historical/active `orgSnapshot.team`); teamless `team-leader` gets zero team-wide grants unless named `Department.manager` or `supervisor`.
    3. `Department.manager === actor._id`: Subtree unit scope where managed `Department._id` is in `[orgSnapshot.department, ...orgSnapshot.departmentAncestors]`. Never grants global admin privileges (`admin`-only cycle/template CRUD stays denied `403`).
    4. `orgSnapshot.supervisor === actor._id`: Direct-report supervisor scope for that assignment only.

### 7.2 Delegated Capability Permission Matrix (`COR-04`)

| Capability | `employee` (Self) | `employee` / `team-leader` (Assigned `supervisor` / `Team.leader`) | Delegated `Department.manager` (Any role via `ancestors`) | `admin` |
|---|---|---|---|---|
| **Templates & Cycles CRUD / Launch** | Denied (`403`) | Denied (`403`) | Read published only | Allowed |
| **Own `self` Evaluation** | Allowed | Allowed | Allowed | Only if enrolled evaluatee |
| **Assigned `peer` Evaluation** | Assigned pairs only (never self) | Assigned pairs only (never self) | Assigned pairs only (never self) | Only if assigned pair |
| **View/Manage Unit Assignments & Peers** | Own assignment only | Scoped to `orgSnapshot.team` / `supervisor` | Scoped to `Department` subtree (`ancestors`) | All units |
| **Create/Edit Custom Goals** | Own assignment (if template allows) | Scoped unit reports | Scoped subtree | All (audited) |
| **Submit Supervisor Appraisal** | Denied (`403`) | Direct reports (`supervisor` / `Team.leader`) | Subtree direct reports | Override only (audited) |
| **Approve Evaluation / Approval Step** | Denied (`403`) | Unit scope, **never own eval or self** | Subtree scope, **never own eval or self** | Institutional, **never own eval** |
| **View/Export Unit Reports** | Own finalized only | `orgSnapshot.team` historical rollups | `orgSnapshot.departmentAncestors` historical rollups | Full university + `AuditLog` |

### 7.3 Anonymity, Confidentiality & Evidence Redaction (`COR-07`, `COR-08`)
- **Explicit Technical Distinctions:**
  - **Authorization:** Who may invoke an endpoint/record (`orgSnapshot` + role + relationship).
  - **Confidentiality:** Preventing non-authorized actors (or evaluatees before release) from reading scores/comments/drafts.
  - **Anonymity:** Hiding *which specific peer* produced a rating/comment/evidence (`evaluator`, `uploadedBy`, `originalName`, `storageKey`, submission timestamps, exact ordering).
  - **Aggregation & Statistical Disclosure Risk:** In small teams (e.g., 1–2 assigned peers), showing a peer average exposes individual ratings by deduction even when anonymized.
- **Technical Enforcement:**
  1. When `visibilityPolicy.peerAnonymity === 'anonymous'`, evaluatee DTOs MUST strip `evaluator`, timestamps, sort order, and **ALL peer-uploaded `EvaluationEvidence` references/metadata**. `/api/evaluation-evidence/[id]` returns `403` if an evaluatee requests evidence attached to a `peer` evaluation.
  2. When `visibilityPolicy.minPeersForAggregate` is configured (`N > 0`) and completed peers `< N`, API redacts separate peer component breakdown/comments for the evaluatee (`peerScoreStatus: 'suppressed_below_threshold'`). Default remains **`null`** (unconfigured) until HR confirms threshold `N` (`COR-03`).
  3. **`blindSupervisorUntilSelfSubmitted` API Enforcement (`COR-08`):** `GET /api/evaluations` and `GET /api/evaluation-assignments/[id]` strip the evaluatee's `self` scores/responses from `supervisor` responses until the supervisor submits (and strip `supervisor`/`peer` scores from evaluatees until `finalized`).

---

## 8. Evidence Storage, Server-Side PDF & Reporting Architecture (`COR-06`, `COR-13`, `COR-14`)

### 8.1 Reporting & Immediate Legacy Hardening (`COR-06`)
- `POST /api/reports/generate-pdf` is hardened immediately in **Phase 04B** (not 04E): enforces `requireAuth()`, team/department org scope, `status: 'approved'` filter for evaluatee requests, complete `evaluator` field redaction on peer evaluations, and `AuditLog` (`EVALUATION_REPORT_EXPORTED`) logging (returning explicit `501 Not Implemented` for unready binary PDF format until Phase 04E ships `/api/reports/evaluations/export`).

### 8.2 Provider-Neutral Private Evidence Storage (`EvidenceStorageProvider`, `COR-13`, `DEC-04`)
- **Zero `public/` Access:** Files are NEVER stored in `public/` or served via static URLs. Downloads stream solely through `GET /api/evaluation-evidence/[id]` with server-side auth/scope check, `Content-Disposition: attachment`, and `X-Content-Type-Options: nosniff`.
- **Interface:** `putObject({ key, buffer, contentType, sha256 })`, `getObjectStream(key)`, `deleteObject(key)`, `headObject(key)`.
- **Deployment Comparison:**

| Dimension | `LocalPrivateStorageAdapter` (Dev Only) | `ObjectStorageAdapter` (Production Recommended — S3-Compatible) |
|---|---|---|
| **Persistence & Multi-Instance** | Single host disk only (`storage/uploads/evidence/<cycleId>/<uuid>.<ext>`); fails horizontal scaling / ephemeral containers | Persistent across containers/instances; bucket versioning & cross-AZ durability |
| **Security & Encryption** | OS file permissions + API auth gate; unencrypted at rest unless host volume encrypted | Private bucket (Block Public Access), SSE-KMS/AES-256 encryption at rest, IAM least privilege |
| **Backup & Recovery** | Must manually include `storage/` folder in host snapshots alongside MongoDB | Managed bucket replication + lifecycle retention lock matching statutory HR policy |
| **Deployment Info Needed Before 04D** | Writable persistent local path (dev) | Confirm S3-compatible endpoint/region/bucket, max file MB & per-assignment quota (`REQ-10`) |

- **Integrity & Failure Handling:** Validates MIME + magic bytes + size quota, computes SHA-256 prior to `putObject`, writes `EvaluationEvidence` inside `withTransaction`, runs compensating `deleteObject` if DB persistence fails, and prevents `delete` once evaluation is submitted (`retentionLockUntil`).

### 8.3 Server-Side Multilingual PDF Engine Assessment (`COR-14`, `DEC-05`)

| Criterion | `pdfkit` + Embedded Noto Sans & Noto Sans Ethiopic TTF (Recommended) | Server-Side `jspdf` (`^3.0.1` in `package.json`) | Headless Chromium (`puppeteer`/`playwright`) |
|---|---|---|---|
| **Amharic / Ge'ez Unicode (`U+1200..U+137F`)** | **Supported cleanly via custom `.ttf` registration** (`NotoSansEthiopic-Regular.ttf`), though complex line-wrapping requires testing Amharic word/syllable breaks explicitly | Built-in fonts fail Ethiopic; requires Base64 VFS `.ttf` embedding per font & custom `jspdf-autotable` hacks — brittle for long bilingual docs | Native OS/HarfBuzz shaping (highest typographic fidelity) |
| **Security** | High — programmatic coordinates/text, zero HTML/DOM/JS execution or SSRF risk | High — programmatic API | **High Risk** — requires strict HTML escaping, disabled network/file URIs to block SSRF/XSS |
| **Tables, Long Docs & Headers/Footers** | Native multi-page `pageAdded` hooks, headers/footers, page `X of Y` numbering (`bufferedPages: true`), programmatic table grids | Basic table plugins, manual pagination adjustments | CSS `@page` headers/footers & `break-inside` |
| **Deployment Compatibility** | ~5MB pure Node package + ~2MB font assets; runs reliably in containers & serverless | Pure Node; awkward stream piping | **Poor** — 300MB+ Chromium binary, high RAM/CPU footprint |

- **Recommendation (`DEC-05`):** Adopt **`pdfkit` + bundled Noto Sans + Noto Sans Ethiopic `.ttf` fonts** in Phase 04E (no install in 04A). Note: Ethiopic does not use Arabic-style cursive ligation, *but* line-wrapping, glyph fallback (switching between Latin English and Ge'ez Amharic in the same cell), and table cell overflow MUST be explicitly tested.
- **Phase 04E Automated PDF Test Plan (`COR-14`):**
  1. Generate PDFs using mixed-language fixture strings (`"አዳማ ሳይንስና ቴክኖሎጂ ዩኒቨርሲቲ — ASTU Performance Transcript"`, Ethiopian dates, Latin scores, long 40+ criterion rows spanning 3+ pages).
  2. Extract rendered text streams programmatically (`pdf-parse` or raw PDF glyph verification test) asserting zero replacement glyphs (`□` / missing font encoding) and verifying dynamic header/footer/page numbers.
  3. Render sample PDF pages cleanly during E2E QA for visual inspection of table borders, page breaks, and Ethiopic baseline alignment.

---

## 9. Concurrency, Transactions & Non-Destructive Migration (`COR-05`, `COR-09`, `COR-10`)

### 9.1 Optimistic Locking & Existing `withTransaction` Reuse (`COR-09`, `COR-10`)
- Standardize `lockVersion` (`Number`, default `0`) across `EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, and `Evaluation`. Mutations perform atomic `{ _id, lockVersion }` updates (`$inc: { lockVersion: 1 }`), returning `409 Conflict` on mismatch.
- Reuse **`withTransaction(workFn)` from [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js#L42-L76)** for multi-document state changes (`submit`, `review`, `approve-step`, `finalize`, `cycle launch`). When Atlas/Replica Set is active, all document + `AuditLog` writes commit atomically; when local dev runs standalone MongoDB (code `20`), `withTransaction` falls back sequentially, protected by unique indexes (`11000` -> `409`) and idempotent assignment sync checks.

### 9.2 Migration & Legacy Coexistence (`COR-05`, `DEC-02`)
- **Current Pre-Migration Audit Status:** **`BLOCKED — READ-ONLY DATABASE INSPECTION NOT PERFORMED`** (Atlas cluster connection rejected from host IP due to IP whitelist).
- **Mandatory 8-Step Pre-Migration Gate (`DEC-02`):** Zero `schemaVersion` backfills or updates may execute until completed in order:
  1. Read-only legacy inspection of `evaluations` and `tasks` (zero PII printed).
  2. Document total record counts per collection.
  3. Status, type/category, and `isActive` distributions.
  4. Anonymized representative document inspection (verifying `criteria.weight` / `criteria.score` integrity).
  5. Verified MongoDB backup (`mongodump` / Atlas snapshot).
  6. Migration script `--dry-run` emitting diff report without writes.
  7. Verified rollback test on non-production restore.
  8. Explicit Owner approval prior to production backfill execution.
- **Query Partitioning & Edge-Case Handling (`COR-05`):**
  - Phase 04 v2 queries ALWAYS filter `{ schemaVersion: 2 }` strictly.
  - Legacy Archive views ALWAYS filter `{ schemaVersion: { $ne: 2 } }` (safely matching documents with missing `schemaVersion`, `null`, or `1`). Unexpected `schemaVersion > 2` or malformed legacy subdocuments are quarantined to read-only inspection views and NEVER included in Phase 04 scoring or reports.

