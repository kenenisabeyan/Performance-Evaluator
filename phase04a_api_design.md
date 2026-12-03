# Phase 04A — Target API Design & Legacy Migration Specification (ASTU-EPMS)

**Phase:** Phase 04A — Audit, Architecture Design & Correction Round (Read-Only)  
**Revision:** `v2.0` (Updated during Correction Round 2 resolving `COR-01`–`COR-15`)  
**Conventions:** Matches existing Next.js 15 App Router patterns (`requireAuth`, `apiError`, `handleApiError`, `getCorrelationId`, `recordAudit`, `isValidObjectId`, `withTransaction`).

### Revision History
| Version | Date | Summary |
|---|---|---|
| `v1.0` | 2026-12-03 | Initial endpoint catalog and legacy deprecation summary. |
| `v2.0` | 2026-12-03 | Standardized pagination envelope (`{ items, pagination }`) (`COR-15`); mandated `lockVersion` concurrency tokens (`COR-10`); fixed `publish` / `launch` behavior for unconfigured `performanceBands`, `appealConfig`, `approvalChainTemplate`, and disabled `student_import` (`COR-03`); added `PUT /goals`, `POST /approve-step`, and `GET /api/evaluations/legacy` (`COR-08`, `COR-09`); added exact server-side projection/redaction rules for `GET /api/evaluations` & `/api/evaluation-assignments/[id]` (`COR-07`, `COR-08`); moved `/api/reports/generate-pdf` hardening to Phase 04B (`COR-06`); aligned 6-step legacy deprecation criteria to Phase 04D (`COR-11`). |

---

## 1. Common API Contracts & Security Guarantees

1. **Authentication & Independent Route Authorization (`COR-04`):** Every route calls `requireAuth()` and resource-level org-scope helpers (`assertEvaluationScope`, checking `Team.leader`, `Department.manager` via `ancestors`, and `orgSnapshot.supervisor`) within the 3 authentication roles (`admin`, `team-leader`, `employee`). Edge middleware is NEVER the sole access check.
2. **Standard Pagination & Response Envelopes (`COR-15`):**
   - List endpoints return `{ items: [...], pagination: { page, limit, total, totalPages, hasNextPage } }` (`limit` clamped `1..100`, default `20`).
   - Error envelope: `{ error: string, code?: string, details?: any }` using `400`, `401`, `403`, `404`, `409`, `422`, `501`.
3. **Optimistic Concurrency & Idempotency (`COR-09`, `COR-10`):** State transitions and updates (`PATCH`, `submit`, `review`, `approve-step`, `finalize`, `PUT /goals`, `transition`) require `lockVersion` in request payload (returning `409 Conflict` if stale) and execute via `withTransaction` ([lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js)).
4. **Server-Derived Integrity & Audit (`COR-01`):** `evaluator`, `uploadedBy`, `approvedBy`, criterion weights, and rating scales are strictly resolved server-side. Every mutation writes an `AuditLog` entry with safe metadata and `correlationId` (`getCorrelationId(request)`).

---

## 2. API Endpoint Catalog

### 2.1 Evaluation Templates (`/api/evaluation-templates`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-templates` | `admin`, `team-leader`, delegated `Department.manager` (published only for non-admin) | `?status=published&category=academic&page=1&limit=20` | Standard `{ items, pagination }` summary list. |
| `POST /api/evaluation-templates` | `admin` | `{ templateKey, name, description, applicableCategories, applicableEmploymentTypes, applicableUnitTypes, ratingScale, components, performanceBands?, missingComponentPolicy, approvalChainTemplate? }` | Creates `draft` template (`version: 1` or `latest + 1`). `performanceBands` defaults `[]`, `approvalChainTemplate` defaults `[]` (`COR-03`). Validates component weights sum to `100`, and `sum(fixedCriteriaWeights) + (allowCustomGoals ? maxCustomGoalWeight : 0) === 100` (`COR-12`). Writes `AuditLog` (`EvaluationTemplate`). |
| `PATCH /api/evaluation-templates/[id]` | `admin` | `{ lockVersion, ...draftFields }` | Updates `draft` ONLY (`409` if `status !== 'draft'` or stale `lockVersion`). |
| `POST /api/evaluation-templates/[id]/publish` | `admin` | `{ lockVersion }` | Validates scale anchors, weights, and band continuity **only when `performanceBands.length > 0`** (`COR-03` allows unconfigured `[]` bands!). Sets `status: 'published'`, `AuditLog`. |
| `POST /api/evaluation-templates/[id]/clone` | `admin` | `{}` | Clones published/retired template into next editable `draft` version. |

---

### 2.2 Evaluation Cycles (`/api/evaluation-cycles`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-cycles` | Authenticated (scoped to enrolled/unit cycles for non-admins) | `?status=active&cycleType=semester&page=1&limit=20` | Standard `{ items, pagination }` response. |
| `POST /api/evaluation-cycles` | `admin` | `{ code, name, cycleType, periodStart, periodEnd, selfEvalWindow, peerEvalWindow, supervisorEvalWindow, reviewWindow, appealConfig?, requirePerformanceBands?, enableStudentEvaluation?, requireMultiStepApproval?, eligibilityRules, templateBindings, visibilityPolicy }` | Creates `draft` cycle. Rejects `appealConfig.enabled: true` without explicit `windowDays >= 1` & `adjudicatorRule` (`422`); rejects `enableStudentEvaluation: true` while feature disabled (`DEC-08`); leaves `minPeersForAggregate` & `minGroupSizeForStats` `null` unless configured. Writes `AuditLog` (`EvaluationCycle`). |
| `PATCH /api/evaluation-cycles/[id]` | `admin` | `{ lockVersion, ... }` | Updates unlaunched cycle or authorized window extensions (`AuditLog`: `EVALUATION_CONFIG_CHANGED`). |
| `POST /api/evaluation-cycles/[id]/launch` | `admin` | `{ lockVersion, dryRun?: boolean }` | **Policy Gate (`COR-03`):** Rejects launch (`422`) if `requirePerformanceBands && boundTemplate.performanceBands.length === 0`, or if `requireMultiStepApproval && boundTemplate.approvalChainTemplate.length === 0`, or any enabled feature relies on unconfigured policy! Resolves eligible cohort via `User` + `EmploymentAssignment`, snapshots `orgSnapshot` & `templateSnapshot`, and bulk-creates `EvaluationAssignment` (`schemaVersion: 2`). `dryRun: true` writes nothing. |
| `POST /api/evaluation-cycles/[id]/transition` | `admin` | `{ lockVersion, action: 'lock_review' \| 'reopen' \| 'close' \| 'archive', reason: string }` | `close` blocks (`409`) if active appeal windows or unresolved appeals remain unless explicitly resolved. Writes `AuditLog`. |

---

### 2.3 Evaluation Assignments, Custom Goals & Rater Roster (`/api/evaluation-assignments`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-assignments` | `employee` (own only), `team-leader` / `Department.manager` / `supervisor` (`orgSnapshot` scoped), `admin` | `?cycleId=...&status=...&departmentId=...&teamId=...&page=1&limit=20` | Standard `{ items, pagination }` filtered strictly by `orgSnapshot`. Strips peer rater identities for evaluatee (`DEC-03`). |
| `GET /api/evaluation-assignments/my-inbox` | All authenticated users | `?cycleId=...` | Returns `{ myAppraisal, assignedToEvaluate }` scoped to logged-in user's active cycle duties. |
| `GET /api/evaluation-assignments/[id]` (`COR-07`, `COR-08`) | Evaluatee, assigned rater, scoped unit manager/supervisor, `admin` | — | **Server-Side Projection & Redaction Rules:** (1) If caller is `evaluatee`: hide all `draft`/`submitted`/`under_review`/`rejected` score/comment payloads until `visibilityPolicy.releaseDetailsToEvaluateeOn` status reached; strip peer `evaluator` IDs, submission timestamps, rater ordering, and peer `evidenceIds` metadata; suppress peer breakdown (`peerScoreStatus: 'suppressed_below_threshold'`) if `minPeersForAggregate` configured and `completedPeers < threshold`. (2) If caller is `supervisor` and `visibilityPolicy.blindSupervisorUntilSelfSubmitted` is `true`: mask `self` evaluation scores/comments until caller submits `supervisor` evaluation. |
| `PUT /api/evaluation-assignments/[id]/goals` (`COR-08`) | Evaluatee (draft custom goals if template permits), assigned `supervisor`, `Team.leader`, `Department.manager`, `admin` | `{ lockVersion, goals: [{ criterionKey?, title, description, weight }], action: 'save_draft' \| 'submit_for_approval' \| 'approve' }` | **Requires `templateSnapshot` component with `allowCustomGoals: true` (`422` otherwise).** Validates `sum(goals[].weight) === maxCustomGoalWeight`. Approval requires scoped manager/supervisor (`evaluatee` cannot self-approve own custom goals `403`). Returns `409` locked once any dependent `Evaluation` is `'submitted'` or higher. Goals freeze into `Evaluation.configSnapshot.criterionDefinitions` on submission. Writes `AuditLog` (`EVALUATION_GOALS_UPDATED`). |
| `POST /api/evaluation-assignments/[id]/peers` | `admin`, `Team.leader`, `Department.manager` (`orgSnapshot`) | `{ lockVersion, peerIds: [ObjectId] }` | Validates active peers, excludes self, enforces min/max rater bounds, writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/override` | `admin` | `{ lockVersion, action: 'exempt_component' \| 'exempt_assignment' \| 'extend_deadline' \| 'reassign_supervisor' \| 'reassign_approver', componentKey?, stepOrder?, targetUserId?, extendedDueAt?, reason }` | Audited override for mid-cycle transfers, unavailable approvers, leave exemptions (`AuditLog`: `EVALUATION_OVERRIDE_APPLIED`). |
| `POST /api/evaluation-assignments/[id]/acknowledge` | Evaluatee only | `{ lockVersion, comments?: string }` | Allowed after `finalized`; writes `AuditLog`. |

---

### 2.4 Evaluation Submission, Multi-Step Review & Appeals (`/api/evaluations`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluations` (`COR-07`, `COR-08`) | Authenticated (role & `orgSnapshot` gated) | `?cycleId=...&assignmentId=...&componentKey=...&status=...&mine=true&page=1&limit=20` | Queries `{ schemaVersion: 2, isActive: true }` ONLY (`{ items, pagination }`). Status filter supports all v2 states. **Server-Side Redaction:** Evaluatees NEVER receive `peer` `evaluator` fields, timestamps, or peer evidence IDs; evaluatees NEVER receive `draft`/`submitted`/`under_review`/`rejected` records written about them (`$ne` unreleased); supervisors respect `blindSupervisorUntilSelfSubmitted`. |
| `GET /api/evaluations/legacy` (`COR-05`, `COR-14`) | Authenticated (role & current team/self scoped) | `?status=...&evaluationType=...&page=1&limit=20` | Read-only archive endpoint querying `{ schemaVersion: { $ne: 2 }, isActive: true }`. Strictly redacts peer `evaluator` identities and hides unapproved records from evaluatees. Returns `{ items, pagination, legacyWarning: 'Pre-Phase 04 un-cycled records' }`. |
| `POST /api/evaluations/save-draft` | Assigned rater in `EvaluationAssignment.raters[]` ONLY | `{ assignmentId, componentKey, lockVersion?, criteriaResponses: [{ criterionKey, rawRating?, comment?, evidenceIds? }], strengths, areasForImprovement, recommendations }` | **Idempotent upsert** (`schemaVersion: 2`). Auto-populates `evaluationPeriod` from `EvaluationCycle`. Validates `rawRating` if supplied; allows incomplete drafts (`COR-02`); executes `scoringEngine` preview. Blocks (`409`) if status is `submitted`/`approved`/`finalized`. Writes `AuditLog` (`EVALUATION_DRAFT_CREATED`). |
| `POST /api/evaluations/[id]/submit` | Assigned `evaluator === auth.user._id` | `{ lockVersion, criteriaResponses?, strengths?, ... }` | Enforces cycle window (`422` if expired unless override), verifies all fixed + locked `customGoals` criteria rated & required evidence attached, runs `scoringEngine` (`roundHalfUp`), sets `normalizedScore`, `score`, `overallScore`, `configSnapshot`, `submittedAt`, `status: 'submitted'`, syncs `EvaluationAssignment.raters[]` atomically via `withTransaction`. Writes `AuditLog` (`EVALUATION_SUBMITTED`). |
| `POST /api/evaluations/[id]/review` | Scoped Reviewer (`orgSnapshot` manager / `admin`) — **NEVER `evaluator === actor` or `evaluatee === actor`** | `{ lockVersion, decision: 'request_revision' \| 'approve' \| 'reject', comments: string, reason?: string }` | Enforces separation of duties (`403`). On `request_revision`, appends `revisionHistory` -> `revision_requested`. On `reject`, marks `status: 'rejected', superseded: true` (`COR-10`) so replacement rater can submit without `11000` conflict. On `approve`, locks evaluation (`immutable`) & checks if assignment is `ready_for_review`. Writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/approve-step` (`COR-09`) | Resolved `assignedApproverIds` or authorized `delegatedTo` / `admin` override — **NEVER `evaluatee` or component `evaluator`** | `{ lockVersion, stepOrder, decision: 'approve' \| 'request_revision' \| 'reject', comments: string, returnComponentKeys?: [string] }` | Validates sequential `stepOrder` (prior steps must be `approved`), blocks self-approval (`403`), enforces `lockVersion` (`409`), records actor/comments/timestamp in `approvalSteps[]`. Advances `under_review -> approved` once final step approves, or returns selected components to `revision_requested`. Writes `AuditLog` (`EVALUATION_APPROVAL_STEP_DECIDED`). |
| `POST /api/evaluation-assignments/[id]/finalize` | Authorized Final Approver / `admin` (never `evaluatee` or sole evaluator) | `{ lockVersion, comments?: string }` | Verifies all `approvalSteps[]` approved (or 1-step authorized approver if `approvalChainTemplate` empty & HR single-step configured) and required components complete; executes `scoringEngine.computeComposite()`; freezes `finalScoreSummary` (with `includedEvaluationIds[]`, `performanceBand: null` if unconfigured); transitions assignment + approved child evaluations to `finalized`. Writes `AuditLog` (`EVALUATION_FINALIZED`). |
| `POST /api/evaluation-assignments/[id]/appeal` | Evaluatee only | `{ lockVersion, reason, disputedComponentKeys?, supportingEvidenceIds? }` | Allowed ONLY when `cycle.appealConfig.enabled === true`, `overallStatus === 'finalized'`, and `now <= finalizedAt + windowDays`. Writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/resolve-appeal` | `admin` / designated `adjudicatorRule` authority | `{ lockVersion, decision: 'upheld' \| 'denied', resolutionNotes, adjustedCompositeScore? }` | Preserves immutable original `Evaluation` & `finalScoreSummary.originalCompositeScore`; records adjustment cleanly on `EvaluationAssignment.appeal`; transitions `appealed -> appeal_resolved`. Writes `AuditLog`. |
| `POST /api/evaluations/import-component` | `admin` (only when `cycle.enableStudentEvaluation === true`, `DEC-08`) | `{ cycleId, componentKey, records: [{ employeeId, rawScore, sampleSize, referenceNote }] }` | Max 500 rows/request; returns row-level validation/acceptance report (`501`/`403` disabled while `DEC-08` unapproved). |

---

### 2.5 Private Supporting Evidence (`/api/evaluation-evidence`, `COR-07`, `COR-13`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `POST /api/evaluation-evidence` | Assigned rater or evaluatee (own self/appeal) | `multipart/form-data`: `file`, `assignmentId`, `evaluationId?`, `criterionKey` | Validates MIME, magic bytes, per-file/per-assignment quotas; computes `sha256`; stores via `EvidenceStorageProvider` (`storage/uploads/evidence/...` dev or private S3 bucket prod — NEVER `public/`); compensating storage delete on DB error. Writes `AuditLog`. |
| `GET /api/evaluation-evidence/[id]` | `uploadedBy`, scoped reviewer/manager (`orgSnapshot`), `admin`. **Strictly `403` if evaluatee requests peer evaluation evidence!** | — | Streams via `EvidenceStorageProvider.getObjectStream` with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`. Audits confidential downloads. |
| `DELETE /api/evaluation-evidence/[id]` | `uploadedBy` or `admin` | — | Allowed ONLY while linked evaluation is `draft`/`revision_requested` (`409` once submitted/approved/finalized). |

---

### 2.6 Reporting & Server-Side Exports (`/api/reports`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/reports/evaluations/summary` | `Team.leader` / `team-leader` (`orgSnapshot.team`), `Department.manager` (`ancestors`), `admin` | `?cycleId=...&departmentId=...&teamId=...&employeeCategory=...` | Cycle completion funnels (`schemaVersion: 2` strictly) + official score distributions (`finalized`/`appeal_resolved` only). Suppresses score averages if `minGroupSizeForStats` configured and group `< threshold`. |
| `GET /api/reports/evaluations/employee/[id]` | Evaluatee (own released/finalized only), scoped unit manager, `admin` | `?cycleId=...` | Official transcript DTO with peer identities, timestamps, and peer evidence redacted for evaluatees. |
| `POST /api/reports/evaluations/export` | Role & `orgSnapshot` gated | `{ cycleId, reportType, targetId?, format: 'pdf' \| 'csv' }` | Server-generates UTF-8/Ethiopic `application/pdf` (`pdfkit` + Noto Sans Ethiopic in Phase 04E) or CSV (`=,+,-,@,\t,\r` formula-injection neutralized). Logs `EVALUATION_REPORT_EXPORTED`. |

---

## 3. Legacy Security Hardening & Deprecation Transition (`COR-06`, `COR-11`)

### 3.1 Immediate Legacy PDF Endpoint Hardening (Phase 04B — `COR-06`)
Before new Phase 04 features launch, [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js) MUST be hardened in **Phase 04B**:
1. **Authentication & Role Authorization:** `requireAuth()`; `team_performance` restricted to `['admin', 'team-leader']` + `Team.leader` / `Department.manager`; `department_performance` restricted to `admin` or matching `Department.manager` (`ancestors` aware); `user_performance` restricted to self (`approved` only) or authorized unit manager / `admin`.
2. **Status Filtering & Evaluator Redaction:** For non-admin callers on `user_performance`, filter strictly `status: 'approved'` (never `draft`, `submitted`, `rejected`) and **strip `evaluator` name/email completely on `peer` evaluations** (`evaluator: null`). Fix `team_performance`/`department_performance` `$or` leak to match `evaluatee` unit membership ONLY (`AUD-12`).
3. **Export Availability & Audit:** Write `AuditLog` (`EVALUATION_REPORT_EXPORTED`) on report data retrieval; if client requests an unsupported binary PDF download from the legacy route, return explicit `501 Not Implemented` (`{ error: 'Binary PDF export available in /api/reports/evaluations/export (Phase 04E)' }`) rather than exposing unredacted JSON.

### 3.2 Six-Step Legacy Endpoint Deprecation Plan (`COR-11`)

| Legacy Endpoint | Consumers Identified | Replacement Endpoint | Safe Removal / `410 Gone` Gate (Phase 04D+) |
|---|---|---|---|
| `POST /api/self-evaluation/submit` | `app/employee/self-evaluation-form/page.jsx`, `components/forms/ SelfEvaluationForm.jsx` | `POST /api/evaluations/save-draft` + `/submit` | Kept isolated to `schemaVersion: 1` during Phases 04B–04C. **Returns `410 Gone` ONLY in Phase 04D** after: (1) new Employee Evaluation Hub verified in E2E, (2) zero UI callers remain in repo (`grep` check), (3) `scripts/check-legacy-traffic` shows 0 legitimate hits over compatibility window. |
| `POST /api/peer-evaluation/submit` | `app/employee/peer-evaluation/page.jsx`, `components/forms/PeerSelectionTable.jsx` | `POST /api/evaluations/save-draft` + `/submit` | Same 6-step gate as above: UI remains working through Phase 04C; deprecated (`410`) only after Phase 04D peer UI + E2E verification pass. |
| `GET /api/employee/evaluation-results` | `app/employee/employee-result/page.jsx` | `GET /api/reports/evaluations/employee/[id]` | Upgraded to read `schemaVersion: 2` finalized results first (returning legacy archive DTO only via explicit `/legacy` opt-in). Deprecated in Phase 04E once `employee-result` UI migrates. |
| `GET /api/evaluations` & `POST /[id]/approve` | `app/report/page.jsx`, `app/team-leader/board/page.jsx` | Phase 04 v2 `/api/evaluations` + `/review` + `/approve-step` | Hardened immediately in **Phase 04B** (visibility redaction, self-approval block `403`, `AuditLog`). |
| `GET /api/admin/reports?type=performance` | `app/admin/reports/page.jsx` | `GET /api/reports/evaluations/summary` | Replaced in **Phase 04E** alongside Admin Reports UI upgrade. |

