# Phase 04A — Implementation Roadmap & Owner Decision Register (ASTU-EPMS)

**Phase:** Phase 04A — Audit and Architecture Design (Read-Only)  
**Purpose:** Define the staged, verifiable implementation plan for Phase 04 (`04B` through `04E`), test strategy, and formal architectural/policy sign-off gates before any code is modified.

---

## 1. Execution Sequence Overview

```mermaid
flowchart LR
    P4A["Phase 04A: Audit & Design (Complete - Read-Only)"] --> GATE["Owner Review & Policy Decisions Gate"]
    GATE --> P4B["Phase 04B: Core Models, Scoring Engine & Security Hardening"]
    P4B --> P4C["Phase 04C: Admin Template Builder, Cycles & Enrollment UI"]
    P4C --> P4D["Phase 04D: Evaluation Execution, Review, Evidence & Appeals UI"]
    P4D --> P4E["Phase 04E: Reports, PDF/CSV Exports, Migration & E2E QA"]
```

---

## 2. Sub-Phase Breakdown, Acceptance Criteria & Test Requirements

### Phase 04B — Core Domain Models, Scoring Engine & Legacy Security Hardening
**Goal:** Establish the Phase 04 MongoDB domain layer, centralized scoring engine, hierarchy-aware auth helpers, and immediate security/privacy fixes without breaking existing Phase 01–03 tests.

- **Scope & Deliverables:**
  1. New Mongoose models: `EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, `EvaluationEvidence`.
  2. Non-destructive extension of [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) (`schemaVersion: 2`, snapshot fields, unique duplicate-prevention partial index, immutability pre-hooks once `approved`/`finalized`) and [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) (`AUDIT_ACTIONS` additions).
  3. Hierarchy-aware scope helpers in [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) (`assertHierarchyDepartmentScope` using `Department.ancestors` + `orgSnapshot`) and centralized `lib/evaluation/scoringEngine.js`.
  4. API routes: `/api/evaluation-templates/**`, `/api/evaluation-cycles/**`, `/api/evaluation-assignments/**`.
  5. Immediate hardening of [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) and [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js) (peer-identity redaction, self-approval block, `AuditLog` persistence).
- **Dependencies:** Phase 03 closure + Owner decisions on Scope/Role model (#1, #2, #4 below).
- **Acceptance Criteria:**
  - `scoringEngine` deterministically normalizes `1–4`, `1–5`, and `0–100` scales and rejects invalid criterion weights (`!= 100`).
  - Unique MongoDB index rejects concurrent duplicate `(cycle, evaluationAssignment, evaluator, componentKey)` inserts (`409`).
  - Published templates and finalized/approved evaluations resist schema mutation (`findOneAndUpdate`, `updateOne`, `save`).
  - All Phase 01–03 automated tests remain green.
- **Required Tests:**
  - Unit tests for `scoringEngine` (all normalization modes, missing component policies, rounding, performance bands).
  - MongoDB integration tests for template immutability, cycle launch dry-run & bulk enrollment with `EmploymentAssignment` snapshot, duplicate-submission race conditions, and self-approval denial (`403`).

---

### Phase 04C — Admin Template Builder, Cycle Management & Rater Assignment UI
**Goal:** Enable HR Admins to configure ASTU templates per staff group cleanly without hardcoded criteria/weights, launch cycles, and manage rater assignments across units.

- **Scope & Deliverables:**
  1. Admin UI pages (`/admin/evaluations/templates`, `/admin/evaluations/cycles`, `/admin/evaluations/cycles/[id]`):
     - Template editor & live weight validator (must sum to `100%`), rating scale anchor builder, band editor, publish & clone-version actions.
     - Cycle wizard with dry-run eligibility preview (`EmploymentAssignment` matching + unmatched category alerts) and window timeline controls.
  2. Unit Head / Team Leader peer & custom-goal assignment UI (`/team-leader/assignments`): explicit peer pairing within `templateSnapshot` bounds and cycle override requests.
  3. Legacy cleanup: rename `components/forms/ SelfEvaluationForm.jsx` (removing leading space) and fix broken `/employee/evaluations` link in [app/team-leader/overview/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/overview/page.jsx).
- **Dependencies:** Phase 04B APIs + ASTU HR template defaults (if seeding production defaults; otherwise configurable admin creation works immediately).
- **Acceptance Criteria:**
  - Admin can create, validate, publish, and clone a template version for distinct categories (e.g., `academic` vs `administrative`) with zero code edits.
  - Cycle launch snapshots exact `orgSnapshot` and `templateSnapshot`; editing user department afterwards does not alter the cycle's `orgSnapshot`.
  - Team leaders can only view/assign peers within their historical/current unit scope.
- **Required Tests:**
  - Integration tests verifying `dryRun` vs real cycle launch, mid-cycle department transfer snapshot isolation, and RBAC denial (`403`) for non-admin cycle/template mutations.

---

### Phase 04D — Evaluation Submission, Supervisor Scoring, Evidence Upload, Review & Appeals
**Goal:** Replace broken legacy forms and missing supervisor appraisal UI with draft/submit, evidence attachment, multi-step review/revision, finalization, and appeal workflows.

- **Scope & Deliverables:**
  1. `POST /api/evaluations/save-draft`, `POST /api/evaluations/[id]/submit`, `POST /api/evaluations/[id]/review`, `POST /api/evaluation-assignments/[id]/finalize`, `POST /api/evaluation-assignments/[id]/appeal`, `POST /api/evaluation-assignments/[id]/resolve-appeal`.
  2. Secure Evidence storage (`lib/evaluation/evidenceUpload.js` + `/api/evaluation-evidence/**` stored outside `public/`).
  3. Unified Role-Scoped Workspaces:
     - Employee Evaluation Hub (`/employee/evaluations`): Active Cycle Inbox (self-eval, assigned peer evals, empty-state handling instead of infinite spinner), dynamic template-driven form rendering, evidence upload, final released result + acknowledgment + appeal filing.
     - Team Leader / Supervisor Workspace (`/team-leader/evaluations`): Direct-report supervisor appraisal forms (actually creating `Evaluation` records rather than `Task` stubs!), review/revision-request queue, team completion tracker.
  4. Deprecate broken `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` endpoints cleanly once UI migrates.
- **Dependencies:** Phase 04C cycles/assignments + Owner confirmation on peer anonymity & approval chain (#3, #4, #5 below).
- **Acceptance Criteria:**
  - Zero `1–4` vs `0–100` scale corruption; zero `no -> weight` bugs.
  - Evaluatees cannot view peer evaluator names or unreleased drafts (`403`/redacted).
  - Evaluators cannot approve their own evaluation (`403`).
  - Malicious/non-matching MIME evidence files rejected via magic-byte check (`422`); evidence inaccessible to unauthenticated or out-of-scope users (`401`/`403`).
  - Appeal amendments preserve original score and record immutable audit diffs.
- **Required Tests:**
  - Workflow integration tests covering full lifecycle: `draft -> submit -> request_revision -> resubmit -> approve -> finalize -> appeal -> resolve_appeal`.
  - Security tests: IDOR cross-team/cross-department access checks, peer anonymity verification, upload MIME spoofing rejection, post-finalization mutation rejection (`409`).

---

### Phase 04E — Institutional Analytics, Server PDF/CSV Export, Migration & Release Verification
**Goal:** Deliver real executive analytics, deterministic server PDF/CSV transcripts, legacy record partitioning (`scripts/migrate-phase04.mjs`), and full production build + browser E2E release verification.

- **Scope & Deliverables:**
  1. `/api/reports/evaluations/summary`, `/api/reports/evaluations/employee/[id]`, `/api/reports/evaluations/export` (server-side binary PDF + CSV with formula-injection sanitization).
  2. Replace stubbed placeholder in [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js), fix [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx) download action (no `alert`), fix [app/team-leader/peer-and-self-report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx) broken empty fetch, and unify [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx) + [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx) onto dynamic cycle DTOs.
  3. Non-destructive migration script `scripts/migrate-phase04.mjs` tagging pre-Phase 04 records (`schemaVersion: 1`, `legacyNotice`) cleanly without corrupting historical DB state.
- **Dependencies:** Phase 04D complete + ASTU official transcript header/contact/band confirmations (for official specimen wording).
- **Acceptance Criteria:**
  - Server-generated PDF matches authoritative server DTOs with zero leaked peer identities and valid institutional metadata.
  - CSV exports sanitize `=`, `+`, `-`, `@` formula prefixes.
  - `npm run lint`, `npm test`, `npm run build`, and Chrome E2E verification across Admin, Team Leader, and Employee flows pass with zero critical/high defects.

---

## 3. Architectural & Institutional Decisions Requiring Owner Approval

Before starting **Phase 04B**, the Project Owner / ASTU Stakeholders should confirm the following design & policy decisions:

1. **Governance Role Mapping (Deans / Department Heads / HR Admins):**
   - *Option A (Recommended Minimal Disruption):* Keep the 3 `User.role` values (`admin`, `team-leader`, `employee`) and derive intermediate unit review/approval authority from `Department.manager` + `Department.ancestors` + `Team.leader`.
   - *Option B:* Expand `User.role` enum (e.g., add `hr-admin`, `department-head`, `dean`) in `models/User.js`, `middleware.js`, and auth helpers.
2. **Legacy Pre-Phase 04 Evaluation Data (`Evaluation` & `Task` records):**
   - Confirm whether existing MongoDB evaluation rows are test/prototype fixtures safe to tag `schemaVersion: 1` (excluded from Phase 04 cycles) or require manual review/remediation.
3. **Default Privacy Stance Pending Official ASTU HR Policy Sign-Off:**
   - Approve Phase 04A recommendation to default `visibilityPolicy` to strictest privacy (`peerAnonymity: 'anonymous'`, `releaseDetailsToEvaluateeOn: 'finalized'`, `minGroupSizeForStats: 3`) until ASTU HR formally specifies otherwise.
4. **Evidence Storage Medium & Size Limits:**
   - Confirm local filesystem storage outside `public/` (`storage/uploads/evidence/`) vs. external S3-compatible campus object storage, plus allowed document types (`PDF`, `PNG`, `JPG`, `WEBP`, `DOCX`) and size cap (e.g., `10 MB`).
5. **PDF Generation Library Choice:**
   - Approve adding a lightweight server-side PDF library (e.g., `pdfkit`) or reusing `jspdf` server-side in Phase 04E rather than brittle `html2canvas` DOM screenshots.
6. **Official ASTU HR Policy Confirmation Checklist (Gaps REQ-01 through REQ-18):**
   - Obtain written HR confirmation on staff category taxonomy, cycle dates/calendar, component weightings per category, rating scale normalization (`raw/max` vs `(raw-min)/(max-min)`), grading bands, student course evaluation scope, peer rules, and appeal timelines prior to seeding production ASTU templates in Phase 04C/04E.

---

## 4. Phase 04A Completion Boundary

This document concludes **Phase 04A (Audit and Architecture Design)**. Per Phase 04A mandate:
- **Zero existing application files, models, API routes, frontend pages, or database records were modified.**
- Implementation begins in **Phase 04B** only upon Owner review and approval of the five Phase 04A design deliverables.
