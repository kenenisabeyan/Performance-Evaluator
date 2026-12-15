# Phase 04D — Independent Owner Gate 3 Review Report (ASTU-EPMS)

**Date:** 2026-12-16  
**Project:** ASTU Employee Management & Performance Evaluation System  
**Review Baseline:** Master Blueprint v1.1 + Phase 04D Stage B Implementation (`db14290` and preceding Phase 04D commits `b468275`..`5bb0f61`)  
**Execution Mode:** Strictly Read-Only Independent Verification (zero source edits, zero dependency installs, zero MongoDB Atlas access, zero Phase 04E implementation)

---

## 1. Executive Review Summary & Gate 3 Verdicts

- **Phase 04D Acceptance Verdict:** **`CONDITIONALLY APPROVED — REMEDIATION REQUIRED`**
- **Phase 04E Readiness Verdict:** **`CONDITIONALLY READY — PREREQUISITES REQUIRED`**

Independent inspection of source code, Mongoose schemas, API handlers, test suites, Git history, and fresh execution of `npm run lint`, `npm test`, and `npm run build` confirms that the Phase 04D core evaluation workflow, separation of duties, server-side scoring, private local evidence storage, notifications inbox, audit filter fixes, and safe deferment of legacy `v1` endpoint retirement work cleanly in local isolated runs (`79/79` tests passing, `80/80` build outputs).

However, **formal unqualified closure (`APPROVED — PHASE 04D CLOSED`) is withheld** pending targeted remediation of **two `HIGH`** and **three `MEDIUM`** technical/test-coverage findings verified in code and test files below, before authorising separate Gate 4/Phase 04E work.

---

## 2. Independent Verification Results Executed During Review

All commands executed read-only against unmodified application source (`git status -uall --short` clean before generating these review documents):

| Verification Check | Observed Result | Notes |
|---|---|---|
| `npm run lint` | **PASS** (`0` warnings, `0` errors; exit `0`) | Independently executed in Gate 3 (`task-2952`) |
| `npm test` | **PASS** (`79 / 79` across `7` suites; `0` failed, `0` skipped; `69.31s`) | Independently executed in Gate 3 (`task-2952`) on isolated local `mongod` instances |
| `npm run build` | **PASS** (`80 / 80` static/dynamic routes compiled; `Middleware 60.8 kB`; exit `0`) | Independently executed in Gate 3 (`task-2937`) |
| Browser E2E script audit | **Reviewed directly** ([phase04d_browser_e2e.mjs](file:///C:/Users/kenenisa/.gemini/antigravity/brain/a591740a-e943-4aa0-8c79-02a0db185428/scratch/phase04d_browser_e2e.mjs)) + 3 PNG screenshots | Covered 6 happy-path/basic guard scenarios cleanly; missing negative concurrency & cross-assignment E2E probes noted in Section 4 |

---

## 3. Verified Implementation & Architectural Findings

### Finding `F-04D-01` — `[HIGH]` Peer-Rater Evidence Metadata Leak in `GET /api/evaluation-evidence`
- **Location:** [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js#L46-L65)
- **Observed Behavior:** `GET /api/evaluation-evidence?assignmentId=...` authorizes callers via `assertEvaluationAssignmentScope(auth.user, assignment, 'view')`, which grants `{ ok: true, relationship: 'rater' }` to *any* assigned rater (including peer raters). Lines `61–64` then restrict `visible` records **only** `if (isEvaluatee && !isAdmin)`.
- **Security Impact:** An assigned **peer rater** (neither `evaluatee` nor `admin`) querying `GET /api/evaluation-evidence?assignmentId=...` receives attachment metadata (`_id`, `uploadedBy` user ID, `originalName`, `criterionKey`, `mimeType`, `sizeBytes`) for *all* active evidence attached to that assignment (including evaluatee, supervisor, and other peers' files). Binary streaming via `GET /api/evaluation-evidence/[id]` ([route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js#L54-L59)) independently blocks download (`403` via `checkOrgSnapshotManagementScope`), preventing binary disclosure, **but list metadata privacy (`uploadedBy` / `originalName`) is leaked across raters**.
- **Required Remediation:** Restrict `GET /api/evaluation-evidence` so non-manager/non-admin raters (`scopeCheck.relationship === 'rater'`) only see evidence where `uploadedBy === actorId`, matching `GET /api/evaluation-evidence/[id]`.

### Finding `F-04D-02` — `[HIGH]` Concurrency Enforcement, Standalone Non-Transactional Fallback & Missing Phase 04D Race Coverage
- **Locations:** [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js#L47-L85), [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js#L194-L199), [models/EvaluationAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js#L198-L210), [tests/phase04d-execution-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-execution-integration.test.mjs)
- **Observed Behavior:**
  1. Workflow functions check `assignment.lockVersion !== lockVersion` / `evaluationDoc.lockVersion !== lockVersion` in Node memory *before* entering `withTransaction(...)`, rather than via atomic conditional `findOneAndUpdate({ _id, lockVersion })` or `versionKey: 'lockVersion'`. Mongoose `optimisticConcurrency: true` guards concurrent `.save()` conflicts via `__v`, which increments and throws `VersionError` (`409` in `handleApiError`) on saved docs — **however**, on standalone MongoDB (`topologyType === 'Single'`), `withTransaction` (`lib/mongodb.js` L54-57, L79-81) executes multi-document saves **non-transactionally**. If `evaluationDoc.save()` / `appealDoc.save()` succeeds and `assignment.save()` subsequently fails with `VersionError` on a standalone deployment, the first document persists without rollback.
  2. Unlike Phase 04B (`tests/phase04b-evaluation-integration.test.mjs` L1062-1315), [tests/phase04d-execution-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-execution-integration.test.mjs) contains **zero** `Promise.all` concurrency race tests and **zero** stale `lockVersion` checks for `/approve-step`, `/finalize`, `/override`, `/acknowledge`, `/appeal`, or `/resolve-appeal`, and zero tests against a local replica set verifying ACID transaction rollback on partial workflow failure.
- **Required Remediation:** Add explicit `Promise.all` race + stale `lockVersion` (`409`) tests across Phase 04D endpoints, add at least one replica-set / simulated multi-write failure rollback verification, and harden atomic pre-check / `versionKey` alignment where appropriate.

### Finding `F-04D-03` — `[MEDIUM]` Missing Schema-Level Immutability & Query-Update Hooks on `EvaluationAppeal`
- **Location:** [models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js#L96-L98) vs [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L208-L256)
- **Observed Behavior:** `EvaluationAppeal` blocks physical deletes (`findOneAndDelete`, `deleteOne`, `deleteMany`), **but** lacks `pre('save')` hooks locking `originalCompositeScore`, `originalPerformanceBand`, `appellant`, `evaluationAssignment`, `resolvedBy`, and resolved status (`['upheld', 'denied']`), and lacks `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` guards (unlike `Evaluation.js`). Furthermore, duplicate `appeal` rejection (`409`), post-resolution double-`resolve-appeal` (`409`), and `EvaluationAppeal.deleteOne()` rejection are untested in `tests/phase04d-execution-integration.test.mjs`.
- **Required Remediation:** Add `pre('save')` and `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` immutability hooks to `EvaluationAppeal` matching `Evaluation.js`, plus integration tests verifying `deleteOne` and post-resolution mutation rejection.

### Finding `F-04D-04` — `[MEDIUM]` In-Place `orgSnapshot.supervisor` Mutation on Override & Dead Relationship Strings
- **Location:** [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js#L593-L601), [L961-L995](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js#L961-L995), [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js#L255-L320)
- **Observed Behavior:**
  1. `executeOverrideAssignment` (`action === 'reassign_supervisor'`, L974) mutates `assignment.orgSnapshot.supervisor = targetUserId` in place (recording the prior ID in `AuditLog` `before`), blurring point-in-time historical snapshot immutability; also `reassign_approver` (L990-995) checks only `targetUserId === evaluatee` without blocking assignment of an existing component evaluator at override time (caught only later by `403` in `executeApproveStep`).
  2. Line `598` checks `!['unit_manager', 'parent_unit_manager'].includes(scopeCheck.relationship)`, whereas `assertEvaluationAssignmentScope` (`lib/authz.js` L255-320) returns `'admin'`, `'evaluatee'`, `'rater'`, `'supervisor'`, `'team_leader'`, or `'department_manager'` — never `'unit_manager'` or `'parent_unit_manager'`. While this accidentally enforces strict `assignedApproverIds` matching for non-admins, dead condition strings indicate schema/role naming drift and need unit verification for `assignedApproverIds` delegation semantics.

### Finding `F-04D-05` — `[MEDIUM]` Missing Phase 04D Negative & Boundary Test Coverage
Verified directly in [tests/phase04d-execution-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-execution-integration.test.mjs) and [phase04d_browser_e2e.mjs](file:///C:/Users/kenenisa/.gemini/antigravity/brain/a591740a-e943-4aa0-8c79-02a0db185428/scratch/phase04d_browser_e2e.mjs):
- **Missing Tests:** Concurrent approvals (`Promise.all`), duplicate `/finalize` (`409`) and unauthorized non-manager/outsider `/finalize` (`403`), cross-assignment `evidenceIds` submit (`403` at `workflowService.js` L109) and cross-assignment evidence download (`403`), `EvaluationEvidence.deleteOne` / post-finalize evidence delete lock (`409`), `EvaluationAppeal.deleteOne` / second appeal (`409`), stale `lockVersion` across Phase 04D routes, and replica-set partial-failure rollback.
- **Test Defect (`#3 Part A` L809–L826):** Calls `submitEvalPost` without approving the required `40%` custom goal (unasserted `422` failures), then directly mutates DB state via `EvaluationAssignment.findByIdAndUpdate(..., { $set: { overallStatus: 'finalized', lockVersion: 1 } })` before testing `/acknowledge` and disabled `/appeal`.

### Finding `F-04D-06` — `[LOW]` Denied/Unauthorized Operations Rely on Server Logs Rather Than `AuditLog`
- **Observed Behavior:** All 9 thin-controller workflow routes and evidence/notification routes call `recordAudit(...)` strictly on successful mutations. Denied requests (`401`/`403`/`409`/`422`) correctly never emit false success audit logs, though explicit security-denial audit events (optional defense-in-depth) are not persisted to `AuditLog`.

### Finding `F-04D-07` — `[ACCEPTED BLOCKER FOR PROD]` External Infrastructure Dependencies (`ACT-02`)
- **Verified Honest Disclosure:** `runMalwareScanHook` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L85-L99)) explicitly returns `scanStatus: 'bypassed_dev'` and `scanEngine: 'unconfigured_dev_stub'`; `getEvidenceStorageProvider()` throws an `ACT-02` error for `object_storage`; `LocalPrivateStorageAdapter` writes strictly outside `public/` (`.gitignore`d `/storage` or `EVIDENCE_LOCAL_DIR`); notification email delivery remains `emailStatus: 'not_configured'` ([lib/notifications/dispatcher.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/dispatcher.js#L33)).
- **Disposition:** Acceptable for **isolated local development**, strictly **blocks production adoption** until `ACT-02` infrastructure (S3-compatible private bucket + real AV daemon + SMTP relay + Tier 3 security headers/rate-limits) is provisioned and tested.

---

## 4. Section-by-Section Audit Confirmation

| Audit Area | Verification Verdict | Supporting Evidence |
|---|---|---|
| **2.A Evaluation Execution** | **Mostly Sound; Concurrency/Override Hardening Needed (`F-04D-02`, `F-04D-04`)** | Server-side scoring (`scoreComponentSubmission`, `computeCompositeScore`), snapshot locking, `DEC-07` (`performanceBand: null`), `DEC-09` (`422`), SoD (`403` blocking evaluatees/raters even as `admin`), and sequential step approval work accurately across all 9 routes. |
| **2.B Private Evidence Security** | **Binary Storage Strong; List Privacy Fix Needed (`F-04D-01`, `F-04D-07`)** | Files stored outside `public/` via UUID keys; `resolveSafeLocalPath` blocks traversal; `validateEvidenceBuffer` enforces `<= 5MB`, MIME allowlist, `%PDF-`/JPEG/PNG/WEBP magic bytes, SHA-256; download streams `X-Content-Type-Options: nosniff`; post-submit/finalize archive blocked `409`; `storageKey` never returned in API responses. Fix peer list leak (`F-04D-01`). |
| **2.C Notification Security & Persistence** | **Verified Clean** | Persistent MongoDB schema [models/Notification.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Notification.js), recipient-scoped `GET /api/notifications`, `403` ownership check on `PATCH /api/notifications/[id]/read`, single-batch deduplication in `dispatcher.js`, honest `emailStatus: 'not_configured'`. |
| **2.D Legacy Compatibility** | **Verified Clean** | Both `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` remain isolated to `schemaVersion: 1` with `AUD-03` protections; 4 UI pages + 2 components + 2 regression suites still depend on them; premature `410` retirement avoided cleanly. |
| **2.E Auditability** | **Verified Clean (`F-04D-06` Low note)** | All mutations log `AuditLog` with `sanitizeAuditContext`, `correlationId`, zero credentials/binaries; `app/api/admin/audit-logs/route.js` `ALLOWED_ENTITIES` now filters all Phase 04 entities (`EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`, `EvaluationAppeal`, `Notification`). |
| **3. Database & Data Integrity** | **Verified Clean w/ Schema Hook Gap (`F-04D-02`, `F-04D-03`)** | Additive schemas (`Notification`, `EvaluationAppeal`, `EvaluationEvidence` scan metadata, `AuditLog` enum) preserve `v1` data untouched; `autoIndex: false` preserved in prod (`lib/mongodb.js` L25); Atlas untouched (`DEC-02` `BLOCKED`). Add `EvaluationAppeal` update/save immutability hooks (`F-04D-03`). |
| **6. Governance Compliance** | **Verified Clean** | Blueprint `v1.1` untouched (`ASTU-EPMS-BP-01`..`15`); `REQ-01`–`REQ-17` unconfigured; `DEC-02`/`REQ-18` blocked; `ACT-01`..`ACT-04` preserved; Phase 04E not started; no dependencies installed. |

---

## 5. Required Remediation Before Phase 04D Formal Closure (`APPROVED — PHASE 04D CLOSED`)

Owner authorization for a focused remediation mini-pass is recommended to resolve:
1. **`F-04D-01`:** Filter `GET /api/evaluation-evidence` so `scopeCheck.relationship === 'rater'` users see only their own `uploadedBy === actorId` records.
2. **`F-04D-03`:** Add `pre('save')` and `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` immutability hooks to [models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js).
3. **`F-04D-04`:** Remove dead `'unit_manager'` / `'parent_unit_manager'` literals in `executeApproveStep` (`L598`), preserve frozen `orgSnapshot.supervisor` cleanly or document/restrict reassignment fields without mutating historical snapshots, and reject evaluator-conflict `reassign_approver` targets at override time (`422`/`403`).
4. **`F-04D-02` & `F-04D-05`:** Expand [tests/phase04d-execution-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-execution-integration.test.mjs) to cover: concurrent `Promise.all` `/approve-step` & `/finalize` (`409`), duplicate `/finalize` (`409`), non-admin/outsider `/finalize` (`403`), cross-assignment `evidenceIds` (`403`) + peer list redaction (`403`/filtered), `EvaluationAppeal.deleteOne()` & post-resolve immutability rejection, stale `lockVersion` across Phase 04D endpoints, and cleanup of Test `#3 Part A` silent `422` setup; plus replica-set transaction rollback verification where `mongod --replSet` is runnable locally.
