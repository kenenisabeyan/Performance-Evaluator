# Phase 04A — Prioritized Architecture Corrections Register (ASTU-EPMS)

**Phase:** Phase 04A — Architecture Review & Validation (Read-Only)  
**Purpose:** Provide a concrete, prioritized list of every contradiction, missing invariant, security/privacy gap, migration risk, and roadmap defect identified across the five Phase 04A deliverables, together with exact required resolutions prior to Phase 04B execution.

---

## Priority Legend
- **P0 — Critical Blocker:** Breaks runtime validation, corrupts scores, violates Owner Baselines (`DEC-01`–`DEC-09`), or blocks core multi-tier authorization. Must be corrected in architecture docs before Phase 04B begins.
- **P1 — High Severity:** Causes workflow gaps, missing API endpoints, transaction race conditions, peer anonymity leaks, or unsafe deprecation/migration timing.
- **P2 — Medium Severity:** Improves determinism, storage/PDF readiness, audit completeness, and testable roadmap acceptance gates.

---

## 1. P0 — Critical Corrections Required Before Phase 04B

### COR-01 — Expand `AuditLog.targetEntity` Enum & Complete `AUDIT_ACTIONS`
- **References:** `phase04a_target_architecture.md` §9 (line 319); `phase04a_implementation_roadmap.md` §2 Phase 04B item 2; [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js#L59-L63).
- **Issue:** [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js#L59-L63) limits `targetEntity` strictly to `['User', 'Department', 'Team', 'EmploymentAssignment', 'Evaluation', 'Task']`. The target architecture updates `AUDIT_ACTIONS` but omits updating `targetEntity`, which would cause `recordAudit()` to fail Mongoose validation on every cycle, template, assignment, and evidence operation.
- **Required Resolution:** Explicitly expand `AuditLog.targetEntity` in Phase 04B specs to include `'EvaluationCycle'`, `'EvaluationTemplate'`, `'EvaluationAssignment'`, and `'EvaluationEvidence'`. Add missing `AUDIT_ACTIONS`: `'EVALUATION_DRAFT_CREATED'`, `'EVALUATION_REJECTED'`, `'EVALUATION_PEER_ASSIGNED'`, `'EVALUATION_OVERRIDE_APPLIED'`, `'EVALUATION_ACKNOWLEDGED'`, `'EVALUATION_TEMPLATE_CREATED'`, `'EVALUATION_TEMPLATE_RETIRED'`.

### COR-02 — Scope `Evaluation.js` Legacy `pre('save')` Hook & `criteria.score` Validator for `schemaVersion: 2`
- **References:** `phase04a_target_architecture.md` §3.4 & §5.1; [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L47-L107).
- **Issue:** `models/Evaluation.js` mandates `criteria[].score` (`required: true`) and runs `pre('save')` calculating `overallScore = Math.round(...)`. If unguarded, `schemaVersion: 2` draft saves with partially filled criteria will fail validation, and `Math.round` will silently overwrite `scoringEngine`'s configured decimal precision (`roundingPrecision`). Also §3.4 line 157 mistakenly mentions `'appeal_resolved'` on `Evaluation`, whereas `'appeal_resolved'` belongs only on `EvaluationAssignment.overallStatus`.
- **Required Resolution:** Specify in `phase04a_target_architecture.md` §3.4 that:
  1. When `this.schemaVersion === 2`: bypass legacy `pre('save')` scoring math (relying strictly on `scoringEngine`), make `criteria[].score` optional on `draft` (mirrored from `normalizedScore` upon scoring), and auto-populate `evaluationPeriod` from `EvaluationCycle.periodStart/periodEnd`.
  2. Fix §3.4 immutability note to reference `EvaluationAssignment.appeal` amendments rather than non-existent `Evaluation.status = 'appeal_resolved'`, preserving `Evaluation` v2 immutable once `'approved'` or `'finalized'`.

### COR-03 — Allow Unconfigured `performanceBands`, Appeal Windows, and Thresholds (Align with `DEC-07`, `DEC-09`)
- **References:** `phase04a_target_architecture.md` §3.1 (line 67), §3.2 (line 94), §8 (line 307); `phase04a_api_design.md` §2.1 (lines 24, 27); `phase04a_implementation_roadmap.md` §3 item 3.
- **Issue:** Publishing a template validates `"bands cover 0..100 cleanly"`, which blocks publishing templates while grading bands are intentionally unconfigured (`DEC-07`). Additionally, hardcoded defaults (`appealWindowDays: 10`, `minGroupSizeForStats: 3`) contradict `DEC-09` and `REQ-17`.
- **Required Resolution:**
  1. Allow `EvaluationTemplate.performanceBands` to be empty (`[]`) on create and publish. Validate band continuity/non-overlap **only when `performanceBands.length > 0`**. `scoringEngine` returns `performanceBand: null` when `performanceBands` is empty.
  2. Replace `appealWindowDays: 10` with `appealConfig: { enabled: Boolean (default false), windowDays: Number (default null), adjudicatorRule: String (default null) }`. When `enabled: true`, require explicit `windowDays >= 1` (`422` otherwise).
  3. Set `minGroupSizeForStats` default to `null` (or require explicit HR cycle setting) with explicit handling documented.

### COR-04 — Reconcile Multi-Level Org Scope With Strict 3-Role Auth (`DEC-01`) & `middleware.js`
- **References:** `phase04a_target_architecture.md` §6.2, §6.3, §7 (`Unit Manager / Dept Head / Dean*`); `phase04a_api_design.md` §2.3–§2.6; [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js#L27-L42); [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js#L87-L121).
- **Issue:** Under `DEC-01`, `User.role` stays strictly `['admin', 'team-leader', 'employee']`. Currently, `middleware.js` blocks `'employee'` from `/team-leader/**`, and `assertTeamScope` requires `actor.team` to be non-null. Thus a Department Manager or Dean whose `User.role` is `'employee'` or a `'team-leader'` managing child departments without a single `actor.team` is locked out.
- **Required Resolution:**
  1. Remove `"Dept Head / Dean"` pseudo-role ambiguity from authorization tables and define exact runtime org-authority resolution via `lib/authz.js` using the 3 roles + database leadership links:
     - `isTeamLeaderOf(actor, orgSnapshot)` (`Team.leader === actor._id` or (`actor.role === 'team-leader'` & `actor.team === orgSnapshot.team`))
     - `isDepartmentManagerOf(actor, orgSnapshot)` (`Department.manager === actor._id` for any unit in `[orgSnapshot.department, ...orgSnapshot.departmentAncestors]`)
     - `isDirectSupervisorOf(actor, orgSnapshot)` (`orgSnapshot.supervisor === actor._id`)
  2. Define unified evaluation UI route namespaces (e.g., `/evaluations/team` or allowing `Department.manager` access on `/evaluations/unit` under `/employee` or `/evaluations` middleware matcher without relaxing `/admin/*`).
  3. Reconcile `POST /api/evaluations/import-component` (`DEC-08`): keep student evaluation disabled by default (`featureFlag` / `admin`-only until ASTU authorizes a specific QA/Registrar workflow).

### COR-05 — Enforce `DEC-02` Pre-Migration Evidence Gates & Non-Backfill Query Isolation
- **References:** `phase04a_target_architecture.md` §10; `phase04a_implementation_roadmap.md` §2 (Phase 04B item 2, Phase 04E item 3), §3 item 2; `phase04a_requirements_gap_analysis.md` `REQ-18`.
- **Issue:** Docs assume `scripts/migrate-phase04.mjs` will tag existing `Evaluation` and `Task` docs with `schemaVersion: 1` without requiring `DEC-02`'s mandatory pre-migration inspection, and never specify `{ schemaVersion: { $ne: 2 } }` query discipline before migration runs.
- **Required Resolution:**
  1. Explicitly forbid running any `schemaVersion` backfill in Phase 04B/04E until a **read-only pre-migration audit** produces: (a) `Evaluation` & `Task` collection counts, (b) status & type breakdown, (c) anonymized representative record inspection confirming `score`/`weight` state, (d) verified DB backup, (e) dry-run migration output, and (f) tested rollback procedure.
  2. Mandate that ALL Phase 04 queries filter `{ schemaVersion: 2 }` strictly, while Legacy Archive views query `{ schemaVersion: { $ne: 2 } }` so coexistence works safely with **zero writes to historical documents**.

---

## 2. P1 — High-Severity Corrections (Security, Data Integrity, API & Concurrency)

### COR-06 — Harden `/api/reports/generate-pdf` Privacy Leak in Phase 04B (Not Phase 04E)
- **References:** `phase04a_existing_system_audit.md` (`AUD-10`, `AUD-15`); `phase04a_api_design.md` §3 line 104; `phase04a_implementation_roadmap.md` Phase 04B item 5 vs Phase 04E.
- **Issue:** [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js#L71-L78) currently returns `draft`/`rejected` evaluations and populated `evaluator` names/emails to employees. Deferring its fix to Phase 04E leaves an active confidentiality bug open during Phases 04B–04D.
- **Required Resolution:** Move immediate privacy/status redaction on `/api/reports/generate-pdf` into **Phase 04B** alongside `/api/evaluations` and `/api/evaluations/[id]/approve` hardening.

### COR-07 — Specify Peer Anonymity vs. Confidentiality Boundaries & `minPeersForAggregate` Enforcement
- **References:** `phase04a_target_architecture.md` §3.1, §7, §8; `phase04a_api_design.md` §2.3, §2.5, §2.6; `DEC-03`.
- **Issue:** Docs use `"REDACTED"` without distinguishing anonymity from confidentiality, omit peer-uploaded evidence anonymity protection, and omit defining what happens when submitted peer count `< minPeersForAggregate`.
- **Required Resolution:** Add an explicit **Anonymity vs. Confidentiality Architecture Section** in `phase04a_target_architecture.md`:
  1. Strip `evaluator`, submission timestamps, rater ordering, and peer-uploaded `EvaluationEvidence` (`uploadedBy`, filenames) from all evaluatee-accessible DTOs (`GET /api/evaluation-assignments`, `/api/evaluations`, `/api/reports/evaluations/employee/[id]`).
  2. Restrict `/api/evaluation-evidence/[id]` so evaluatees can NEVER download evidence attached to `peer` evaluations (and optionally `supervisor` notes if hidden by policy).
  3. Define exact `minPeersForAggregate` behavior: when `completedPeers < minPeersForAggregate`, suppress individual peer breakdown & comments from evaluatee view (showing only redacted status or suppressed count note) and clearly document the statistical inference limitation when team size is small (`<= 2` peers).

### COR-08 — Add Missing Schema Fields & API Endpoints (`customGoals`, `approve-step`, `legacy`, `blindSupervisorUntilSelfSubmitted`)
- **References:** `phase04a_target_architecture.md` §3.2, §3.3, §6.3, §10; `phase04a_api_design.md` §2.3, §2.4; `phase04a_implementation_roadmap.md` Phase 04C Deliverable 2.
- **Issue:** Multiple designed features lack matching schema/API contracts.
- **Required Resolution:** Update `phase04a_target_architecture.md` and `phase04a_api_design.md` to add:
  1. `EvaluationAssignment.customGoals[]` (`{ criterionKey, title, description, weight, status, definedBy, approvedBy }`) + `PUT /api/evaluation-assignments/[id]/goals`.
  2. `POST /api/evaluation-assignments/[id]/approve-step` to execute multi-level `approvalSteps[]` transitions (`ready_for_review -> under_review -> approved`) with separation-of-duties enforcement before `finalize`.
  3. `GET /api/evaluations/legacy` (read-only, RBAC-scoped, badged legacy archive).
  4. Explicit server-side redaction rule in `GET /api/evaluations` and `GET /api/evaluation-assignments/[id]` enforcing `visibilityPolicy.blindSupervisorUntilSelfSubmitted` (hiding `self` rating values from supervisor until supervisor submits, and vice versa).

### COR-09 — Fix Optimistic Concurrency Naming & Specify Multi-Document Transaction Strategy
- **References:** `phase04a_target_architecture.md` §3.3 (line 129), §3.4, §9 (line 316).
- **Issue:** §3.3 calls the field `version`, §9 calls it `lockVersion`; `Evaluation` lacks optimistic concurrency; and multi-collection writes (`Evaluation` + `EvaluationAssignment` + `AuditLog`) have no transaction/compensation design.
- **Required Resolution:** Standardize on `lockVersion: { type: Number, default: 0 }` across `EvaluationAssignment`, `Evaluation`, and `EvaluationCycle` (checked via atomic `findOneAndUpdate({ _id, lockVersion }, { $inc: { lockVersion: 1 }, ... })` returning `409 Conflict` on mismatch). Define a `withOptionalTransaction(async (session) => ...)` helper that uses MongoDB Replica Set sessions in production and ordered compensating guards / idempotent reconciliation in standalone single-node development MongoDB.

### COR-10 — Resolve `Evaluation` Unique Index Conflict With `rejected` Replacement Flows
- **References:** `phase04a_target_architecture.md` §3.4 (line 156) & §6.2 (line 254).
- **Issue:** Unique partial index `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `{ schemaVersion: 2, isActive: true }` blocks creating a replacement evaluation if a `rejected` evaluation remains `isActive: true`.
- **Required Resolution:** Clarify the state semantics: use `revision_requested` whenever the *same* evaluator must revise and resubmit (preserving one `Evaluation` document + `revisionHistory[]`); only set `status: 'rejected'` AND `superseded: true` / `isActive: false` (retaining reference in `AuditLog` and `EvaluationAssignment.rejectedEvaluationIds[]`) if an evaluator is replaced, or exclude `superseded: true` in the unique partial index (`partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: { $ne: true } }`).

### COR-11 — Align Legacy Endpoint Deprecation Timeline Across API Design & Roadmap
- **References:** `phase04a_api_design.md` §3 (lines 98–99); `phase04a_implementation_roadmap.md` Phase 04D Deliverable 4.
- **Issue:** `api_design.md` mentions deprecating `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` (`410`) in `"Phase 04B/C"`, while the UI only migrates in `Phase 04D`.
- **Required Resolution:** Align both documents: keep legacy UI submission endpoints isolated to `{ schemaVersion: 1 }` (never creating Phase 04 cycle records) or immediately add server-side weight/rank validation safeguards in Phase 04B, and return `410 Gone` ONLY in **Phase 04D** once the new UI workspaces are live.

---

## 3. P2 — Medium-Severity Refinements (Scoring Precision, Storage, PDF, Roadmap)

### COR-12 — Deterministic Floating-Point Rounding & Mixed-Scale Overrides in `scoringEngine`
- **References:** `phase04a_target_architecture.md` §3.2 & §5.1.
- **Issue:** Intermediate rounding order and mixed component scales (e.g., 1–4 Likert vs 0–100 `external_import`) are underspecified.
- **Required Resolution:**
  1. Allow optional per-component `ratingScale` override on `ComponentSchema` (defaulting to template `ratingScale`).
  2. Define explicit basis-point / deterministic decimal arithmetic in `scoringEngine` (`roundHalfUp(value, 6)` internally during component sums, applying `ratingScale.roundingPrecision` only at final persisted `normalizedScore` and `compositeScore`, storing exact unrounded raw inputs + `engineVersion`).
  3. Clarify custom-goal template publish validation: `sum(fixedCriteriaWeights) + (allowCustomGoals ? maxCustomGoalWeight : 0) === 100`.

### COR-13 — Define `StorageAdapter` & Quotas for Private Evidence Storage (`DEC-04`)
- **References:** `phase04a_target_architecture.md` §3.5; `phase04a_api_design.md` §2.5.
- **Issue:** Target architecture hardcodes local path `storage/uploads/evidence/<uuid>.<ext>` without production object storage abstraction or quotas.
- **Required Resolution:** Specify a pluggable `EvidenceStorageProvider` (`ObjectStorageProvider` using S3-compatible private bucket in production; restricted `LocalPrivateStorageProvider` outside `public/` for local development only), per-file and per-assignment size/count limits, and `storageProvider` + `storageKey` fields on `EvaluationEvidence`.

### COR-14 — Document Server-Side PDF Library Evaluation Including Amharic / Ethiopic Font Support (`DEC-05`)
- **References:** `phase04a_target_architecture.md` §8; `phase04a_implementation_roadmap.md` §3 item 5; `phase04a_requirements_gap_analysis.md` `REQ-14`.
- **Issue:** Suggested `pdfkit` / `jspdf` options omit multilingual Ge'ez/Amharic Unicode support evaluation and table/deployment tradeoffs.
- **Required Resolution:** Add a formal **Server-Side PDF Engine Evaluation Matrix** (`pdfkit + Noto Sans Ethiopic TTF` vs `jspdf` vs `Chromium/Puppeteer`) in `phase04a_target_architecture.md` §8 addressing maintainability, security (zero HTML injection/SSRF), serverless/Docker deployment compatibility, structured table rendering, and Amharic/Ethiopic glyph embedding.

### COR-15 — Add Missing Per-Stage Migration, Security, Rollback & Approval Gates to Roadmap + Standardize Pagination DTOs
- **References:** `phase04a_implementation_roadmap.md` §2 (Phases 04B–04E); `phase04a_api_design.md` §2.
- **Issue:** Roadmap stages lack per-stage **Migration considerations**, **Security checks**, **Rollback considerations**, and **inter-stage Owner Approval Gates**; Phase 04E AC1 contains vague `"valid institutional metadata"`; API design omits consistent paginated list envelope (`{ items, pagination }`).
- **Required Resolution:** Update `phase04a_implementation_roadmap.md` to include all 9 required sub-sections per stage, replace vague ACs with verifiable assertions (e.g., template-driven institutional header fields with zero placeholder strings `+234890 747` / `example@astu.edu.et`), and document a uniform pagination response envelope in `phase04a_api_design.md`.
