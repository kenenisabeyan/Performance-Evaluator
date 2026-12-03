# Phase 04A — Comprehensive Architecture Review (ASTU-EPMS)

**Review Type:** Read-Only Technical Architecture & Cross-Document Validation  
**Baseline Codebase Inspected:** [Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js), [AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js), [Team.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Team.js), [Department.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js), [User.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js), [EmploymentAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js), [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), [lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js), [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js), [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js), [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js)  
**Documents Reviewed:**
1. [phase04a_existing_system_audit.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_existing_system_audit.md)
2. [phase04a_requirements_gap_analysis.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_requirements_gap_analysis.md)
3. [phase04a_target_architecture.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_target_architecture.md)
4. [phase04a_api_design.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_api_design.md)
5. [phase04a_implementation_roadmap.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_implementation_roadmap.md)

---

## 1. Overall Assessment & Architectural Strengths

The five Phase 04A documents demonstrate strong foundational engineering discipline and accurately diagnose the severe defects in the existing evaluation module (`AUD-01`–`AUD-17`).

**Verified Strengths:**
1. **Accurate Root-Cause Audit:** `phase04a_existing_system_audit.md` correctly identifies the exact production bugs verified in code: `t.no` mapped into `weight` and `1–4` `rank` written into `0..100` `score` (`AUD-03`), four mutually conflicting hardcoded weight models (`AUD-04`), missing cycle scoping (`AUD-06`), missing duplicate prevention (`AUD-07`), client-side `AdminEvaluationForm` score discard (`AUD-09`), evaluator identity exposure (`AUD-10`), self-approval vulnerability (`AUD-11`), and placeholder reporting (`AUD-15`).
2. **Non-Duplication of Phase 02/03 Core Domain:** Correctly reuses `User`, `Department` (`ancestors`, `unitType`, `manager`), `Team`, `EmploymentAssignment`, and `AuditLog` rather than inventing parallel org models.
3. **Immutable Historical Snapshot Concept:** Capturing `orgSnapshot` and `templateSnapshot` on `EvaluationAssignment` and `configSnapshot` on `Evaluation` prevents retroactive policy edits or mid-cycle department transfers from rewriting history.
4. **Clear Separation of Policy vs. Mechanics:** Separating `EvaluationTemplate` configuration from `scoringEngine` math avoids embedding unconfirmed ASTU HR formulas in application logic.

However, cross-referencing all five documents against the existing codebase and the **9 Owner Architectural Baselines** exposes **critical design contradictions, missing invariants, security/privacy gaps, and incomplete migration/roadmap specifications** that must be corrected before Phase 04B coding starts.

---

## 2. Detailed Validation by Architectural Domain

### A. Data Model Consistency (`EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`, `Evaluation` v2)

| Dimension | Review Findings |
|---|---|
| **Responsibilities** | Clean logical split: `EvaluationTemplate` (policy blueprint), `EvaluationCycle` (calendar & cohort windows), `EvaluationAssignment` (evaluatee's cycle dossier & composite result), `Evaluation` (individual rater response), `EvaluationEvidence` (binary artifact metadata). |
| **Defect — `Evaluation.js` Pre-Save Hook Conflict** | **Critical:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L47-L107) defines `criteria[].score` as `required: true` (`min: 0, max: 100`) and runs a `pre('save')` hook using `Math.round((totalScore / totalWeight) * 100)`. `phase04a_target_architecture.md` §3.4 keeps `criteria[]` and §5 removes math from Mongoose hooks, **but never explicitly scopes or disables the legacy `pre('save')` hook and `criteria.score` `required` validator for `schemaVersion: 2`!** Drafts saved with partial criteria or decimal `roundingPrecision` would fail validation or have `overallScore` overwritten by `Math.round`. |
| **Defect — Missing `customGoals` Model / Schema Support** | **High:** `EvaluationTemplate` (§3.2) includes `allowCustomGoals` + `maxCustomGoalWeight`, and `phase04a_implementation_roadmap.md` Phase 04C includes a *"custom-goal assignment UI"*, yet neither `EvaluationAssignment` (§3.3) nor `Evaluation` (§3.4) defines where cycle-specific assigned/approved goals are persisted or how their weights combine with fixed criteria. |
| **Defect — `AuditLog.targetEntity` Enum Omission** | **Critical Blocker:** [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js#L59-L63) restricts `targetEntity` to `['User', 'Department', 'Team', 'EmploymentAssignment', 'Evaluation', 'Task']`. `phase04a_target_architecture.md` §9 expands `AUDIT_ACTIONS` but **omits expanding `targetEntity`** with `'EvaluationCycle'`, `'EvaluationTemplate'`, `'EvaluationAssignment'`, and `'EvaluationEvidence'`. Every audit write for cycles/templates/assignments/evidence would throw a Mongoose `ValidationError`. |
| **Defect — Unique Index Conflict on Rejected / Replacement Evaluations** | **High:** `Evaluation` v2 unique index `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `partialFilterExpression: { schemaVersion: 2, isActive: true }` (§3.4) conflicts with §6.2 (`under_review -> rejected: Reviewer Rejects (Replaced or Waived)`). If a `rejected` evaluation remains `isActive: true` for audit traceability, the same evaluator cannot submit a replacement unless either `isActive: false` or the partial index also excludes `status: 'rejected'` (e.g., `status: { $ne: 'rejected' }` — noting MongoDB partial index syntax supports `{ schemaVersion: 2, isActive: true }` + explicit `supersededAt` / `isActive: false` lifecycle). Better yet: rejected evaluations should require `request_revision` for same evaluator, and a replacement rater has a distinct `evaluator` ID (or `attempt` number in dossier `raters[]`). |
| **Defect — Required `evaluationPeriod` Field Compatibility** | [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L26-L35) requires `evaluationPeriod.startDate` and `endDate`. Neither `phase04a_target_architecture.md` §3.4 nor `phase04a_api_design.md` §2.4 specifies populating `evaluationPeriod` from `EvaluationCycle.periodStart/periodEnd` (or relaxing it when `schemaVersion === 2`). |
| **Defect — Concurrency Field Naming & Transaction Boundaries** | `phase04a_target_architecture.md` §3.3 uses `version` while §9 calls it `EvaluationAssignment.lockVersion`. Neither `Evaluation` nor `EvaluationCycle` defines an explicit `lockVersion` field, and the docs omit specifying **MongoDB Replica Set transaction vs. standalone fallback strategy** for multi-document operations (`save-draft`/`submit`/`review`/`finalize` updating `Evaluation`, `EvaluationAssignment`, and `AuditLog` atomically). |
| **Defect — `EvaluationAssignment` / `EvaluationCycle` Template Publishing & Unconfigured Bands** | `phase04a_target_architecture.md` §3.2 & `phase04a_api_design.md` §2.1 require `performanceBands` to cover `0..100` on publish. This **directly violates Owner Decision #7** (*"keep them unconfigured until official HR approval"*). Also §3.1 hardcodes `appealWindowDays` example default `10` (conflicts with **Decision #9**) and §8/Roadmap suggest default `minGroupSizeForStats: 3`. |
| **Retention & Soft Delete** | `isActive: true` soft-delete exists, but retention lock (`archived` / `closed` read-only protection against `isActive: false` flips) is unaddressed in §3.1/§3.3 pre-hooks. |

---

### B. Scoring Engine Validation

- **Strengths:** Correctly centralizes score normalization (`proportional_max` = `raw / max`, `zero_anchored_range` = `(raw - min) / (max - min)`, `percentage`), checks criterion completeness, supports `missingComponentPolicy` (`fail_completeness`, `renormalize`, `zero_fill`), and avoids trusting client-computed totals or weights.
- **Issues Found:**
  1. **Floating-Point Accumulation & Rounding Precision Order:** `phase04a_target_architecture.md` §5.1 does not specify whether `componentNormalized` and `componentMean` are rounded before weighting into `compositeScore` or kept in full IEEE-754 precision (or fixed integer basis-points / `Decimal128` / `Number.EPSILON` safe rounding) until final output. For strict reproducibility and auditability across JS runtimes and exports, exact intermediate precision vs rounding order (`roundHalfUp(val, precision)`) and handling exact sum-to-100 tolerance (`sum === 100` for integer weights or within `1e-6` if decimals allowed) must be specified.
  2. **Mixed-Scale Criteria Within One Template:** `EvaluationTemplate` (§3.2) defines `ratingScale` at template root only. If ASTU uses different scales across components or sections (e.g., 1–5 Likert for behavioral competencies vs. 0–100 numeric deliverables or imported student scores), root-only `ratingScale` cannot represent it unless `ComponentSchema` can optionally override `ratingScale`.
  3. **Custom Goals Weight Validation Contradiction:** Roadmap Phase 04B AC1 says *"rejects invalid criterion weights (`!= 100`)"*, while §3.2 supports `allowCustomGoals` + `maxCustomGoalWeight`. If fixed template criteria occupy 60% and custom goals occupy 40%, the template's fixed criteria alone sum to `100 - maxCustomGoalWeight` (`60%`), NOT `100%`, until custom goals are added per assignment! Target validation invariant must explicitly check `sum(fixedCriteriaWeights) + maxCustomGoalWeight === 100` (when `allowCustomGoals: true`).
  4. **Unconfigured `performanceBands` Handling (Decision #7):** `scoringEngine` must gracefully return `performanceBand: null` (or `'UNCONFIGURED'`) when `template.performanceBands` is empty rather than throwing or substituting hardcoded `Excellent / Good / Average` strings.
  5. **Calculation Provenance Snapshot:** §3.3 `finalScoreSummary` stores `engineVersion`, `calculatedAt`, `componentScores[]`, and `compositeScore`, which is strong; however, to guarantee full audit reproducibility per Section 3B, `finalScoreSummary` should also reference exact `evaluationIds[]` included in each component average (important if a rater was exempted or replaced!).

---

### C. Evaluation Workflow Validation

- **Requested Lifecycle Check (`Draft → Submitted → Under Review → Revision Requested → Approved/Finalized → Released`):**
  1. **Unclear `Approved` vs. `Finalized` vs. `Released` Boundary:** In `phase04a_target_architecture.md` §6.2 & §6.3, `approved -> finalized` is described as `"Released to Evaluatee"`, while `EvaluationCycle.visibilityPolicy.releaseDetailsToEvaluateeOn` allows `'approved' | 'finalized'`. Furthermore, `phase04a_target_architecture.md` §3.4 line 157 mistakenly references `'appeal_resolved'` on `Evaluation`, whereas `'appeal_resolved'` exists only on `EvaluationAssignment.overallStatus` (§3.3 line 124).
  2. **Missing Assignment Multi-Step Approval Endpoint:** `EvaluationAssignment` (§3.3) defines `approvalSteps[]`, and §6.3 shows `ready_for_review -> under_review -> approved -> finalized`, **but `phase04a_api_design.md` §2.4 omits a step-approval endpoint** (`POST /api/evaluation-assignments/[id]/approve-step`)—jumping straight from individual `evaluations/[id]/review` to `evaluation-assignments/[id]/finalize`!
  3. **Cycle Close State Precondition:** §6.1 transitions `review_locked -> closed`, and `api_design.md` says `"warns/blocks if pending appeals exist unless forced with reason"`.Wait: an employee's **appeal window** (`appealWindowDays` after `finalizedAt`) may still be active when `review_locked -> closed` runs! Closing a cycle prematurely could lock out valid appeals unless `closed` either preserves open individual `appealWindow` deadlines or blocks closure until all active appeal windows expire.
  4. **AuditLog Action Coverage:** `phase04a_target_architecture.md` §9 lists `EVALUATION_SUBMITTED`, `EVALUATION_REVISION_REQUESTED`, `EVALUATION_APPROVED`, `EVALUATION_FINALIZED`, `EVALUATION_APPEAL_SUBMITTED`, `EVALUATION_APPEAL_RESOLVED`, `EVALUATION_REPORT_EXPORTED`, but omits `EVALUATION_DRAFT_CREATED`, `EVALUATION_REJECTED`, `EVALUATION_PEER_ASSIGNED`, `EVALUATION_OVERRIDE_APPLIED`, `EVALUATION_ACKNOWLEDGED`, and `EVALUATION_TEMPLATE_CREATED` / `RETIRED`.

---

### D. Security & Privacy Review

1. **Role & Organizational Scoping Gap Under Decision #1 (Critical):**
   - Decision #1 keeps `User.role` strictly as `['admin', 'team-leader', 'employee']`.
   - Yet [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js#L31-L33) blocks any `employee` from accessing `/team-leader/:path*`, and [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js#L87-L107) (`assertTeamScope`) requires `actor.role === 'team-leader'` AND a non-null `actor.team` matching `targetTeamId`.
   - Meanwhile, `Department` in Phase 02 has `manager: ObjectId` and hierarchical `ancestors[]` (Colleges, Schools, Directorates, Departments). A Department Head or Dean whose `User.role` is `'team-leader'` (with no `Team`, managing child departments) or `'employee'` (appointed as `Department.manager` or `User.supervisor`) **cannot pass `assertTeamScope` or `middleware.js`** under current rules!
   - `phase04a_target_architecture.md` §7 refers to `"Unit Manager / Dept Head / Dean*"` without defining the exact `lib/authz.js` resolution contract under the 3-role constraint (`Department.manager` subtree traversal via `ancestors` + `Team.leader` + `User.supervisor`, and `/evaluations/**` UI routing in `middleware.js`).
2. **Peer Anonymity vs. Confidentiality Distinction (Owner Decision #3 Gap):**
   - `phase04a_target_architecture.md` §7 marks Peer Identity as `REDACTED` for `employee` and `Allowed` for `admin`, **but does not distinguish Anonymity from Confidentiality nor document technical anonymity limits:**
     - **Anonymity** = hiding who submitted a rating (`evaluator` ID/name/email/submission timestamp/exact attachment metadata that reveals author) from evaluatee (and optionally supervisors). **Leak Vector Found:** `EvaluationEvidence` uploaded by a peer evaluator has `uploadedBy`, filename, and timestamps! If evaluatees can view peer comments or peer evidence files, or if `evaluationId`/timestamps/rater ordering correlate cleanly with team size `N=1` or `N=2`, anonymity is defeated! Also `minPeersForAggregate` is referenced in `visibilityPolicy`, but there is **no rule defining what is hidden when actual completed peers `< minPeersForAggregate`** (should hide separate peer component score from evaluatee or roll into combined score / suppress breakdown!).
     - **Confidentiality** = restricting evaluation content/scores strictly to authorized parties inside the org scope.
3. **Draft & Unreleased Visibility:** `phase04a_api_design.md` §2.4 correctly blocks `draft`/`submitted`/`rejected` from evaluatees on `GET /api/evaluations`, **but does NOT specify explicit projection/DTO redaction for `blindSupervisorUntilSelfSubmitted`** (ensuring supervisors cannot fetch employee's `self` score via `GET /api/evaluations` or `GET /api/evaluation-assignments/[id]` prior to submitting supervisor evaluation when that policy flag is enabled).
4. **Immediate Vulnerability Sequencing Issue (`generate-pdf`):** `phase04a_existing_system_audit.md` (`AUD-10`, `AUD-15`) documents that `POST /api/reports/generate-pdf` currently leaks `draft`/`rejected` evaluations and `evaluator` names/emails to employees. Yet `phase04a_implementation_roadmap.md` puts reporting fixes in **Phase 04E** while fixing `GET /api/evaluations` in **Phase 04B**. Leaving `/api/reports/generate-pdf` leaking peer identities until Phase 04E leaves an active IDOR/confidentiality hole open across Phases 04B–04D!
5. **Authentication Active/Employment Status Check:** [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js#L58-L66) `requireAuth` checks `isActive` and `approvalStatus !== 'rejected'`, but does NOT check `approvalStatus === 'approved'` (`pending` with manually flipped `isActive` or `employmentStatus: 'terminated'/'suspended'`) — Phase 04 must address cycle eligibility vs active auth checks.
6. **Evidence Security (Decision #4):** Private persistent storage needs a `StorageAdapter` interface (supporting S3-compatible object storage in production + restricted `storage/uploads/evidence/` outside `public/` in local dev), per-assignment/user upload quotas, magic-byte check, `sha256`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and authorization on download referencing `orgSnapshot` + `visibilityPolicy` (especially blocking evaluatee download of peer-uploaded evidence!).

---

### E. API Design Review

- **Inconsistent Response Shapes Between Legacy & Phase 04 APIs:** Legacy `GET /api/evaluations` returns a flat array (`NextResponse.json(evaluations)`), whereas Phase 04 paginated endpoints must specify a consistent `{ items, pagination: { page, limit, total, totalPages } }` vs `{ data, ... }` envelope. Currently `phase04a_api_design.md` §2.1–§2.6 leaves pagination response envelopes unspecified.
- **Missing Endpoints in `phase04a_api_design.md`:**
  1. `PUT/POST /api/evaluation-assignments/[id]/goals` (needed for custom goals in `EvaluationTemplate.allowCustomGoals` & Roadmap Phase 04C).
  2. `POST /api/evaluation-assignments/[id]/approve-step` (needed for multi-level `approvalSteps[]` in `EvaluationAssignment`).
  3. `GET /api/evaluation-cycles/[id]/dashboard` or stats vs `summary`.
  4. `GET /api/evaluations/legacy` (needed for read-only Legacy Pre-Cycle Archive promised in `phase04a_target_architecture.md` §10).
- **Mass Assignment & Strict Field Whitelisting:** Good use of server-derived `evaluator`/`uploadedBy`/`approvedBy`, and server-side weight lookup. Should explicitly require `lockVersion` in `PATCH`/`submit`/`review`/`finalize` request bodies to enforce optimistic concurrency (`409` on mismatch).
- **Bulk Export & Pagination Safety:** `GET /api/evaluation-assignments` and `GET /api/evaluations` mention pagination, but `POST /api/evaluations/import-component` (batch import) lacks a max batch size cap (e.g., max 500 rows per request) and validation report structure (all-or-nothing vs row-level errors).

---

### F. Migration & Backward Compatibility Review (Owner Decision #2 Alignment)

- **Critical Gap vs. Decision #2:** `phase04a_target_architecture.md` §10 and `phase04a_implementation_roadmap.md` Phase 04B/04E propose tagging existing records `schemaVersion: 1` via `scripts/migrate-phase04.mjs`, **without first mandating Decision #2's pre-migration evidence gates:**
  1. Read-only database inspection: total counts of `Evaluation` and `Task`, breakdown by `status`, `evaluationType`, `isActive`, and date range.
  2. Representative anonymized sample inspection (verifying whether `criteria[].score` holds `1–4` vs `0–100` and whether `criteria[].weight` holds serial numbers `1,2,3...`).
  3. Mandatory verified DB backup (`mongodump` / snapshot) prior to any backfill.
  4. Migration `--dry-run` mode emitting diff counts & anomalies without writes.
  5. Verified tested rollback script/procedure.
- **Query Coexistence Bug:** Because existing `Evaluation` records in MongoDB lack a `schemaVersion` field, **before** any migration script runs, queries filtering legacy vs. new evaluations MUST use `{ schemaVersion: { $ne: 2 } }` for legacy and `{ schemaVersion: 2 }` for Phase 04 — NEVER `{ schemaVersion: 1 }` (which would miss un-migrated documents!).
- **Safe Deprecation Timing Conflict:** `phase04a_api_design.md` §3 proposes returning `410 Gone` on `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` in `"Phase 04B/C"`, whereas `phase04a_implementation_roadmap.md` migrates the employee UI in **Phase 04D**. Returning `410` in 04B/C would break the live UI before 04D replaces it.

---

### G. Reporting & PDF Export Review (Owner Decision #5 Alignment)

- **Strengths:** Correctly separates completion funnels from official finalized scores, scopes unit rollups strictly by `evaluatee`'s `orgSnapshot.departmentAncestors`, prevents cross-team evaluator pollution, enforces `minGroupSizeForStats`, and sanitizes CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Decision #5 Technical Evaluation Gap (Server-Side PDF):** Neither `target_architecture.md` nor `implementation_roadmap.md` evaluates PDF libraries against **all 4 Owner Decision #5 criteria** (maintainability, security, deployment compatibility, tables + **multilingual / Amharic Ge'ez Unicode text**):
  - `pdfkit`: Pure JS, lightweight, zero browser binary dependency, good programmatic tables (via table helpers), **requires explicit custom `.ttf` font registration (e.g., Noto Sans Ethiopic + Noto Sans)** because built-in PDF Type1 Helvetica cannot render Amharic (`U+1200–U+137F`) or UTF-8 non-Latin characters.
  - `jspdf` (already installed `^3.0.1` in `package.json`): Primarily built for client-side DOM/canvas; server-side Node table layouts require `jspdf-autotable` and custom Base64 VFS font bundling for Ethiopic Unicode—harder to maintain complex multi-page institutional transcripts cleanly.
  - Headless Chromium (`puppeteer` / `playwright`): Pixel-perfect HTML/CSS + native Amharic/Unicode/Tailwind print layouts, **but heavy deployment footprint (300MB+ binary), high memory/CPU risk in Next.js serverless/container limits, and HTML-to-PDF SSRF/XSS sanitization overhead** if user-supplied strings aren't strictly escaped.
  - **Architectural Recommendation:** Design a `PdfRenderer` service interface in Phase 04E backed by **`pdfkit` with bundled Noto Sans + Noto Sans Ethiopic fonts** (zero headless browser attack surface, deterministic tables, serverless/Docker compatible, full UTF-8/Amharic support once fonts are registered). *(Do not install during Phase 04A.)*

---

### H. Implementation Roadmap Review

- **Stage Ordering:** Logical (`04B` Core/Engine/Security → `04C` Admin Templates/Cycles/Assignments → `04D` Execution/Evidence/Review/Appeals → `04E` Reporting/PDF/Migration/E2E QA).
- **Missing Mandatory Stage Elements (Prompt §3H):** `phase04a_implementation_roadmap.md` currently lacks explicit per-stage subsections for:
  1. **Migration considerations** per stage (missing in 04B, 04C, 04D).
  2. **Security checks** per stage (only partially in 04D; missing explicit gates in 04B, 04C, 04E).
  3. **Rollback considerations** per stage (completely missing across all 4 stages).
  4. **Explicit Owner Approval Gates** *between* every stage (`04B -> 04C`, `04C -> 04D`, `04D -> 04E`), not just before 04B.
- **Security Fix Sequencing Defect:** `/api/reports/generate-pdf` privacy leak must be patched in **Phase 04B** alongside `/api/evaluations` and `/api/evaluations/[id]/approve`, not deferred to Phase 04E.

---

## 3. Cross-Document Consistency Matrix

| # | Contradiction / Gap | Document A & Section | Document B & Section | Impact |
|---|---|---|---|---|
| **C-01** | `performanceBands` required to cover `0..100` on publish vs. Decision #7 keeping grading bands unconfigured | `phase04a_target_architecture.md` §3.2, `phase04a_api_design.md` §2.1 | Decision #7; `phase04a_requirements_gap_analysis.md` `REQ-04` | Blocks publishing any configurable template before HR supplies bands |
| **C-02** | `appealWindowDays` default `10` & `minGroupSizeForStats` default `3` invented as concrete numbers | `phase04a_target_architecture.md` §3.1, §8; `phase04a_implementation_roadmap.md` §3 #3 | Decision #9; `phase04a_requirements_gap_analysis.md` `REQ-11`, `REQ-17` | Silently turns unconfirmed HR policy into system defaults |
| **C-03** | `"Unit Manager / Dept Head / Dean"` auth scope vs. strict 3-role model (`admin`, `team-leader`, `employee`) & `middleware.js` `/team-leader/*` gate | `phase04a_target_architecture.md` §6.2, §6.3, §7; `phase04a_api_design.md` §2.3–2.6 | Decision #1; [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js); [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) | Dept Heads/Deans cannot reach review/manager routes or fail `assertTeamScope` |
| **C-04** | `Evaluation.js` legacy `pre('save')` `Math.round` + `criteria.score required` vs. `scoringEngine` decimal precision & drafts | `phase04a_target_architecture.md` §3.4 & §5.1 | [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L47-L107) | Draft saves fail validation; submitted scores rounded to integers silently |
| **C-05** | `Evaluation` §3.4 immutability note mentions `'appeal_resolved'` status not present in `Evaluation.status` enum | `phase04a_target_architecture.md` §3.4 line 157 | `phase04a_target_architecture.md` §3.4 line 153 & §3.3 line 124 | Code/hook contradiction on appeal resolution state updates |
| **C-06** | `allowCustomGoals` & Phase 04C custom-goal UI have no schema field on `EvaluationAssignment` and no API endpoint | `phase04a_target_architecture.md` §3.2; `phase04a_implementation_roadmap.md` Phase 04C | `phase04a_target_architecture.md` §3.3; `phase04a_api_design.md` §2.3 | Phase 04C custom-goal UI cannot persist goals |
| **C-07** | `EvaluationAssignment.approvalSteps[]` & `under_review -> approved` have no assignment step-approval API | `phase04a_target_architecture.md` §3.3, §6.3 | `phase04a_api_design.md` §2.4 | Multi-level approval chain cannot be executed via API |
| **C-08** | `AuditLog.targetEntity` enum missing new Phase 04 collections (`EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`) | `phase04a_target_architecture.md` §9 | [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js#L59-L63) | Runtime `ValidationError` on audit logging in Phase 04B |
| **C-09** | Field named `version` in §3.3 table vs `lockVersion` in §9 | `phase04a_target_architecture.md` §3.3 | `phase04a_target_architecture.md` §9 | Optimistic locking field ambiguity |
| **C-10** | Unique index `{ cycle, evaluationAssignment, evaluator, componentKey }` blocks replacement if `rejected` evaluation stays `isActive: true` | `phase04a_target_architecture.md` §3.4 line 156 | `phase04a_target_architecture.md` §6.2 line 254 | Replacement after rejection triggers `11000` duplicate error |
| **C-11** | Legacy deprecation slated for `"Phase 04B/C"` vs `"Phase 04D"` | `phase04a_api_design.md` §3 lines 98–99 | `phase04a_implementation_roadmap.md` Phase 04D item 4 | Deprecating in 04B/C breaks legacy UI before Phase 04D replacement ships |
| **C-12** | Legacy `schemaVersion: 1` backfill assumptions vs. Decision #2 pre-migration evidence gates | `phase04a_target_architecture.md` §10; `phase04a_implementation_roadmap.md` §2 Phase 04B/04E | Decision #2; `phase04a_requirements_gap_analysis.md` `REQ-18` | Premature `schemaVersion` backfill violates owner pre-migration safeguards |
| **C-13** | `/api/reports/generate-pdf` privacy leak fixed in Phase 04E while `/api/evaluations` fixed in Phase 04B | `phase04a_api_design.md` §3 line 104 | `phase04a_implementation_roadmap.md` Phase 04B vs Phase 04E | Leaves peer identity & draft leakage open until Phase 04E |
| **C-14** | Phase 04C & Phase 04E deliverables promise `Legacy Pre-Cycle Archive` view with no API endpoint in `phase04a_api_design.md` | `phase04a_target_architecture.md` §10 line 327 | `phase04a_api_design.md` §2 | Archive view has no specified backend contract |
| **C-15** | Phase 04B AC1 (`weights != 100`) contradicts `allowCustomGoals` (`fixed + maxCustomGoalWeight = 100`) & 04E AC1 (`valid institutional metadata`) is untestable | `phase04a_implementation_roadmap.md` Phase 04B AC1, Phase 04E AC1 | `phase04a_target_architecture.md` §3.2; `REQ-14` | Untestable or contradictory acceptance criteria |
