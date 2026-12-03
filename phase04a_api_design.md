# Phase 04A — Target API Design & Legacy Migration Specification (ASTU-EPMS)

**Phase:** Phase 04A — Audit and Architecture Design (Read-Only)  
**Conventions:** Matches existing Next.js 15 App Router patterns (`requireAuth`, `apiError`, `handleApiError`, `getCorrelationId`, `recordAudit`, `isValidObjectId`, bounded pagination).

---

## 1. Common API Contracts & Security Guarantees

1. **Authentication & Session:** Every route invokes `requireAuth()` (verifying active account, `approvalStatus === 'approved'`, valid role).
2. **Error Envelope:** Standard `{ error: string, code?: string, details?: any }` using `400` (malformed JSON/ID), `401` (unauthenticated), `403` (RBAC/scope/separation-of-duties violation), `404` (not found), `409` (duplicate submission, immutable finalized record, concurrency conflict), `422` (domain/scale/weight/window validation failure).
3. **Server-Derived Actor & Integrity:** `evaluator`, `uploadedBy`, and `approvedBy` are ALWAYS derived from `auth.user._id`—never accepted from client payloads. Criterion weights and rating scales are ALWAYS resolved server-side from the frozen template snapshot.
4. **Correlation & Audit:** Every state-changing request captures `correlationId = getCorrelationId(request)` and writes an append-only `AuditLog` entry before returning success.

---

## 2. API Endpoint Catalog

### 2.1 Evaluation Templates (`/api/evaluation-templates`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-templates` | `admin`, `team-leader` (published only for leaders) | `?status=published&category=academic&includeRetired=false&page=1&limit=20` | Paginated list of template summaries (`templateKey`, `version`, `name`, `applicableCategories`, `status`, `components` summary). |
| `POST /api/evaluation-templates` | `admin` | `{ templateKey, name, description, applicableCategories, applicableEmploymentTypes, applicableUnitTypes, ratingScale, components, performanceBands, missingComponentPolicy, approvalChainTemplate }` | Creates `version: 1` (or `latest + 1` if `templateKey` exists) in `status: 'draft'`. Validates component weights sum to `100`, criterion weights sum to `100` per component, and bands cover `0..100` cleanly (`422` otherwise). Writes `AuditLog`. |
| `GET /api/evaluation-templates/[id]` | `admin`, `team-leader` | — | Full template definition including sections, criteria, anchors, and bands. |
| `PATCH /api/evaluation-templates/[id]` | `admin` | Partial template draft fields | Updates draft template ONLY. Returns `409` if `status !== 'draft'`. |
| `POST /api/evaluation-templates/[id]/publish` | `admin` | `{}` | Validates full mathematical completeness (weights, non-overlapping bands, scale anchors), freezes template (`status: 'published'`), records `publishedBy`/`publishedAt` and `AuditLog` (`EVALUATION_TEMPLATE_PUBLISHED`). |
| `POST /api/evaluation-templates/[id]/clone` | `admin` | `{}` | Creates next `version` in `draft` status from an existing published/retired template so admins can evolve policy safely without altering history. |

---

### 2.2 Evaluation Cycles (`/api/evaluation-cycles`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-cycles` | Authenticated (`employee` sees `active`/`closed` cycles they are enrolled in; `team-leader` sees cycles with team assignments; `admin` sees all) | `?status=active&cycleType=semester&page=1&limit=20` | Paginated cycles with caller-relevant window dates and progress summary. |
| `POST /api/evaluation-cycles` | `admin` | `{ code, name, cycleType, periodStart, periodEnd, selfEvalWindow, peerEvalWindow, supervisorEvalWindow, reviewWindow, appealWindowDays, eligibilityRules, templateBindings, visibilityPolicy }` | Creates cycle in `draft`. Validates window chronological ordering and verifies every bound `templateId` is `published`. Writes `AuditLog`. |
| `GET /api/evaluation-cycles/[id]` | Scoped authenticated | — | Cycle details + unit/role-scoped completion counts. |
| `PATCH /api/evaluation-cycles/[id]` | `admin` | Window extensions, bindings (only before enrollment/lock) | Updates cycle configuration; extending closed windows writes `EVALUATION_CONFIG_CHANGED` `AuditLog` with before/after diff. |
| `POST /api/evaluation-cycles/[id]/launch` | `admin` | `{ dryRun?: boolean }` | Transitions `draft/scheduled -> active`. Resolves eligible employees using `User` + `EmploymentAssignment` + `eligibilityRules`, matches templates, captures immutable `orgSnapshot` & `templateSnapshot`, and bulk-creates `EvaluationAssignment` records (plus automatic `self` and `supervisor` rater entries). When `dryRun: true`, returns match count and unmatched-category warnings without DB writes! |
| `POST /api/evaluation-cycles/[id]/transition` | `admin` | `{ action: 'lock_review' \| 'reopen' \| 'close' \| 'archive', reason: string }` | State-machine transition with preconditions (e.g., `close` warns/blocks if pending appeals exist unless forced with reason). Writes `AuditLog`. |

---

### 2.3 Evaluation Assignments & Rater Roster (`/api/evaluation-assignments`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluation-assignments` | `employee` (own assignment only), `team-leader` (`orgSnapshot.team`), Unit Head (`orgSnapshot.departmentAncestors`), `admin` (all) | `?cycleId=...&status=...&departmentId=...&teamId=...&evaluateeId=...&page=1&limit=50` | Lists cycle assignments scoped strictly by point-in-time `orgSnapshot`. Peer rater identities in `raters[]` are **stripped** when caller is the `evaluatee` and `visibilityPolicy.peerAnonymity === 'anonymous'`. |
| `GET /api/evaluation-assignments/my-inbox` | All authenticated users | `?cycleId=...` | Returns two distinct arrays for the logged-in user: (1) `myAppraisal` (own evaluatee assignment + my self-eval status), and (2) `assignedToEvaluate` (pending/in-progress `self`, `peer`, `supervisor`, and `review` duties across active cycles). |
| `GET /api/evaluation-assignments/[id]` | Evaluatee (redacted per visibility policy), assigned raters (own component view), unit manager (`orgSnapshot`), `admin` | — | Full dossier view. **Never leaks raw draft/unreleased supervisor/peer evaluations to evaluatee.** |
| `POST /api/evaluation-assignments/[id]/peers` | `admin`, `team-leader` (`orgSnapshot.team`), Unit Head (`orgSnapshot.departmentAncestors`) | `{ peerIds: [ObjectId] }` | Validates peers are active, excludes `evaluatee`, checks min/max peer counts from `templateSnapshot`, updates `raters[]`, writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/override` | `admin` | `{ action: 'exempt_component' \| 'exempt_assignment' \| 'extend_deadline' \| 'reassign_supervisor', componentKey?: string, newSupervisorId?: ObjectId, extendedDueAt?: Date, reason: string }` | Handles mid-cycle transfers, leave exemptions, and HR deadline extensions cleanly with mandatory reason + `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/acknowledge` | Evaluatee only (`evaluatee === auth.user._id`) | `{ comments?: string }` | Records employee acknowledgment after `approved`/`finalized`. Writes `AuditLog`. |

---

### 2.4 Evaluation Submission, Scoring & Workflow Transitions (`/api/evaluations`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/evaluations` | Role + visibility gated | `?cycleId=...&assignmentId=...&evaluationType=...&status=...&mine=true` | Replaces unsafe legacy `GET /api/evaluations`: evaluates `auth.user` role; **blocks evaluatees from reading `peer` evaluator identities or `draft`/`submitted`/`rejected` evaluations written about them**; supports `mine=true` for "evaluations I wrote". |
| `GET /api/evaluations/[id]` | Evaluator (if own evaluation), scoped Reviewer/Manager (`orgSnapshot`), `admin`, or Evaluatee (ONLY if released & peer identity redacted) | — | Returns evaluation details with frozen criteria definitions and linked `EvaluationEvidence` metadata. |
| `POST /api/evaluations/save-draft` | Assigned evaluator for `assignmentId + componentKey` only | `{ assignmentId, componentKey, criteriaResponses: [{ criterionKey, rawRating, comment, evidenceIds }], strengths, areasForImprovement, recommendations }` | **Idempotent upsert** for `draft` / `revision_requested` evaluation. Validates window open, verifies caller is assigned rater in `EvaluationAssignment.raters[]`, runs `scoringEngine` preview, persists `rawRating`, `normalizedScore`, and `configSnapshot`. Rejects if `status` is `submitted`/`approved`/`finalized` (`409`). |
| `POST /api/evaluations/[id]/submit` | Assigned evaluator (`evaluator === auth.user._id`) | `{ criteriaResponses?, strengths?, ... }` (or finalizes existing draft) | Enforces cycle submission window (`422` if expired unless override), validates **all required criteria rated** and **mandatory evidence attached** (`422`), executes `scoringEngine` authoritatively, transitions `draft/revision_requested -> submitted`, updates `EvaluationAssignment.raters[]`, checks if assignment is now `ready_for_review`, writes `AuditLog`. Prevents duplicate submission (`409`). |
| `POST /api/evaluations/[id]/review` | Scoped Reviewer (`team-leader` / Unit Manager via `orgSnapshot` / `admin`) — **NEVER `evaluator === actor` or `evaluatee === actor`** | `{ decision: 'request_revision' \| 'approve' \| 'reject', comments: string, reason?: string }` | Replaces `/api/evaluations/[id]/approve` with full separation-of-duties (`403` if self-approval attempted), appends `revisionHistory` on `request_revision` (`status -> revision_requested`), locks score & triggers `EvaluationAssignment` composite recomputation on `approve`, writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/finalize` | Authorized Final Approver (Unit Head / HR `admin`, **never evaluatee or sole evaluator**) | `{ comments?: string }` | Verifies all required components `approved` (or valid `missingComponentPolicy`), runs final composite `scoringEngine.computeComposite()`, snapshots `finalScoreSummary`, transitions assignment & child evaluations to `finalized`, opens appeal window, writes `AuditLog` (`EVALUATION_FINALIZED`). |
| `POST /api/evaluation-assignments/[id]/appeal` | Evaluatee only (`evaluatee === auth.user._id`) | `{ reason: string, disputedComponentKeys?: [string], supportingEvidenceIds?: [ObjectId] }` | Allowed ONLY while `overallStatus === 'finalized'` and within `appealWindowDays`. Transitions `finalized -> appealed`. Writes `AuditLog`. |
| `POST /api/evaluation-assignments/[id]/resolve-appeal` | `admin` (or designated Appeals Authority) | `{ decision: 'upheld' \| 'denied', resolutionNotes: string, adjustedCompositeScore?: number, adjustedComponentScores?: Mixed }` | Preserves original `finalScoreSummary`, records immutable amendment in `appeal` subdocument, recalculates `performanceBand`, transitions `appealed -> appeal_resolved`, writes `AuditLog`. |
| `POST /api/evaluations/import-component` | `admin` (or scoped QA officer) | `{ cycleId, componentKey: 'student_import', records: [{ employeeId, rawScore, sampleSize, referenceNote }] }` | Batch-imports verified external scores (e.g., academic student evaluations if ASTU requires it in Gap REQ-06), validating employee enrollment & writing per-record `AuditLog`. |

---

### 2.5 Supporting Evidence Uploads (`/api/evaluation-evidence`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `POST /api/evaluation-evidence` | Assigned evaluator or evaluatee (for self-eval / appeal) | `multipart/form-data`: `file`, `assignmentId`, `evaluationId?`, `criterionKey` | Reuses magic-byte validation (`PDF`, `PNG`, `JPEG`, `WEBP`, optional `DOCX` if approved), enforces size cap (e.g., `10MB` configurable), computes `sha256`, stores in private non-public storage (`storage/uploads/evidence/<uuid>.<ext>`), returns `EvaluationEvidence` ID. |
| `GET /api/evaluation-evidence/[id]` | Strictly authorized (`uploadedBy`, scoped reviewer/manager via `orgSnapshot`, `admin`, or evaluatee only when allowed) | — | Streams file with `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment` (never raw `public/` URL). |
| `DELETE /api/evaluation-evidence/[id]` | `uploadedBy` or `admin` | — | Soft-deletes evidence ONLY while linked evaluation/appeal is still mutable (`draft`/`revision_requested`). Returns `409` once submitted/approved. |

---

### 2.6 Reporting & Official Exports (`/api/reports`)

| Method & Route | Roles / Scope | Request / Query | Response & Behavior |
|---|---|---|---|
| `GET /api/reports/evaluations/summary` | `team-leader` (team snapshot), Unit Head (`ancestors` snapshot), `admin` (university) | `?cycleId=...&departmentId=...&teamId=...&employeeCategory=...` | Real cycle analytics: completion rates by unit/category, status funnel counts, score averages, and rating band distribution (enforcing `minGroupSizeForStats` anonymity threshold on score distributions). |
| `GET /api/reports/evaluations/employee/[id]` | Evaluatee (own released/finalized only), scoped unit manager, `admin` | `?cycleId=...` | Official structured performance transcript JSON (replaces broken `/api/employee/evaluation-results`), hiding peer identities and draft/unapproved scores from evaluatees. |
| `POST /api/reports/evaluations/export` | Role & scope gated | `{ cycleId, reportType: 'employee_transcript' \| 'unit_summary' \| 'cycle_audit', targetId?, format: 'pdf' \| 'csv' }` | Server-generates binary PDF (`application/pdf`) or sanitized CSV (`text/csv` with formula-injection protection) and logs `EVALUATION_REPORT_EXPORTED` to `AuditLog`. |

---

## 3. Legacy Endpoint Coexistence & Deprecation Plan

| Legacy Endpoint | Defect Observed in Audit | Phase 04 Disposition |
|---|---|---|
| `POST /api/self-evaluation/submit` | Uses `t.no` as `weight`, `t.rank` (1–4) as `score`, no duplicate/cycle check | **Deprecate (`410 Gone` or Feature-Flagged Adapter):** In Phase 04B/C, update UI to use `POST /api/evaluations/save-draft` + `POST /api/evaluations/[id]/submit`. Return `410` with migration pointer once new UI ships. |
| `POST /api/peer-evaluation/submit` | Saves `rank` into `0–100` `score`, no duplicate/pairing check, uses `User.team` | **Deprecate:** Replace with explicit `EvaluationAssignment` peer inbox + `POST /api/evaluations/[id]/submit`. |
| `GET /api/employee/evaluation-results` | Ignores cycles, averages unapproved evaluations, hardcodes `70/15/15` | **Upgrade / Adapter:** Require optional `?cycleId=...`; if omitted, select latest `finalized` cycle assignment from `EvaluationAssignment` (`schemaVersion: 2`), never mixing legacy/unapproved scores. |
| `GET/POST /api/evaluations` | Exposes peer evaluator names to evaluatee; `POST` lacks assignment/cycle/template | **Harden Immediately:** Enforce visibility redaction on `GET` (`peer` evaluator stripped for evaluatees; unapproved hidden); route `POST` legacy calls through `schemaVersion: 1` guard or require `assignmentId`. |
| `POST /api/evaluations/[id]/approve` | Allows self-approval by `team-leader`; no `AuditLog` | **Harden / Delegate:** Route internally to new `review` guard blocking `evaluator === actor` and `evaluatee === actor`, and writing `AuditLog`. |
| `GET /api/admin/reports?type=performance` | Returns placeholder message and login counts | **Replace Implementation:** Query `EvaluationCycle` + `EvaluationAssignment` real completion & band metrics. |
| `POST /api/reports/generate-pdf` | Returns JSON instead of PDF; leaks unapproved & peer evaluator names | **Fix Scope & Delegate:** Redact confidential peer/draft data immediately, and point UI exports to binary `POST /api/reports/evaluations/export`. |
| `POST /api/tasks` & `/api/employee/tasks` | Used by `AdminEvaluationForm` (`70%`) / `AdminEvaluationBehavioral` (`10%`) where scores are discarded | **Decouple:** Keep `Task` strictly for operational work tasks; move supervisor/peer/self appraisal forms completely onto `EvaluationAssignment` + `Evaluation`. |
