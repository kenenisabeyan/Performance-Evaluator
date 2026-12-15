# Phase 04A — Implementation Roadmap & Stage Gates (ASTU-EPMS)

**Phase:** Phase 04A — Audit, Architecture Design & Correction Round (Read-Only)  
**Revision:** `v2.0` (Updated during Correction Round 2 resolving `COR-03`, `COR-05`, `COR-06`, `COR-11`, `COR-14`, `COR-15`)  
**Purpose:** Define the staged, verifiable implementation plan for **Phase 04B through Phase 04E**, ensuring every stage includes all 12 governance requirements, security/privacy checks, rollback plans, and inter-stage Owner Approval Gates.

### Revision History
| Version | Date | Summary |
|---|---|---|
| `v1.0` | 2026-12-03 | Initial Phase 04B–04E breakdown. |
| `v2.0` | 2026-12-03 | Expanded every stage (`04B`–`04E`) to include all 12 mandatory dimensions (Scope, Dependencies, Deliverables, Database Changes, Migration Strategy, Security, Privacy, Automated Tests, Manual/Browser Verification, Rollback Plan, Verifiable Acceptance Criteria, Owner Approval Gate); moved `/api/reports/generate-pdf` security hardening into Phase 04B (`COR-06`); removed invented numeric defaults (`COR-03`); gated any `schemaVersion` backfill behind `DEC-02` inspection/backup/dry-run/rollback (`COR-05`); aligned legacy deprecation to Phase 04D (`COR-11`); added multilingual PDF Amharic test requirements (`COR-14`). |
| `v2.1` | 2026-12-15 | Added live Project Phase & Governance Status table recording formal Owner Acceptance (`Phase 04C: APPROVED — CLOSED`), `Phase 04D: NOT AUTHORIZED — ON HOLD`, `DEC-02: BLOCKED`, and `Official ASTU HR Policy Confirmation: PENDING` without modifying historical stage plans. |

---

## 0. Current Phase Gate & Release Status (2026-12-15)

| Area / Gate | Status | Governance Notes & Active Restrictions |
|---|---|---|
| **Phase 01 — Security & Authentication** | `APPROVED — CLOSED` | 3-role RBAC (`admin`, `team-leader`, `employee`) and session invalidation active. |
| **Phase 02 — Enterprise Data Architecture** | `APPROVED — CLOSED` | Immutable historical `EmploymentAssignment` & append-only `AuditLog` active. |
| **Phase 03 — Employee & Org Management** | `APPROVED — CLOSED` | Conditional owner acceptance preserved (persistent upload storage & HR policy gates tracked). |
| **Phase 04A (`v2.0`) — Evaluation Architecture** | `CONDITIONALLY APPROVED` | Architecture baseline active; `DEC-02` & ASTU HR policy confirmations remain open. |
| **Phase 04B — Core Engine & Security APIs** | `CONDITIONALLY APPROVED` | Verified backend models, `scoringEngine`, delegated org authz & `autoIndex: false` active. |
| **Phase 04C — Evaluation Management UI & Workspace** | **`APPROVED — CLOSED`** | Formally accepted by Owner on 2026-12-15 (`npm run lint` PASS, `npm test` `75/75` PASS, `npm run build` PASS `75/75` pages, isolated Chrome E2E `14/14` PASS). Preserved cleanly without unrelated changes. |
| **Phase 04D — Execution, Evidence, Approvals & Appeals** | **`NOT AUTHORIZED — ON HOLD`** | Requires separate explicit Owner approval + `ACT-02` `EvidenceStorageProvider` configuration before any execution, submission, review, finalization, appeal, or evidence upload/download work starts. |
| **Phase 04E — Analytics, Multilingual PDF/CSV & Migration** | **`NOT AUTHORIZED — ON HOLD`** | Gated behind Phase 04D, `ACT-03`, `REQ-14`, and `DEC-02`. |
| **`DEC-02` — Legacy Production MongoDB Atlas Inspection** | **`BLOCKED`** | Read-only Atlas inspection & backup restoration verification unperformed. Zero Atlas connections permitted. |
| **Official ASTU HR Policy Confirmation (`REQ-01`–`REQ-17`)** | **`PENDING`** | Weights, grading bands, periods, approval hierarchies, staff classifications, appeal deadlines & student eval rules remain explicitly unconfigured. |
| **Production Database Changes (Migrations / Backfills / Index Sync)** | **`NOT AUTHORIZED`** | No production Atlas writes, backfills, or `syncIndexes()` permitted. |

---

## 1. Execution Sequence Overview

```mermaid
flowchart LR
    P4A["Phase 04A v2: Corrected Specs (Read-Only)"] --> G0["Gate 0: Owner Approval + DEC-02 DB Inspection"]
    G0 --> P4B["Phase 04B: Core Models, Scoring Engine & Security Hardening"]
    P4B --> G1["Gate 1: Owner Approval"]
    G1 --> P4C["Phase 04C: Admin Template Builder, Cycles & Custom Goals UI"]
    P4C --> G2["Gate 2: Owner Approval"]
    G2 --> P4D["Phase 04D: Execution, Evidence, Multi-Step Approval & Appeals"]
    P4D --> G3["Gate 3: Owner Approval + Legacy Cutover Check"]
    G3 --> P4E["Phase 04E: Reports, Multilingual PDF/CSV, Verified Migration & QA"]
```

---

## 2. Staged Phase 04B–04E Execution Plan

### Stage 1: Phase 04B — Core Domain Models, Scoring Engine & Legacy Security Hardening

1. **Scope:** Establish Phase 04 domain collections, deterministic `scoringEngine`, delegated 3-role org authorization helpers (`lib/authz.js`), and immediate privacy/security patches on existing evaluation & reporting routes **with zero modifications to existing MongoDB documents**.
2. **Dependencies:** Phase 03 closure; `phase04a_*` v2 corrections approved; `withTransaction` in [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js).
3. **Deliverables:**
   - New models: `EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, `EvaluationEvidence`.
   - Non-destructive updates to [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) (`schemaVersion: 2` fields, guarded `pre('save')`, conditional draft `criteria.score`, immutability hooks once `approved`/`finalized`, `lockVersion`, `superseded`, `{ cycle, evaluationAssignment, evaluator, componentKey }` partial unique index) and [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) (expanded `targetEntity` & `AUDIT_ACTIONS`).
   - `lib/evaluation/scoringEngine.js` (configurable `normalizationMode`, `roundHalfUp` precision, empty `performanceBands -> null`, mixed per-component scales).
   - Delegated org-scope helpers in [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) (`Department.manager` + `ancestors` + `Team.leader` + `orgSnapshot.supervisor`) preserving 3 `User.role` values (`DEC-01`) + `/evaluations` prefix allowance in [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js).
   - Core APIs: `/api/evaluation-templates/**`, `/api/evaluation-cycles/**`, `/api/evaluation-assignments/**` (including `PUT /goals` and `GET /api/evaluations/legacy`).
   - **Immediate Security Hardening (`COR-06`, `AUD-10`, `AUD-11`):** Patch [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js), [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js), and [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js) (block self-approval, redact peer evaluator identities, filter `approved` for evaluatees, fix `$or` cross-team leak, record `AuditLog`, return `501` for unready binary PDF).
4. **Database Changes:** Create 4 new empty collections + optional fields and `v2`-scoped partial unique index on `evaluations` (`{ schemaVersion: 2, isActive: true, superseded: false }`). **Zero writes to existing `evaluations`/`tasks` documents.**
5. **Migration Strategy:** Strictly read-only compatibility: Phase 04 APIs query `{ schemaVersion: 2 }`; legacy endpoints continue using `{ schemaVersion: { $ne: 2 } }`. Perform `DEC-02` read-only inspection on Atlas once IP whitelist is granted before any future backfill.
6. **Security Requirements:** Independent `requireAuth()` + resource scope checks on every route; self-approval blocked (`403`); cycle launch rejects unapproved policy toggles (`422`); `/api/reports/generate-pdf` leaks closed.
7. **Privacy Requirements:** Peer identities, timestamps, and unapproved drafts stripped from all evaluatee responses (`GET /api/evaluations`, `/api/reports/generate-pdf`, `/api/evaluation-assignments`); `blindSupervisorUntilSelfSubmitted` API redaction verified.
8. **Automated Test Requirements:**
   - Unit tests for `scoringEngine` (`proportional_max`, `zero_anchored_range`, `percentage`, decimal rounding precision, `performanceBands: [] -> null`, custom goal weight sums, `missingComponentPolicy`).
   - Integration tests for template immutability on publish, unapproved-policy cycle launch rejection (`422`), delegated `Department.manager` subtree access (`ancestors`), `lockVersion` optimistic locking (`409`), duplicate-submission unique index (`409`), self-approval denial (`403`), and `/api/reports/generate-pdf` peer/draft redaction.
   - All existing Phase 01–03 tests must pass cleanly.
9. **Manual / Browser Verification:** Verify existing UI flows (`/employee/self-evaluation-form`, `/employee/peer-evaluation`, `/team-leader/dashboard`) remain unbroken and `/api/reports/generate-pdf` rejects cross-team / unapproved access via DevTools/API check.
10. **Rollback Plan:** Revert Phase 04B code commit and drop only new empty Phase 04 collections (`evaluationcycles`, `evaluationtemplates`, `evaluationassignments`, `evaluationevidences`) + `v2` partial index on `evaluations`. Existing Phase 01–03 collections and legacy evaluations remain 100% untouched.
11. **Acceptance Criteria:**
    - Template publish succeeds with `performanceBands: []` and validates `sum(fixedCriteria) + maxCustomGoalWeight === 100`.
    - `scoringEngine` returns deterministic scores with `performanceBand: null` when bands unconfigured.
    - `/api/reports/generate-pdf` and `/api/evaluations` never expose peer evaluator identity or draft/rejected evaluations to an evaluatee.
    - `npm test` and `npm run lint` pass with zero errors.
12. **Owner Approval Gate (Gate 1):** Owner reviews Phase 04B test results, `DEC-02` read-only DB inspection output (if newly accessible), and confirms `EvidenceStorageProvider` target before Phase 04C starts.

---

### Stage 2: Phase 04C — Admin Template Builder, Cycle Management & Custom Goal / Peer Roster UI

1. **Scope:** Build policy-free Admin configuration UIs (Templates, Cycles, Cohort Enrollment dry-run) and Unit Manager/Team Leader Peer Assignment & Custom Goals UIs under `/evaluations/**`, while cleaning up broken UI links (` SelfEvaluationForm.jsx` leading space, `/team-leader/overview` dead `/employee/evaluations` link).
2. **Dependencies:** Phase 04B complete + Gate 1 sign-off.
3. **Deliverables:**
   - `/evaluations/admin/templates` (builder supporting arbitrary scales, anchors, component weights, optional bands kept empty/unconfigured by default, `student_import` disabled per `DEC-08`, publish & clone).
   - `/evaluations/admin/cycles` & `/evaluations/admin/cycles/[id]` (window controls, policy gating alerts, dry-run cohort enrollment preview, cycle transitions).
   - `/evaluations/manage/assignments` (unit-scoped peer assignment within template bounds, `PUT /goals` custom-goal definition/approval, override request UI).
   - Rename `components/forms/ SelfEvaluationForm.jsx` and update import; repair `/team-leader/overview` link; maintain full legacy form compatibility.
4. **Database Changes:** None (uses Phase 04B schemas).
5. **Migration Strategy:** Zero backfill; cycle dry-run verifies `EmploymentAssignment` + `User` category readiness and reports missing `employeeCategory`/`supervisor` metadata cleanly before launch.
6. **Security Requirements:** Admin-only template/cycle pages gated both in UI and API (`403` for non-admin); peer & goal management restricted strictly to `orgSnapshot` unit scope; `employee`-role `Department.manager` reaches `/evaluations/manage/**` without global admin access.
7. **Privacy Requirements:** Cohort enrollment preview exposes minimal necessary org fields; custom goal approvals exclude sensitive HR/DOB data; audit trail records `EVALUATION_TEMPLATE_*`, `EVALUATION_CYCLE_*`, `EVALUATION_PEER_ASSIGNED`, `EVALUATION_GOALS_UPDATED`.
8. **Automated Test Requirements:**
   - Integration tests for cycle launch `dryRun: true` vs live launch, `orgSnapshot` immutability across post-launch `User.department` transfer, `PUT /goals` weight enforcement & lock after evaluation submission (`409`), and non-admin template/cycle mutation denial (`403`).
9. **Manual / Browser Verification:** Chrome E2E verification (light + dark mode) creating & publishing a sample configurable template (with empty bands), running cycle dry-run & launch, assigning peers, and approving custom goals as both `team-leader` and delegated `Department.manager`.
10. **Rollback Plan:** Revert Phase 04C UI routes cleanly; Phase 04B APIs remain intact; any test `EvaluationCycle` drafts can be soft-archived without affecting Phase 01–03 records.
11. **Acceptance Criteria:**
    - Zero hardcoded ASTU category criteria, weights, or grading bands exist in UI components.
    - Mid-cycle user department transfer leaves existing cycle `EvaluationAssignment.orgSnapshot` unchanged.
    - Legacy employee evaluation UI continues operating without regression.
12. **Owner Approval Gate (Gate 2):** Owner confirms deployment `EvidenceStorageProvider` credentials/config (`DEC-04`) and peer anonymity UX before Phase 04D starts.

---

### Stage 3: Phase 04D — Evaluation Execution, Supervisor Scoring, Private Evidence, Multi-Step Approval & Appeals

1. **Scope:** Deliver full evaluation execution (`save-draft`, `submit`, supervisor appraisal forms replacing discarded `Task` scoring), `EvidenceStorageProvider` + authenticated evidence streaming, sequential multi-step `approve-step` + `finalize`, configurable appeals (`disabled` by default per `DEC-09`), and complete legacy UI migration + 6-step legacy endpoint deprecation (`COR-11`).
2. **Dependencies:** Phase 04C complete + Gate 2 + Owner storage config (`DEC-04`).
3. **Deliverables:**
   - Backend APIs: `save-draft`, `submit`, `review`, `approve-step`, `finalize`, `acknowledge`, `appeal`, `resolve-appeal`, and `/api/evaluation-evidence/**` (`LocalPrivateStorageAdapter` dev + `ObjectStorageAdapter` prod).
   - Unified Employee & Reviewer UI (`/evaluations/inbox`, `/evaluations/[id]/fill`, `/evaluations/review`, `/evaluations/assignments/[id]`): self-eval, assigned peer-eval, supervisor evaluation (actually writing `Evaluation` v2 records), private evidence upload/download, empty-state handling (no infinite spinner), multi-step approval queue, employee acknowledgment, and conditional appeal UI (hidden while `appealConfig.enabled === false`).
   - Legacy UI cutover & 6-step endpoint deprecation (`COR-11`): update legacy navigation links to Phase 04 workspaces; verify zero remaining UI callers (`grep` check); decommission `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` to `410 Gone` ONLY after Phase 04D E2E passes.
4. **Database Changes:** None to schemas (uses `EvaluationEvidence` & `Evaluation` v2 created in 04B).
5. **Migration Strategy:** Strict `{ schemaVersion: 2 }` separation ensures legacy submissions cannot blend into active cycles; legacy `Task` records remain readable for operational task tracking without driving evaluation weights.
6. **Security Requirements:** Magic-byte + MIME + SHA-256 validation + file/assignment quotas on evidence upload; compensating storage delete on DB failure; zero `public/` URLs; `GET /api/evaluation-evidence/[id]` enforces auth & blocks evaluatee download of peer evidence (`403`); sequential `approvalSteps[]` enforces separation of duties (`403`); post-finalization mutations blocked (`409`).
7. **Privacy Requirements:** Evaluatees see zero peer evaluator identities, filenames, timestamps, or unreleased drafts; `blindSupervisorUntilSelfSubmitted` hides `self` values from supervisor until submitted; `minPeersForAggregate` suppression respected when configured.
8. **Automated Test Requirements:**
   - End-to-end integration tests covering: `draft -> save-draft -> submit -> request_revision -> resubmit -> approve-step (multi-step) -> finalize -> acknowledge`, plus conditional `appeal -> resolve-appeal` keeping original `Evaluation` immutable.
   - Security tests: IDOR cross-unit checks, `evaluatee` peer-evidence download denial (`403`), MIME spoofing upload rejection (`422`), `blindSupervisorUntilSelfSubmitted` API payload verification, concurrent double-submit/double-approve race tests (`409`), and post-finalization tampering denial (`409`).
9. **Manual / Browser Verification:** Full Chrome E2E across `employee`, `team-leader`, delegated `Department.manager`, and `admin` flows including file upload/download, revision loop, and light/dark UI checks.
10. **Rollback Plan:** Restore legacy routes before `410` switch (keep feature flag `ENABLE_LEGACY_EVAL_SUBMIT` during compatibility window); revert Phase 04D UI/API commits; quarantined dev evidence blobs preserved intact.
11. **Acceptance Criteria:**
    - Zero `1–4` vs `0–100` corruption and zero `no -> weight` bugs.
    - All lifecycle transitions write verified `AuditLog` entries with `correlationId` and zero sensitive leaks.
    - Zero remaining frontend callers of `/api/self-evaluation/submit` or `/api/peer-evaluation/submit` before `410` activation.
12. **Owner Approval Gate (Gate 3):** Owner & HR confirm legacy deprecation completion, official transcript specimen/contact metadata (`REQ-14`), bilingual Amharic requirements (`DEC-05`), and `DEC-02` DB inspection/backup sign-off before Phase 04E starts.

---

### Stage 4: Phase 04E — Institutional Analytics, Multilingual PDF/CSV Exports, Verified Migration & Release QA

1. **Scope:** Implement server-computed cycle analytics, UTF-8 / Ethiopic Amharic server-side PDF & formula-safe CSV exports, replace broken Admin/Team/Employee report pages, and run `DEC-02`-gated legacy read-only inspection / archival migration (ONLY if Owner approves after inspection + backup + dry-run + rollback test).
2. **Dependencies:** Phase 04D complete + Gate 3 + official ASTU letterhead/contact metadata (`REQ-14`) + approved server PDF library (`pdfkit` + Noto Sans / Noto Sans Ethiopic TTF).
3. **Deliverables:**
   - APIs: `/api/reports/evaluations/summary`, `/api/reports/evaluations/employee/[id]`, `/api/reports/evaluations/export` (`pdfkit` + Noto Sans Ethiopic PDF + CSV formula neutralization).
   - Replace stubbed [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js) (`type=performance`), repair [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx) download (`no alert`), repair [app/team-leader/peer-and-self-report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx) empty fetch, upgrade [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx) & [app/report/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx) to cycle DTOs + Legacy Pre-Cycle Archive tab (`/api/evaluations/legacy`).
   - Verified `scripts/migrate-phase04.mjs` supporting `--inspect-only`, `--dry-run`, `--apply`, and `--rollback` modes (NEVER executed without `DEC-02` 8-step approval).
4. **Database Changes:** Only executed **if** Owner approves `DEC-02` non-destructive `schemaVersion: 1` tagging on verified legacy records after backup & dry-run.
5. **Migration Strategy:** Strictly follow `DEC-02` 8-step procedure; legacy `{ schemaVersion: { $ne: 2 } }` data stays cleanly separated from `v2` reports regardless of whether backfill runs.
6. **Security Requirements:** Scope checks (`orgSnapshot.departmentAncestors`) on all report/export endpoints; CSV injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`); `AuditLog` (`EVALUATION_REPORT_EXPORTED`) on every download.
7. **Privacy Requirements:** Peer anonymity preserved in PDFs & JSON reports; statistical threshold suppression (`minGroupSizeForStats`) enforced if configured; zero fake placeholder institution details (`+234890 747`, `example@astu.edu.et`) in exports.
8. **Automated Test Requirements (`COR-14`):**
   - Analytics aggregation accuracy & cross-unit isolation tests.
   - CSV formula-injection neutralization tests.
   - Multilingual PDF verification suite: test mixed Amharic Ge'ez + English table fixtures (`pdfkit` + Noto Sans Ethiopic), programmatically verify embedded UTF-8 text extraction (zero missing-glyph boxes) and multi-page headers/footers/page numbers.
   - `scripts/migrate-phase04.mjs` dry-run & rollback integration tests on ephemeral/isolated test DB.
9. **Manual / Browser Verification:** Visual inspection of rendered multi-page Amharic/English PDF transcripts; full production build (`npm run build`), `npm run lint`, `npm test`, and Chrome E2E verification across Admin, Team Leader, and Employee report workflows.
10. **Rollback Plan:** Revert Phase 04E routes/UI; restore legacy JSON report views if needed; run `scripts/migrate-phase04.mjs --rollback` (or restore verified MongoDB snapshot) if `schemaVersion: 1` tag was applied.
11. **Acceptance Criteria:**
    - Server-generated PDF streams valid `application/pdf` containing verified cycle scores, zero unapproved/peer-identity leaks, dynamic institutional metadata (zero hardcoded fake `+234890 747` / `example@astu.edu.et`), and readable Amharic/English table text.
    - `npm run lint`, `npm test`, and `npm run build` pass cleanly with zero critical/high defects.
12. **Owner Approval Gate (Final Release Gate):** Formal Phase 04 Release Readiness Audit & Owner Sign-Off prior to production deployment.

