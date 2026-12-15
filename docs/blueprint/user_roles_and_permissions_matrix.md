# User Roles, Delegated Scope & Permissions Matrix (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-05`  
**Baseline Rule (`DEC-01` / `COR-04`):** Retain strictly **three** authentication session roles (`admin`, `team-leader`, `employee`). Organizational leadership (`Department.manager` across `ancestors`, `Team.leader`, `orgSnapshot.supervisor`) is resolved dynamically on the server via [lib/authz.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) without altering `User.role`.

---

## 1. System Actors & Role Definitions (`UR`)

| Actor ID | Actor Title | Session `User.role` | Scope Resolution Source | Status Label |
|---|---|---|---|---|
| `UR-01` | **System / HR Administrator** | `'admin'` | Global across active organizational units (`isAdmin: true`) — still bound by Separation of Duties (`BR-17`: cannot approve own goals or own evaluations). | `VERIFIED FACT` |
| `UR-02` | **Delegated Department / College / Directorate Manager** | `'employee'` or `'team-leader'` | `Department.manager === actor._id` spanning `Department._id` + all subordinate child units (`Department.ancestors` + frozen `orgSnapshot.departmentAncestors`). | `VERIFIED FACT` |
| `UR-03` | **Team Leader** | `'team-leader'` | `Team.leader === actor._id` or active `actor.team` membership (`team-leader` without team or managed unit receives `403`, never global visibility). | `VERIFIED FACT` |
| `UR-04` | **Assigned Component Supervisor** | Any active role | Frozen `orgSnapshot.supervisor === actor._id` or `raters[].evaluator` (`evaluationType: 'supervisor'`) on specific `EvaluationAssignment`. | `VERIFIED FACT` |
| `UR-05` | **Assigned Peer / Committee Rater** | `'employee'` or `'team-leader'` | Explicit `raters[].evaluator === actor._id` on active `EvaluationAssignment` (`peer` / `committee`); read/draft access strictly on own component. | `VERIFIED FACT` |
| `UR-06` | **Employee (Evaluatee / Self-Service)** | `'employee'` (or self-context of any role) | Own `User` record, own `EvaluationAssignment` (`evaluatee === actor._id`), own self-evaluation draft/submit, and released personal results. | `VERIFIED FACT` |

---

## 2. Boundary Enforcement Architecture (`VERIFIED FACT`)

1. **Middleware Edge Gate ([middleware.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js)):**
   - Rejects unauthenticated access (`307` -> `/auth/login` or `401` on `/api/**` excluding `/api/auth/**`).
   - Enforces coarse portal prefixes: `/admin/*` -> `admin` only; `/team-leader/*` -> `admin`, `team-leader`; `/employee/*` -> authenticated; `/evaluations/*` -> authenticated (allowing `employee`-role `Department.manager` to open `/evaluations/manage` cleanly).
2. **Authoritative Server API Boundary ([lib/authz.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js)):**
   - Middleware is **never** the sole security check. Every API calls `requireAuth()` (verifying live `isActive`, `approvalStatus !== 'rejected'`, and `tokenVersion`) + independent resource/unit scoping (`resolveActorOrgScope`, `assertEvaluationAssignmentScope`, `checkOrgSnapshotManagementScope`).

---

## 3. Comprehensive Capability & Permission Matrix

| Functional Action / Endpoint | `UR-01` Admin | `UR-02` Delegated Unit Manager (`employee`/`team-leader`) | `UR-03` Team Leader (Own Team) | `UR-04` / `UR-05` Assigned Supervisor / Peer Rater | `UR-06` Evaluatee (`employee`) | Status Label |
|---|---|---|---|---|---|---|
| Approve/Activate/Deactivate/Terminate Users | **Allow** (not self-deactivate) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | `VERIFIED FACT` |
| Read Full Employee PII (`emergencyContact`, `administrativeMetadata`) | **Allow** | Deny (`403`) | Deny (`403`; scoped profile omits HR PII) | Deny (`403`) | Own profile edit excludes HR role/id (`403` on admin) | `VERIFIED FACT` |
| Manage Department Hierarchy & Teams | **Allow** | Deny (`403`) | View own team members | Deny (`403`) | Deny (`403`) | `VERIFIED FACT` |
| Create/Edit/Publish/Clone `EvaluationTemplate` | **Allow** | Read `published` only (`403` write) | Read `published` only (`403` write) | Deny (`403`) | Deny (`403`) | `VERIFIED FACT` |
| Create/Edit/Launch/Transition `EvaluationCycle` | **Allow** | Read scoped active/closed cycles (`403` write) | Read scoped cycles (`403` write) | Read participant cycles | Read own active cycles | `VERIFIED FACT` |
| View Unit `EvaluationAssignment` List (`/evaluations/manage`) | **Allow (All)** | **Allow (Subordinate `orgSnapshot` subtree)** | **Allow (Scoped `orgSnapshot.team` / supervisor)** | Own rated assignments only | Own assignment only (`403` on `/evaluations/manage`) | `VERIFIED FACT` |
| Draft / Submit Own `customGoals` (`PUT /goals`) | Own or admin edit (draft/submit) | Subordinate unit (`draft`/`submit`) | Own team (`draft`/`submit`) | Deny unless evaluatee | **Allow (Own assignment)** | `VERIFIED FACT` |
| Approve Subordinates' `customGoals` (`PUT /goals` `approve`) | **Allow (Never self `403`)** | **Allow (Subordinate unit; never self `403`)** | **Allow (Own team/supervisees; never self `403`)** | Supervisor (`if orgSnapshot` supervisor; never self) | **DENY (`403` SoD)** | `VERIFIED FACT` |
| Save v2 Component Draft (`POST /api/evaluations/save-draft`) | Only if explicitly assigned rater (`403` otherwise) | Only if assigned rater on component | Only if assigned rater on component | **Allow (Own assigned `componentKey` only)** | **Allow (`self` component only)** | `VERIFIED FACT` |
| View Blind Unsubmitted Self Draft (`blindSupervisorUntilSelfSubmitted`) | Masked unless admin audit | **Masked (`true`) until self & supervisor rules satisfied** | **Masked (`true`)** | **Masked (`true`)** | Own self draft visible | `VERIFIED FACT` |
| View Peer Evaluator Identities | **Allow (Audit)** | **Redacted (`anonymous`)** unless `supervisor_visible`/`open` | **Redacted (`anonymous`)** unless `supervisor_visible`/`open` | Self peer eval hidden from other raters | **Redacted (`null`)** (`anonymous` / `supervisor_visible`) | `VERIFIED FACT` |
| Read-Only Legacy Pre-04 Archive (`GET /api/evaluations/legacy`) | **Allow (All `v1`)** | **Allow (Unit scope, peer redacted)** | **Allow (Team scope, peer redacted)** | Own authored legacy evals | **Allow (`approved` own evals, peer redacted)** | `VERIFIED FACT` |
| Legacy Approve/Reject (`POST /api/evaluations/[id]/approve`) | **Allow (Never own `evaluator`/`evaluatee` `403`)** | **Allow (Unit scope; never own `403`)** | **Allow (Team scope; never own `403`)** | Deny (`403`) | **DENY (`403` SoD)** | `VERIFIED FACT` |
| View Audit Logs (`GET /api/admin/audit-logs`) | **Allow** | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | `VERIFIED FACT` |
| Phase 04D: Final Component Submit, Multi-Step `approve-step`, `finalize`, `appeal` | Designated step rule (Never self `403`) | Designated unit/parent-unit step | Step / supervisor review | Submit assigned component | Submit `self`, `acknowledge`, conditional `appeal` | `NOT IMPLEMENTED` / `NOT AUTHORIZED` |
| Phase 04D: Upload / Download `EvaluationEvidence` (`GET /api/evaluation-evidence/[id]`) | Scoped audit view | Scoped subordinate review | Scoped team review | Author + assigned reviewer | Own evidence only (**DENY `403` on peer evidence**) | `NOT IMPLEMENTED` / `NOT AUTHORIZED` |
| Phase 04E: Institutional Analytics & Official PDF/CSV Exports (`/api/reports/evaluations/**`) | **Allow (All units)** | **Allow (Subordinate subtree + `minGroupSizeForStats`)** | **Allow (Team scope + threshold)** | Deny (`403`) | Own released final transcript only | `NOT IMPLEMENTED` / `NOT AUTHORIZED` |
