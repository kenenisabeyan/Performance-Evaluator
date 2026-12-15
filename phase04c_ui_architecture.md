# Phase 04C — Evaluation Management UI Architecture & Implementation Plan (ASTU-EPMS)

**Date:** 2026-12-14  
**Phase:** Phase 04C — Evaluation Management UI & Workspace Development  
**Baseline:** Approved Phase 04A `v2.0` Architecture & Conditionally Approved Phase 04B Backend (`72/72` tests passing)  
**Scope Boundary:** Frontend workspaces & shared components strictly backed by Phase 04B APIs; **zero** Phase 04D workflow execution (`/submit`, `/review`, `/approve-step`, `/finalize`, `/appeal`, binary evidence uploads) and **zero** invented ASTU HR policies.

---

## 1. Unified Route Map (`/evaluations/**`)

All new Phase 04C pages reside under `/evaluations/**` so `middleware.js` (`L39-L41`) permits authenticated `admin`, `team-leader`, and delegated `employee`-role unit managers (`Department.manager` / `orgSnapshot.supervisor`) without loosening `/admin/**` or `/team-leader/**` edge role guards (`DEC-01` / `COR-04`).

| Route | Allowed Actors (UI Guard + API Enforcement) | Primary Purpose & Existing APIs Used |
|---|---|---|
| `/evaluations` | All authenticated (`employee`, `team-leader`, `admin`) | **Employee Evaluation Hub & Status Dashboard:** Active cycle overview, personal assignment status & readiness, custom-goal drafting (`PUT /api/evaluation-assignments/[id]/goals` when `allowCustomGoals: true`), draft note preparation (`POST /api/evaluations/save-draft`), read-only Legacy Pre-Phase-04 Archive (`GET /api/evaluations/legacy`), and links to active legacy forms (`COR-11` preserved until Phase 04D). |
| `/evaluations/manage` | `admin`, `team-leader`, delegated `Department.manager` (`ancestors`), `Team.leader`, `orgSnapshot.supervisor` | **Team Leader & Delegated Unit Manager Workspace:** Unit progress funnel, cycle participation table scoped by `orgSnapshot`, peer anonymity/blind-supervisor indicators, custom-goal review/approval (`PUT /api/evaluation-assignments/[id]/goals`), published templates catalog (`GET /api/evaluation-templates`), and unit legacy archive (`GET /api/evaluations/legacy`). |
| `/evaluations/assignments/[id]` | Scoped `evaluatee`, assigned rater, `orgSnapshot` manager/supervisor, `admin` (`403` for unauthorized callers) | **Evaluation Assignment Dossier Detail:** Frozen `orgSnapshot` (with mid-cycle transfer preservation notice), frozen `templateSnapshot` component breakdown, custom goals builder & approval workflow (`PUT /goals`), rater roster (server-redacted peer identities), cycle visibility policy state, and scheduled Phase 04D action notice. |
| `/evaluations/admin` | `admin` strictly (`non-admin` redirected/denied) | **Admin Evaluation Management Hub & Progress Dashboard:** Institutional template/cycle/assignment summary metrics, cycle completion breakdown (`completionSummary` from `GET /api/evaluation-cycles/[id]`), unconfigured HR policy readiness tracker (`performanceBands`, `approvalChainTemplate`, `appealConfig`, `enableStudentEvaluation`), and legacy archive access. |
| `/evaluations/admin/templates` | `admin` strictly | **Evaluation Template Builder & Versioning Console:** Create/edit `draft` templates, configure `ratingScale` (`discrete_likert` / `percentage`, `min`/`max`/`step`, `anchors`, `normalizationMode`, `roundingPrecision`), manage `components[]` (disabling `external_import` per `DEC-08`), sections & criteria (`requiresEvidence`), live `100%` weight invariant indicators (`sum(components) === 100`, `sum(fixed) + maxCustomGoalWeight === 100`), optional `performanceBands` / `approvalChainTemplate` explicitly **empty/unconfigured by default**, `lockVersion` concurrency alerts (`409`), `Publish`, and `Clone Version`. |
| `/evaluations/admin/cycles` | `admin` strictly | **Evaluation Cycle Management List & Creation:** Create draft cycles (`periodStart`/`periodEnd`, component windows, `templateBindings`, `eligibilityRules` using `/api/admin/departments`, `visibilityPolicy`), explicit unconfigured policy locks (`DEC-07`/`DEC-08`/`DEC-09`/`COR-09`), and cycle status filters (`GET /api/evaluation-cycles`). |
| `/evaluations/admin/cycles/[id]` | `admin` strictly | **Cycle Detail, Dry-Run Preview, Launch & Transitions:** Edit unlaunched cycle settings (`PATCH` with `lockVersion`), run **`dryRun: true`** cohort readiness check (`eligibleCount`, `skippedCount`, `unmatchedEmployees`) via `POST /launch`, execute live cycle launch, view live `completionSummary` progress bars, and perform audited `lock_review` / `reopen` / `close` / `archive` transitions (`POST /transition` with mandatory reason). |
| `/evaluations/admin/assignments` | `admin` strictly | **Cycle Enrollment & Assignment Directory:** Filter cycle/status/department/team assignments (`GET /api/evaluation-assignments`), view frozen `orgSnapshot` vs current placement, and enroll individual eligible employees (`POST /api/evaluation-assignments` picking cycle, employee from `/api/admin/employees`, and published template). |

---

## 2. Shared Component Architecture (`components/evaluations/`)

1. **`EvaluationsShell.jsx` (`app/evaluations/layout.jsx`):**
   - Single responsive portal shell (matching existing light-theme ASTU `#3b41c5` / `#8D92EB` visual system) fetching `/api/profile` + probing `GET /api/evaluation-templates?limit=1` (`200` -> reveals delegated manager navigation even for `employee`-role `Department.manager`, `403` -> plain employee navigation).
   - Provides mobile drawer toggle, active route highlighting, single top navbar + single left sidebar (never duplicating navbars), Profile link, Portal Back link, and `signOut({ callbackUrl: '/auth/login' })`.
2. **`EvaluationStatusBadge.jsx`:**
   - Consistent badge mapping for template (`draft`, `published`, `retired`), cycle (`draft`, `scheduled`, `active`, `review_locked`, `closed`, `archived`), assignment (`pending`, `in_progress`, `ready_for_review`, `under_review`, `revision_requested`, `approved`, `finalized`, `appealed`, `appeal_resolved`, `exempt`), and goal (`draft`, `submitted`, `approved`, `locked`) states.
3. **`PolicyUnconfiguredBanner.jsx`:**
   - Reusable warning/status banner displaying unconfigured HR policy states cleanly without inventing numeric defaults (`DEC-07` `performanceBands: []`, `DEC-08` `enableStudentEvaluation: false`, `DEC-09` `appealConfig.enabled: false`, `COR-09` `approvalChainTemplate: []`).
4. **`CustomGoalsManager.jsx`:**
   - Shared custom-goal editor & approval control backing `PUT /api/evaluation-assignments/[id]/goals` (`save_draft`, `submit_for_approval`, `approve`).
   - Enforces UI hints + server authority: shows `maxCustomGoalWeight` target, blocks evaluatees from seeing/clicking `Approve` (`403` Separation of Duties enforced server-side too), handles `409` locked/concurrency errors cleanly, and shows locked state once dependent evaluations submit.
5. **`LegacyArchivePanel.jsx`:**
   - Shared read-only view calling `GET /api/evaluations/legacy` (`{ schemaVersion: { $ne: 2 } }`) displaying pre-Phase-04 evaluations with `legacyWarning` banner, anonymized peer indicator, and pagination.

---

## 3. Data Flows, Concurrency & Security Guarantees

1. **Zero Client Scoring Authority:** Template builder displays helper weight totals for usability only; all structural invariants, component/criteria weight checks (`422`), draft scoring previews (`save-draft`), and goal weights (`PUT /goals`) are enforced authoritatively by Phase 04B backend routes.
2. **Optimistic Concurrency (`lockVersion`) & Flicker-Free Silent Refreshes:** Template `PATCH`/`publish`, cycle `PATCH`/`launch`/`transition`, goal `PUT /goals`, and draft saves send `lockVersion` from the last fetched document and surface explicit HTTP `409` conflict banners with one-click data reload. After successful mutations on Assignment Dossier and Cycle Detail, `loadDossier({ silent: true })` and `loadCycle({ silent: true })` (plus optimistic `customGoals`/`lockVersion` merge in `CustomGoalsManager`) refresh backend state without unmounting active form cards or clearing confirmation banners.
3. **Accessibility & Responsive Layout:** Single responsive navbar (`EvaluationsShell`) exposes explicit accessible button names across viewports (including `aria-label="Sign Out"` on narrow viewports `<640px`), explicit `<label htmlFor="...">` bindings on evaluation controls, keyboard focusability, and horizontal scroll wrappers inside tables to avoid viewport overflow (`0px` horizontal overflow across `1366x900`, `768x1024`, and `390x844`).
4. **Delegated Organizational Scope & Privacy:**
   - Non-admin unit managers (`team-leader` or `employee` `Department.manager`) access `/evaluations/manage` via `GET /api/evaluation-assignments` and `GET /api/evaluation-assignments/[id]` filtered server-side by historical `orgSnapshot` (`departmentAncestors`, `team`, `supervisor`).
   - Evaluatees never see unreleased component scores, peer evaluator identities, or `blindSupervisorUntilSelfSubmitted` hidden items; UI explicitly renders server-redacted states (`Anonymous Peer (Redacted)`, `Assigned Supervisor`, `You (Assigned Rater)`) without exposing raw 24-hex ObjectIds.
5. **Admin Portal Integration & Legacy Link Hygiene:**
   - Replaced `components/forms/ SelfEvaluationForm.jsx` -> `components/forms/SelfEvaluationForm.jsx` and updated `app/team-leader/self-evaluationform/page.jsx`.
   - Repaired broken `<Link href="/employee/evaluations">` in `app/team-leader/overview/page.jsx` -> `/evaluations/manage`.
   - Added entry links to `/evaluations/admin`, `/evaluations/manage`, and `/evaluations` inside `AdminLayout.jsx`, `app/admin/dashboard/page.jsx`, `TeamLeaderLayout.jsx`, `components/DashboardLayout.jsx`, and `app/employee/employee-dashboard/page.jsx`.

---

## 4. Verification Strategy Executed

1. **Automated Unit & Integration Suite (`npm test`):**
   - Covers Phase 01–04B plus [phase04c-ui-contracts.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04c-ui-contracts.test.mjs) (`75/75` tests across `6` suites on isolated ephemeral MongoDB `8.0` instances).
2. **Static Lint & Production Build:**
   - `npm run lint` (`0` warnings/errors) and `npm run build` (Next.js `15.4.5`, exit code `0`, `75/75` static pages).
3. **Isolated Real Chrome E2E (`playwright-core` `devDependency` + local `chrome.exe` + isolated profile + ephemeral `mongod.exe`):**
   - Drives real hydrated UI across desktop (`1366x900`), tablet (`768x1024`), and mobile (`390x844`) for Admin, Employee, Team Leader, and Delegated `employee`-role Department Manager flows without touching any user Chrome profile or production MongoDB Atlas.
