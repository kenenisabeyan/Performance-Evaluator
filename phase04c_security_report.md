# Phase 04C — Security & Privacy Verification Report (ASTU-EPMS)

**Date:** 2026-12-14  
**Phase:** Phase 04C — Evaluation Management UI & Workspace Development  
**Baseline Security Controls Preserved:** 3 authentication roles (`admin`, `team-leader`, `employee`), delegated organizational authorization (`COR-04`), server-side privacy redaction (`DEC-03` / `COR-12`), Separation of Duties, and optimistic concurrency (`lockVersion`).  

---

## 1. Authentication & Edge Routing Security ([middleware.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js))

- **Strict Three-Role Model Preserved (`DEC-01`):** No extra authentication roles (`dean`, `department-head`, `hr-admin`) were added to [User.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) or `next-auth` configuration.
- **Route Protection:** `middleware.js` (`matcher` includes `'/evaluations/:path*'`) requires an authenticated JWT/session for every `/evaluations/**` route (`307` redirect to `/auth/login` verified unauthenticated against `/evaluations`, `/evaluations/admin`, and `/evaluations/manage`).
- **Delegated Unit Access Routing (`COR-04`):** [middleware.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) permits authenticated users onto `/evaluations/:path*` without loosening `/admin/**` or `/team-leader/**`, allowing `employee`-role `Department.manager` / `Team.leader` accounts to access `/evaluations/manage` while **every API route enforces independent server-side organizational scope**.
- **Client UI Guards:** Every `/evaluations/admin/**` page inspects `role === 'admin'` via `/api/profile` and blocks rendering of admin actions for non-admins, while `/evaluations/manage` probes `/api/evaluation-templates?limit=1` alongside role checks before rendering unit management views.

---

## 2. Server-Side Authorization & Anti-IDOR Enforcement

| Control / Threat Vector | UI & Server Boundary Behavior | Verified Evidence |
|---|---|---|
| **Non-admin access to Admin Templates & Cycles** | Server returns `403 Forbidden` on template create/update/publish/clone and cycle create/patch/launch/transition; regular `employee` gets `403` even on `GET /api/evaluation-templates?limit=1`. | Tested in [phase04c-ui-contracts.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04c-ui-contracts.test.mjs) (Subtest 2) & live NextAuth E2E HTTP session. |
| **Delegated `employee`-role Manager Scoping** | `resolveActorOrgScope` grants `Department.manager` (e.g., College Dean) read access only to subordinates matching `orgSnapshot.department` / `orgSnapshot.departmentAncestors` and published-only templates. Out-of-scope units (`School of Humanities`) are excluded cleanly. | Verified in [phase04c-ui-contracts.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04c-ui-contracts.test.mjs) (`outsider@p4c.test` excluded from `dean` managed list). |
| **Custom-Goal Self-Approval (Separation of Duties)** | [CustomGoalsManager.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/components/evaluations/CustomGoalsManager.jsx#L105-L106) suppresses the `Approve` control whenever `currentUserId === evaluateeId`. Server route [goals/route.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js#L63-L66) independently enforces `403 Forbidden` if any evaluatee attempts `action: 'approve'`. | Verified `403` in `phase04c-ui-contracts.test.mjs` & live HTTP E2E session (`employee` blocked with `403`, delegated unit manager allowed `200`). |
| **Legacy Archive IDOR** | [legacy/route.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/legacy/route.js#L40-L60) ignores untrusted `employeeId` parameters for non-managers and restricts regular employees strictly to own `evaluator` or `approved` `evaluatee` records (`0` cross-employee records disclosed). | Verified in `phase04c-ui-contracts.test.mjs` (Subtest 3) & `phase04b-evaluation-integration.test.mjs`. |

---

## 3. Privacy Redaction, Blind Review & Client Scoring Rejection

1. **Peer Identity Anonymity & ObjectId Masking:**
   - Server redacts `raters[].evaluator` (`null`) for unauthorized viewers per `visibilityPolicy.peerAnonymity`.
   - [app/evaluations/assignments/[id]/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/evaluations/assignments/%5Bid%5D/page.jsx#L297-L310) renders human-readable actor labels (`Anonymous Peer (Redacted)`, `You (Assigned Rater)`, `<Name> (Self)`, `Assigned Supervisor`, `Assigned Rater`) rather than leaking raw 24-character MongoDB ObjectIds into UI text.
2. **Blind Supervisor Rule (`blindSupervisorUntilSelfSubmitted`):**
   - Verified `blindSelfEvaluationMasked: true` on `GET /api/evaluation-assignments/[id]` when a delegated unit manager views a subordinate dossier before the employee submits their self-evaluation (`phase04c-ui-contracts.test.mjs` Subtest 2 & live HTTP E2E).
3. **Zero Client Scoring Authority & Mass Assignment Protection:**
   - Phase 04C UI pages do not submit scores or weights as authoritative values; `POST /api/evaluations/save-draft` accepts only criterion raw ratings (`rawRating`) and computes previews/weights exclusively from frozen `templateSnapshot` on the server.
   - Phase 04C UI renders explicit unconfigured states (`performanceBands: []`, `approvalChainTemplate: []`, `enableStudentEvaluation: false`, `appealConfig.enabled: false`) via [PolicyUnconfiguredBanner.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/components/evaluations/PolicyUnconfiguredBanner.jsx) without client overrides.
4. **Optimistic Concurrency & Audit Safety:**
   - UI sends `lockVersion` on template edits/publish, cycle edits/launch/transition, custom goal updates, and evaluation draft saves; stale `lockVersion` requests return HTTP `409` cleanly without silent overwrites (`run-live-http-e2e.mjs` verified stale `lockVersion` `409` on `PUT /goals`).
5. **Phase 04D / Legacy Cutover Boundaries Preserved:**
   - No evidence binary upload/download endpoints were exposed; no `/submit`, `/approve-step`, `/finalize`, or `/appeal` Phase 04D transitions were implemented; production MongoDB Atlas remained completely untouched (`DEC-02` `BLOCKED`).

---

## 4. Hydrated Chrome E2E Security Verification (Isolated Local Build)

Confirmed in live headless Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`, isolated profile, `next start -p 3005`, ephemeral `mongod.exe` on `127.0.0.1:27031`) across all four portals:

1. **Employee Permission Boundaries:** Direct browser navigation to `/evaluations/admin` renders `Administrator Access Required` (`403` enforced by backend) and `/evaluations/manage` renders `Unit Supervision Access Required`; zero raw 24-hex MongoDB ObjectIds appear in Assignment Dossier visible text; `Approve Goals` button is absent on self-assignments (SoD).
2. **Team Leader Cross-Department Boundary:** `leader@astu-e2e.local` navigating from hydrated `/team-leader/overview` -> `/evaluations/manage` sees scoped COEEC employees (`Dawit Lecturer`) and **0** records from unrelated `School of Humanities` (`Hanna Outsider`).
3. **Delegated `employee`-role Department Manager IDOR & Blind Review:** `dean@astu-e2e.local` (`Department.manager` of COEEC, `role: 'employee'`) sees COEEC assignments (`0` from SOH), cannot inspect `Dawit Lecturer`'s unsubmitted self-evaluation draft text (`0` matches in DOM), can approve submitted unit custom goals, and receives `Access Denied or Unavailable` (`403`) when directly navigating to `Hanna Outsider`'s SOH assignment URL.
