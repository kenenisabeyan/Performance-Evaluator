# Phase 04B — Owner Review Findings & Resolution Register (ASTU-EPMS)

**Date:** 2026-12-04  
**Phase:** Phase 04B — Owner Review Corrections & Final Verification  
**Database Protection Compliance (`DEC-02`):** Read-only Atlas inspection remains **BLOCKED**; zero production Atlas connections, migrations, backfills, or index synchronizations executed.

---

## Summary Status Overview

| Finding ID | Severity | Title | Final Status |
|---|---|---|---|
| **F-01 (`AUD-03`)** | **Critical** | Legacy self/peer submit mapped `t.no` row numbers to criterion `weight` and persisted unnormalized `1–4` `rank` values as `0–100` `score` | **RESOLVED** |
| **F-02** | **High** | Production Mongoose connection omitted `autoIndex: false`, risking automatic `createIndexes` on production startup | **RESOLVED** |
| **F-03** | **Medium** | `Evaluation` v2 lookup index used non-canonical direction `schemaVersion: 2` instead of `schemaVersion: 1` | **RESOLVED** |
| **F-04** | **High** | `withTransaction` standalone retry re-invoked `workFn`, double-incrementing `lockVersion`, and `handleApiError` returned `500` instead of `409` on Mongoose `VersionError` | **RESOLVED** |
| **F-05** | **Medium** | `PUT /api/evaluation-assignments/[id]/goals` exempted `admin` from self-goal-approval Separation of Duties; `GET /api/evaluation-assignments` omitted status enum validation | **RESOLVED** |
| **F-06** | **High** | `GET /api/employee/evaluation-results` leaked unreleased (`submitted`/`reviewed`) scores and lacked `schemaVersion: { $ne: 2 }` isolation; `GET /api/evaluations` did not explicitly hide another author's `'draft'`; `POST /api/evaluations` accepted unvalidated `criteria`/`overallScore` | **RESOLVED** |
| **F-07** | **Low** | Scoring engine unit & isolated concurrency test gaps (`minRaters`, custom-goal status filtering, parallel `Promise.all` duplicate/concurrency tests) | **RESOLVED** |
| **F-08 (`DEC-02`)** | **Blocker (Deployment Gate)** | Production MongoDB Atlas connectivity / read-only inspection & backup restoration verification remain unexecuted | **OPEN (External / Environment Gate)** |

---

## Detailed Findings

### F-01 (`AUD-03`) — Unsafe Request-to-DB Mapping on Legacy Submission Endpoints
- **Severity:** Critical
- **Source File & Function:**
  - [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js) (`POST`)
  - [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js) (`POST`)
  - Replaced unsafe mapping via [lib/evaluation/legacySubmission.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/legacySubmission.js) (`normalizeLegacyCriteria`, `loadAuthoritativeTaskMaps`)
- **Evidence (Source Inspection):**
  - Previously, `app/api/self-evaluation/submit/route.js` stored `weight: Number(t.no ?? t.weight ?? 0)` and `score: Number(t.score ?? t.rank ?? 0)`.
  - Previously, `app/api/peer-evaluation/submit/route.js` stored `weight: Number(t.no || 0)` for `{ no, task, score }` rows and `score: Number(t.rank || 0)` for `1–4` `rank` rows (`rank = 4` produced `overallScore = 4%`). Client weight overrides and malformed/out-of-range ratings were also accepted.
- **Correction Made:**
  - Introduced `normalizeLegacyCriteria` & `loadAuthoritativeTaskMaps`:
    - Ignores `t.no` row serial numbers completely; derives balanced equal weights (`100 / n`) for ad-hoc table forms and verifies DB `Task` criterion weights when `t.id` maps to active `Task` records.
    - Normalizes `1–4` integer `rank` values deterministically via `normalizeRawRating` (`25 / 50 / 75 / 100`), rejecting invalid steps (`0`, `5`, `2.5`, `NaN`).
    - Rejects scores outside `[0, 100]`, conflicting `rank`+`score` pairs, malformed criterion titles, client-supplied `overallScore`, spoofed `evaluator`, `status` overrides, or `schemaVersion: 2` payloads.
    - Forces `schemaVersion: 1` and logs `AuditLog` (`EVALUATION_SUBMITTED`).
- **Tests Proving Correction:**
  - [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) (`Test 9`)
  - [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 8`, asserting persisted MongoDB `Evaluation` documents)
- **Remaining Limitation:** Existing UI consumer [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx) displays a client-side `0.15` scaled preview while backend `Evaluation` `pre('save')` persists `0–100` normalized `overallScore`. Historical production documents are intentionally left unaltered.
- **Final Status:** **RESOLVED**

---

### F-02 — Production Mongoose `autoIndex` Not Disabled
- **Severity:** High
- **Source File & Function:** [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`getMongoConnectOptions`, `connectDB`)
- **Evidence (Source Inspection):** `opts` in `connectDB()` previously contained `{ bufferCommands: false, serverSelectionTimeoutMS: 15000, family: 4 }` without `autoIndex: false`. In Mongoose 8, `autoIndex` defaults to `true`, which would build indexes automatically in production upon model registration. Confirmed zero schema-level `autoIndex: true` overrides and zero startup `syncIndexes()`/`createIndexes()` calls across `app/`, `components/`, `lib/`, `models/`, and `scripts/`.
- **Correction Made:** Exported `getMongoConnectOptions()` setting `autoIndex: isProduction ? false : process.env.MONGOOSE_AUTO_INDEX !== 'false'`, guaranteeing `autoIndex: false` when `NODE_ENV === 'production'`.
- **Tests Proving Correction:** [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) (`Test 9`, verifying `autoIndex === false` under `NODE_ENV='production'`)
- **Remaining Limitation:** Production rollout must run an explicit, controlled index sync script after `DEC-02` verification and backup sign-off.
- **Final Status:** **RESOLVED**

---

### F-03 — Non-Canonical Index Direction `{ schemaVersion: 2 }` on `Evaluation`
- **Severity:** Medium
- **Source File & Function:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) (`evaluationSchema.index`)
- **Evidence (Source Inspection):** Line 267 previously declared `evaluationSchema.index({ evaluationAssignment: 1, componentKey: 1, schemaVersion: 2 });`.
- **Correction Made:** Changed key direction to standard ascending `{ evaluationAssignment: 1, componentKey: 1, schemaVersion: 1 }`, while preserving the v2 partial unique index `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: false }`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`, verifying both `Evaluation.schema.indexes()` and live MongoDB 8.0 `Evaluation.collection.indexes()`).
- **Remaining Limitation:** None in code; production index creation deferred until controlled deployment.
- **Final Status:** **RESOLVED**

---

### F-04 — Concurrency `VersionError` HTTP `500` & Standalone Transaction Retry Double-Increment
- **Severity:** High
- **Source File & Function:**
  - [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) (`handleApiError`)
  - [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`withTransaction`)
  - [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js), [models/EvaluationTemplate.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationTemplate.js), [models/EvaluationCycle.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationCycle.js), [models/EvaluationAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js)
  - [app/api/evaluation-assignments/[id]/goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js), [app/api/evaluation-cycles/[id]/launch/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/launch/route.js), [app/api/evaluation-cycles/[id]/transition/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/transition/route.js), [app/api/evaluations/save-draft/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/save-draft/route.js)
- **Evidence (Automated Test Catch):** Parallel `Promise.all` concurrency testing (`task-1632` & `task-1673`) exposed two real concurrency defects: (1) Mongoose `VersionError` fell through `handleApiError` to HTTP `500` instead of `409`; (2) `withTransaction` entered `workFn(session)` on standalone MongoDB before catching error code `20`, re-running `doc.lockVersion += 1` inside `workFn(null)` and leaving `lockVersion === 2`.
- **Correction Made:** Added `err?.name === 'VersionError'` -> HTTP `409` in `handleApiError`; added `optimisticConcurrency: true` across the four Phase 04B schemas; checked `topologyType === 'Single'` upfront in `withTransaction`; switched `lockVersion` increments to idempotent precomputed `nextLockVersion`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`: parallel `Promise.all` tests on `EvaluationAssignment` enrollment, custom goals, `EvaluationTemplate`, `EvaluationCycle`, `save-draft` creation & updates, plus direct two-reader `VersionError` and `E11000` proof).
- **Remaining Limitation:** Multi-document replica-set abort rollback paths cannot execute against standalone local `mongod.exe`; replica-set transaction behavior is inferred from MongoDB session usage and remains unverified against Atlas (`DEC-02`).
- **Final Status:** **RESOLVED**

---

### F-05 — Admin Exemption on Self-Goal Approval & Unvalidated Assignment Status Filter
- **Severity:** Medium
- **Source File & Function:**
  - [app/api/evaluation-assignments/[id]/goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js) (`PUT`)
  - [app/api/evaluation-assignments/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/route.js) (`GET`)
- **Evidence (Source Inspection):** Line 64 of `goals/route.js` previously allowed `action === 'approve'` by `isEvaluatee` when `auth.user.role === 'admin'`. `GET /api/evaluation-assignments` did not validate `status` query parameter against valid enums.
- **Correction Made:** Enforced `if (action === 'approve' && isEvaluatee)` unconditionally across all roles including `admin`; added `VALID_OVERALL_STATUSES` validation returning HTTP `400` on invalid `status`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`, proving `adminUser` receives `403` attempting to approve own goals).
- **Remaining Limitation:** None.
- **Final Status:** **RESOLVED**

---

### F-06 — Unreleased Score Exposure on Legacy Self-Results & Private Draft Leakage
- **Severity:** High
- **Source File & Function:**
  - [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js) (`GET`)
  - [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) (`GET`, `POST`)
- **Evidence (Source Inspection):** `GET /api/employee/evaluation-results` queried `status: { $in: ['submitted', 'reviewed', 'approved'] }` without `schemaVersion: { $ne: 2 }`, exposing unapproved evaluations and mixing `v2` records into legacy weighted averages. `GET /api/evaluations` did not skip another author's `'draft'` evaluation for delegated managers/admins, and `POST /api/evaluations` did not reject client `overallScore` overrides or validate criterion bounds upfront.
- **Correction Made:** Restricted `GET /api/employee/evaluation-results` to `{ schemaVersion: { $ne: 2 }, status: 'approved', isActive: true }`; added `if (ev.status === 'draft' && !isEvaluator) continue` in `GET /api/evaluations`; added `normalizeLegacyCriteria` validation and `overallScore`/`evaluator` tamper rejection in `POST /api/evaluations`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7` draft hiding & `Subtest 8` unreleased result blocking / approved visibility).
- **Remaining Limitation:** `GET /api/employee/evaluation-results` retains its legacy display formula (`0.7 / 0.15 / 0.15`) strictly for `v1` records until Phase 04D UI cutover.
- **Final Status:** **RESOLVED**

---

### F-07 — Scoring Engine & Concurrency Test Coverage Gaps
- **Severity:** Low
- **Source File & Function:** [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs), [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs)
- **Evidence (Test Audit):** Added unit assertions for `minRaters`, approved/locked/unapproved/rejected/cross-component `customGoals`, `exemptComponentKeys`, invalid steps/bounds, `[0, 100]` boundary values, IEEE-754 rounding edges, client `score`/`normalizedScore` override rejection, and parallel `Promise.all` MongoDB concurrency/uniqueness tests.
- **Final Status:** **RESOLVED**

---

### F-08 (`DEC-02`) — Production Atlas Connectivity & Backup Restoration Unverified
- **Severity:** Blocker (Deployment Gate — External)
- **Evidence:** Live Atlas port `27017` TCP/TLS connectivity timed out earlier; backup restoration remains unverified. Not accessed during this task per mandatory restrictions.
- **Remaining Limitation:** Production index sync and production deployment cannot proceed until `DEC-02` connectivity and verified backup evidence are completed separately.
- **Final Status:** **OPEN**
