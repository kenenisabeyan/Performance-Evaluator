# System Workflows, Use Cases & Sequence Models (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-06`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-01`)  
**Covers:** Part 5 — End-to-End Workflow Specifications (`UC-01`–`UC-10`) & Mermaid Diagrams across all functional domains.  
> **Revision History:** `v1.0` (2026-12-15) initial workflows -> `v1.1` (2026-12-15) gave `UC-10` its own level-3 heading so programmatic `UC-01`–`UC-10` extraction matches the `10` documented use cases cleanly.

---

## 1. Workflow Status Overview & Architecture Diagrams

### 1.1 Evaluation Lifecycle State Machine (`Evaluation` v2 & `EvaluationAssignment`)

```mermaid
stateDiagram-v2
    [*] --> pending: Cycle Launch Freezes Snapshot
    pending --> in_progress: Goal Draft / Component Draft Saved
    in_progress --> ready_for_review: All Required Components Submitted (Phase 04D)
    ready_for_review --> under_review: Multi-Step Reviewer Opens Step (Phase 04D)
    under_review --> revision_requested: Reviewer Rejects Component (superseded=true)
    revision_requested --> in_progress: Replacement Evaluation Drafted & Submitted
    under_review --> approved: Final Approval Step Complete (SoD Enforced)
    approved --> finalized: Composite Score Computed & Locked (scoringEngine)
    finalized --> appealed: Appeal Window Active & Employee Appeals (DEC-09 Conditional)
    appealed --> appeal_resolved: Authorized Adjudicator Resolves (Original Preserved)
```

### 1.2 Delegated Org Scope & Separation of Duties Sequence

```mermaid
sequenceDiagram
    actor Emp as Employee (Evaluatee)
    actor Mgr as Delegated Dept Manager (role=employee)
    participant API as Next.js App Router API
    participant Authz as lib/authz.js + privacy.js
    participant DB as MongoDB

    Emp->>API: PUT /goals (action=save_draft)
    API->>Authz: assertEvaluationAssignmentScope(manage_goals)
    Authz-->>API: Evaluatee match (OK)
    API->>DB: Save customGoals[status=draft], lockVersion+1 + AuditLog

    Emp->>API: PUT /goals (action=approve)
    API->>Authz: Check SoD (action===approve && actor===evaluatee)
    Authz-->>API: 403 Forbidden (Self-approval blocked)

    Mgr->>API: GET /api/evaluation-assignments/[id]
    API->>Authz: assertEvaluationAssignmentScope(view -> orgSnapshot subtree)
    Authz->>DB: Check callerSubmittedSupervisorEval
    Authz-->>API: redactAssignmentForActor (blindSelfEvaluationMasked=true)

    Mgr->>API: PUT /goals (action=approve, lockVersion)
    API->>Authz: Delegated manager != evaluatee -> OK
    API->>DB: Set customGoals[status=approved], lockVersion+1 + AuditLog
```

---

## 2. Detailed Domain Use Cases (12-Attribute Format)

### UC-01 — Authentication, Account Approval & Session Revocation (`FR-IAM`)
1. **Actors:** Unauthenticated User (`UR-06`), System Admin (`UR-01`).
2. **Preconditions:** Active MongoDB; password matches complexity policy (`8–128`, upper/lower/digit).
3. **Trigger:** Public registration submission (`/auth/register`), login (`/auth/login`), password change (`/api/auth/change-password`), or admin deactivation (`/api/users/[id]/status`).
4. **Main Workflow (`VERIFIED FACT`):** User registers (`isActive: false`, `approvalStatus: 'pending'`) -> Admin approves -> User logs in via portal matching `User.role` -> NextAuth writes JWT with `tokenVersion`.
5. **Alternative Workflows:** Admin rejects (`rejectionReason` recorded, `isActive: false`, `tokenVersion++`); password change verifies current password (`comparePassword`) and bumps `tokenVersion`.
6. **Failure Conditions:** Duplicate email (`409`), escalated role on `/register` (`403`), bad credentials (`CredentialsSignin`), rate limit exceeded (`429`), deactivated/stale `tokenVersion` (`401`).
7. **Authorization Checks:** `/api/users/[id]/status` requires `admin` (`403`) & forbids self-deactivation (`400`); `requireAuth()` verifies live `User.isActive` & `tokenVersion`.
8. **Data Changes:** Updates `User.isActive`, `approvalStatus`, `approvedBy/At` or `rejectedBy/At`, `password` (single bcrypt hash), `tokenVersion`.
9. **Audit Events:** `USER_CREATED`, `USER_APPROVED`, `USER_REJECTED`, `USER_STATUS_CHANGED`, `PASSWORD_CHANGED`.
10. **Notifications:** `NOT IMPLEMENTED` (`FR-NTF-02` future email/in-app notice on account activation or password reset).
11. **Postconditions:** Only active approved users hold valid sessions; invalidated tokens cannot invoke any protected API.
12. **Acceptance Criteria:** `security-auth.test.mjs` Tests 1–15 pass (`15/15`).

---

### UC-02 — Employee Onboarding, Photo Upload & Lifecycle Management (`FR-EMP`)
1. **Actors:** System Admin (`UR-01`), Employee (`UR-06`).
2. **Preconditions:** Active `Department` and optional `Team` / `supervisor` exist in DB.
3. **Trigger:** Admin submits onboarding form (`POST /api/new-user`) or lifecycle transition (`PATCH /api/admin/employees/[id]`).
4. **Main Workflow (`VERIFIED FACT`):** Admin provides identity, unit, supervisor, category, and optional JPG/PNG/WEBP avatar (`<= 2MB`) -> `saveProfileImage` verifies magic bytes -> `withTransaction` saves `User`, updates `Department.employees` / `Team.members`, and creates initial `EmploymentAssignment`.
5. **Alternative Workflows:** Employee updates self contact/photo via `PUT /api/employee/profile` (`DEF-06` returns populated org refs); Admin marks `employmentStatus: 'terminated'` or `'retired'`.
6. **Failure Conditions:** Duplicate `email`/`employeeId` (`409`), invalid magic bytes (`422`), self-supervision (`422`), employee/admin attempt to mutate protected fields via wrong endpoint (`403`), transaction failure rolls back user & org arrays.
7. **Authorization Checks:** `requireAuth({ roles: ['admin'] })` on onboarding/HR writes; `requireAuth()` self-only on `/api/employee/profile`.
8. **Data Changes:** `User`, `Department.employees`, `Team.members`, initial/updated `EmploymentAssignment`; local avatar file under `public/uploads/profiles` (`INFRASTRUCTURE DEPENDENCY` for prod S3).
9. **Audit Events:** `USER_CREATED`, `USER_UPDATED`, `EMPLOYMENT_STATUS_CHANGED`.
10. **Notifications:** `NOT IMPLEMENTED` (future onboarding welcome message).
11. **Postconditions:** Employee record created atomically or zero partial records persisted; terminated staff immediately lose session access.
12. **Acceptance Criteria:** `phase02` Tests 1–5, 18 and `phase03` Tests 1–15 pass.

---

### UC-03 — Organizational Unit Hierarchy & Atomic Transfers (`FR-ORG`)
1. **Actors:** System Admin (`UR-01`).
2. **Preconditions:** Active source/destination `Department`s, optional `Team`s, and target employee exist.
3. **Trigger:** Admin transfers employee (`PATCH /api/admin/employees/[id]`), updates `Department.parentUnit`, or modifies `Team.members`.
4. **Main Workflow (`VERIFIED FACT`):** Validates target unit & same-dept team rules -> inside `withTransaction`, closes prior active `EmploymentAssignment` (`endDate`, `isCurrent: false`), inserts new immutable `EmploymentAssignment` (`department_transfer` / `team_change` / `supervisor_change`), syncs `User` + `Department.employees` + `Team.members`.
5. **Alternative Workflows:** Org reorganization creates new child `Department` (`ancestors` materialized automatically in `Department.pre('save')`).
6. **Failure Conditions:** Circular `parentUnit` hierarchy (`422`), cross-department team assignment (`422`), self-supervisor (`422`), unauthorized team-leader/employee (`403`).
7. **Authorization Checks:** Strictly `admin` (`403` for `team-leader`/`employee`).
8. **Data Changes:** `Department`, `Team`, `User`, append-only `EmploymentAssignment`.
9. **Audit Events:** `DEPARTMENT_CREATED`, `DEPARTMENT_UPDATED`, `DEPARTMENT_TRANSFER`, `TEAM_CREATED`, `TEAM_UPDATED`, `TEAM_ASSIGNMENT_CHANGED`, `SUPERVISOR_CHANGED`.
10. **Notifications:** `NOT IMPLEMENTED` (future manager transfer notification).
11. **Postconditions:** Historical assignments remain untouched (`isCurrent: false`); previously frozen `EvaluationAssignment.orgSnapshot` remains intact.
12. **Acceptance Criteria:** `phase02` Tests 6–10 and `phase03` Tests 16–19 pass.

---

### UC-04 — Employee Self-Service Hub & Custom Goals (`FR-ESS`)
1. **Actors:** Employee (`UR-06`), Delegated Unit Manager / Supervisor (`UR-02` / `UR-03` / `UR-04`).
2. **Preconditions:** Active `EvaluationCycle` launched; `EvaluationAssignment` has `allowCustomGoals: true` on at least one template component; no dependent non-draft evaluation submitted yet.
3. **Trigger:** Evaluatee opens `/evaluations` -> Assignment Dossier -> clicks `Add Custom Goal` (`PUT /api/evaluation-assignments/[id]/goals`).
4. **Main Workflow (`VERIFIED FACT`):** Evaluatee drafts goal rows (`save_draft`) -> submits when weight sum equals `maxCustomGoalWeight` (`submit_for_approval`) -> Delegated Unit Manager / Team Leader / Admin (never evaluatee!) clicks `Approve Goals` (`approve`) -> UI refreshes silently without losing confirmation state.
5. **Alternative Workflows:** Goal updates rejected after dependent component submission (`409`); stale `lockVersion` surfaces `409` conflict + `Reload`.
6. **Failure Conditions:** Self-approval attempt (`403` SoD), wrong weight sum on submit/approve (`422`), duplicate `goalId` (`422`), locked status (`409`).
7. **Authorization Checks:** `assertEvaluationAssignmentScope('manage_goals')`; `action === 'approve' && isEvaluatee` returns `403` for ALL roles including `admin`; UI hides `Approve Goals` from evaluatee.
8. **Data Changes:** Updates `EvaluationAssignment.customGoals[]` and increments `lockVersion`.
9. **Audit Events:** `EVALUATION_GOALS_UPDATED` (with sanitized `orgContext`).
10. **Notifications:** `NOT IMPLEMENTED` (future goal-submitted / goal-approved alert).
11. **Postconditions:** Approved goals lock upon component submission and count toward `scoringEngine.scoreComponentSubmission`.
12. **Acceptance Criteria:** `phase04b` #4, #7, `phase04c-ui-contracts` #2, and Chrome E2E scenarios pass.

---

### UC-05 — Template Configuration, Cycle Dry-Run, Launch & Draft Evaluation (`FR-EVL`)
1. **Actors:** System Admin (`UR-01`), Assigned Raters (`UR-04`, `UR-05`, `UR-06`).
2. **Preconditions:** Active approved staff with `EmploymentAssignment` metadata; zero unauthorized HR policy toggles (`DEC-07/08/09`).
3. **Trigger:** Admin creates/publishes template (`/evaluations/admin/templates`), creates cycle (`/evaluations/admin/cycles`), executes `dryRun: true` + live `/launch`, and raters draft component scores (`/api/evaluations/save-draft`).
4. **Main Workflow (`VERIFIED FACT`):** Admin builds template (`components[]` sum `100%`, `fixed + customGoals` sum `100%`, `performanceBands: []`) -> Publishes (immutable) -> Creates cycle bound to published template -> Runs `dryRun: true` (`0` DB writes) -> Launches cycle atomically creating `EvaluationAssignment` docs with frozen `orgSnapshot` + `templateSnapshot` -> Assigned raters save drafts (`POST /api/evaluations/save-draft`) scored deterministically via `scoringEngine`.
5. **Alternative Workflows:** Clone published template -> draft `v+1`; Admin pauses/locks/closes cycle (`POST /transition` with mandatory audit reason); incomplete evaluations fail final scoring unless `renormalize`/`zero_fill` configured.
6. **Failure Conditions:** Publishing unbalanced weights (`422`), enabling student eval (`422`), missing required bands/approval chain when gated (`422`), concurrent launch/draft collision (`409` `VersionError` / `E11000`), unassigned rater saving draft (`403`).
7. **Authorization Checks:** Admin-only on template/cycle mutations; `/save-draft` checks live rater assignment on active cycle.
8. **Data Changes:** `EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, `Evaluation` (`schemaVersion: 2`, `status: 'draft'`).
9. **Audit Events:** `EVALUATION_TEMPLATE_CREATED`, `EVALUATION_TEMPLATE_UPDATED`, `EVALUATION_TEMPLATE_PUBLISHED`, `EVALUATION_CYCLE_CREATED`, `EVALUATION_CYCLE_LAUNCHED`, `EVALUATION_CYCLE_STATE_CHANGED`, `EVALUATION_DRAFT_CREATED`.
10. **Notifications:** `NOT IMPLEMENTED` (`FR-NTF-02` cycle launch alert planned).
11. **Postconditions:** Frozen `v2` assignments isolated from future HR transfers & legacy `v1` evaluations.
12. **Acceptance Criteria:** `phase04b` #1–9 and Chrome E2E Admin + Employee scenarios pass (`14/14`).

---

### UC-06 — Future Execution: Evaluation Submission, Multi-Step Approval, Finalization & Appeals (`FR-EVL-08`–`11`)
1. **Actors:** Raters (`UR-04`–`UR-06`), Multi-Step Reviewers (`UR-01`, `UR-02`, `UR-03`), Employee (`UR-06`).
2. **Preconditions:** `NOT AUTHORIZED — ON HOLD` (Phase 04D owner sign-off, `ACT-02` evidence storage config, and `approvalChainTemplate` / `appealConfig` ASTU HR sign-off where enabled).
3. **Trigger:** Rater clicks Submit -> Step Reviewer opens dossier -> Approve / Request Revision -> Finalize -> Optional Appeal (`if appealConfig.enabled`).
4. **Target Workflow (`NOT IMPLEMENTED` / `NOT AUTHORIZED`):** `submit` validates completeness & required `EvaluationEvidence` -> `review_locked` / `under_review` enforces sequential `approvalSteps[]` (SoD blocks any approver who is evaluatee or component rater) -> `request_revision` marks target `Evaluation.superseded = true` -> final `approve-step` triggers atomic `computeCompositeScore` & locks `Evaluation` (`finalized`) -> Employee acknowledges or conditionally submits post-finalization `appeal` preserving original scores unchanged.
5. **Audit Events:** `EVALUATION_SUBMITTED`, `EVALUATION_REVISION_REQUESTED`, `EVALUATION_APPROVAL_STEP_DECIDED`, `EVALUATION_FINALIZED`, `EVALUATION_ACKNOWLEDGED`, `EVALUATION_APPEAL_SUBMITTED`, `EVALUATION_APPEAL_RESOLVED`.
6. **Acceptance Criteria:** Zero client weights accepted; multi-step SoD tests (`403`), revision replacement unique-index tests, and `appealConfig` disabled gate tests pass prior to Phase 04D release.

---

### UC-07 — Reporting, Analytics & Multilingual Exports (`FR-REP`)
1. **Actors:** Admin (`UR-01`), Delegated Unit Manager (`UR-02`), Team Leader (`UR-03`), Employee (`UR-06`).
2. **Preconditions:** Finalized/released evaluations exist (`v2`) or approved historical archive (`v1`).
3. **Trigger:** Admin/Manager opens `/evaluations/admin`, `/evaluations/manage`, or triggers PDF/CSV export (Phase 04E).
4. **Current + Target Workflow (`VERIFIED FACT` Legacy Block / `NOT IMPLEMENTED` Phase 04E):** Currently `POST /api/reports/generate-pdf` safely returns `501` for `format: 'pdf'` and strictly redacts peer identities & drafts for JSON callers; cycle summary dashboard (`GET /api/evaluation-cycles/[id]`) renders progress counts cleanly. In Phase 04E (`NOT AUTHORIZED`), `GET /api/reports/evaluations/summary` & `/export` compute aggregated unit metrics via `orgSnapshot`, enforce `minPeersForAggregate`/`minGroupSizeForStats`, neutralize CSV formula prefixes, and render multi-page English + Amharic PDF via `pdfkit` + Noto Sans Ethiopic.
5. **Audit Events:** `EVALUATION_REPORT_EXPORTED`.
6. **Acceptance Criteria:** Unit managers never see cross-department metrics (`403`); evaluatees never see drafts or peer identities; Ethiopic Ge'ez table text extracts cleanly from exported PDFs.

---

### UC-08 — Evidence Upload, Private Streaming & Retention (`FR-EVD`)
1. **Actors:** Assigned Raters (`UR-04`–`UR-06`), Reviewers (`UR-01`–`UR-03`).
2. **Preconditions:** Phase 04D authorized + `ACT-02` `EvidenceStorageProvider` configured (`ObjectStorageAdapter` prod / `LocalPrivateStorageAdapter` dev).
3. **Trigger:** Criterion with `requiresEvidence: true` uploads file -> Reviewer streams attachment (`GET /api/evaluation-evidence/[id]`).
4. **Target Workflow (`NOT IMPLEMENTED` / `NOT AUTHORIZED`):** Stream validates extension + magic bytes + size quota -> scans for malware (`clean`) -> stores under private UUID key outside `public/` -> saves `EvaluationEvidence` (`sha256`, `retentionLockUntil`); DB failure triggers compensating blob deletion; `GET /api/evaluation-evidence/[id]` verifies scope and **rejects evaluatee access to peer evidence (`403`)**.
5. **Audit Events:** `EVALUATION_EVIDENCE_UPLOADED`, `EVALUATION_EVIDENCE_ACCESSED`, `EVALUATION_EVIDENCE_DELETED`.

---

### UC-09 — Notifications & Reminders (`FR-NTF`)
- **Actors / Trigger / Status (`NOT IMPLEMENTED` / `NOT AUTHORIZED`):** Event bus persists `Notification` records cleanly on enrollment, goal approval, submission, revision, finalization, and deadline countdowns; optional `nodemailer` SMTP retry runs async outside core DB transactions (`INFRASTRUCTURE DEPENDENCY`: `INT-02`).

### UC-10 — Administration & Audit Review (`FR-ADM`)
- **Actors / Trigger / Status (`VERIFIED FACT`):** Admin manages users, org units, teams, templates, cycles, and audit logs (`/admin/audit-logs`); remediation logged in `FR-ADM-03` (`app/api/admin/audit-logs/route.js` `L32` whitelist needs the 4 Phase 04 entities added cleanly so Phase 04 logs filter without `400`).
