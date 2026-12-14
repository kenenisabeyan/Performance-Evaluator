# Phase 04B — Owner Review Findings & Resolution Register (ASTU-EPMS)

**Date:** 2026-12-04  
**Phase:** Phase 04B — Owner Review Corrections & Final Verification  
**Database Protection Compliance (`DEC-02`):** Read-only Atlas inspection remains **BLOCKED**; zero production Atlas connections, migrations, backfills, or index synchronizations executed.

---

## 1. Summary Status Overview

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

## 2. Verification Provenance (Source Inspection vs. Automated Tests vs. Assumptions)

- **Source Inspection (Static Code Audit):** Inspected every Mongoose model, `lib/mongodb.js`, `lib/authz.js`, `lib/evaluation/*.js`, all Phase 04B routes, legacy submission/evaluation/report routes, legacy UI consumers, `next.config.mjs`, and `scripts/`. Confirmed zero `autoIndex: true` overrides, zero startup `syncIndexes()`/`createIndexes()`, zero public evidence binary routes, and exact authorization/privacy checks.
- **Automated Tests (Unit, Mock RBAC, and Isolated Local MongoDB 8.0):** Executed `npm run lint`, `npm test` (72 tests across 5 suites including ephemeral local `mongod.exe` ports `27029`, `27030`, `27031`), and `npm run build` (`69` static/dynamic routes). Verified actual persisted MongoDB records, real `VersionError` HTTP `409` handling, and parallel `E11000` index uniqueness.
- **Assumptions & External Dependencies Not Executed Locally:**
  - Local `mongod.exe` test runners run in standalone mode (`topologyType === 'Single'`), so MongoDB multi-document replica-set transaction rollback abort behavior is **inferred from session wiring (`withTransaction`)** rather than executed against a live Atlas replica set.
  - Production Atlas read-only data distribution, index state, and backup restoration (`DEC-02`) remain **unverified** due to unreachable Atlas cluster connectivity.
  - Institutional policy inputs (template weights, grading bands, approval hierarchy, appeal window) remain **unconfigured** pending official ASTU HR confirmation.

---

## 3. Detailed Findings

### F-01 (`AUD-03`) — Unsafe Request-to-DB Mapping on Legacy Submission Endpoints
- **Severity:** Critical
- **Description:** Legacy self-evaluation and peer-evaluation submission routes mapped row serial numbers (`t.no`) to criterion weights, stored raw `1–4` Likert ranks directly on the `0–100` `score` field, accepted malformed/out-of-range inputs and client weight overrides, and lacked `AuditLog` persistence.
- **Source File & Function:**
  - [app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js) (`POST`)
  - [app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js) (`POST`)
  - Shared helper: [lib/evaluation/legacySubmission.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/legacySubmission.js) (`normalizeLegacyCriteria`, `loadAuthoritativeTaskMaps`)
- **Evidence (Source Inspection + Automated Test):**
  - Source inspection showed `self-evaluation/submit` stored `weight: Number(t.no ?? t.weight ?? 0)` and `score: Number(t.score ?? t.rank ?? 0)`, while `peer-evaluation/submit` stored `weight: Number(t.no || 0)` and `score: Number(t.rank || 0)` (turning rank `4` into `overallScore: 4%`).
- **Correction Made:**
  - Implemented `normalizeLegacyCriteria` & `loadAuthoritativeTaskMaps`: ignores `t.no` row serial numbers completely (using balanced equal server weights for ad-hoc table rows and authoritative DB `Task` criterion weights when `t.id` maps to active `Task` records); normalizes `1–4` integer ranks to `25 / 50 / 75 / 100` via `normalizeRawRating`; rejects invalid steps (`0`, `5`, `2.5`, `NaN`), scores outside `[0, 100]`, conflicting `rank`+`score` pairs, malformed criterion titles, client `overallScore`, spoofed `evaluator`, `status` overrides, and `schemaVersion: 2` payloads; forces `schemaVersion: 1`; writes `AuditLog` (`EVALUATION_SUBMITTED`).
- **Tests Proving Correction:**
  - [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) (`Test 9`)
  - [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 8`, asserting persisted MongoDB `Evaluation` documents)
- **Remaining Limitation:** Existing UI consumer [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx) displays a client-side `0.15` scaled preview while backend `Evaluation` `pre('save')` persists `0–100` normalized `overallScore`. Historical production documents are intentionally left unaltered.
- **Final Status:** **RESOLVED**

---

### F-02 — Production Mongoose `autoIndex` Not Disabled
- **Severity:** High
- **Description:** Production database connection configuration did not disable Mongoose `autoIndex`, creating a risk of unexpected runtime index builds on production startup or serverless cold starts.
- **Source File & Function:** [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`getMongoConnectOptions`, `connectDB`)
- **Evidence (Source Inspection + Automated Test):** Source inspection confirmed `opts` in `connectDB()` previously contained `{ bufferCommands: false, serverSelectionTimeoutMS: 15000, family: 4 }` without `autoIndex: false` (Mongoose 8 defaults to `true`), and confirmed zero schema-level `autoIndex: true` overrides and zero startup `syncIndexes()`/`createIndexes()` calls across `app/`, `components/`, `lib/`, `models/`, and `scripts/`.
- **Correction Made:** Exported `getMongoConnectOptions()` setting `autoIndex: isProduction ? false : process.env.MONGOOSE_AUTO_INDEX !== 'false'`, enforcing `autoIndex: false` whenever `NODE_ENV === 'production'`.
- **Tests Proving Correction:** [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) (`Test 9`, verifying `autoIndex === false` under `NODE_ENV='production'`)
- **Remaining Limitation:** Production ops must run an explicit, controlled index sync script after `DEC-02` verification and backup sign-off.
- **Final Status:** **RESOLVED**

---

### F-03 — Non-Canonical Index Direction `{ schemaVersion: 2 }` on `Evaluation`
- **Severity:** Medium
- **Description:** Secondary v2 lookup index on `Evaluation` specified `schemaVersion: 2` instead of standard MongoDB ascending key direction `1`.
- **Source File & Function:** [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) (`evaluationSchema.index`, `L267`)
- **Evidence (Source Inspection + Automated Test):** Line 267 declared `evaluationSchema.index({ evaluationAssignment: 1, componentKey: 1, schemaVersion: 2 });`.
- **Correction Made:** Normalized to `evaluationSchema.index({ evaluationAssignment: 1, componentKey: 1, schemaVersion: 1 })`, preserving `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: false }`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`, verifying `Evaluation.schema.indexes()` and live MongoDB 8.0 `Evaluation.collection.indexes()`).
- **Remaining Limitation:** Production index creation remains deferred until controlled deployment after `DEC-02`.
- **Final Status:** **RESOLVED**

---

### F-04 — Concurrency `VersionError` HTTP `500` & Standalone Transaction Retry Double-Increment
- **Severity:** High
- **Description:** Concurrent updates under optimistic locking either returned HTTP `500` when Mongoose threw `VersionError` or double-incremented `lockVersion` when standalone MongoDB triggered error code `20` fallback inside `withTransaction`.
- **Source File & Function:**
  - [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) (`handleApiError`)
  - [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`withTransaction`)
  - [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js), [models/EvaluationTemplate.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationTemplate.js), [models/EvaluationCycle.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationCycle.js), [models/EvaluationAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js)
  - [app/api/evaluation-assignments/[id]/goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js), [app/api/evaluation-cycles/[id]/launch/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/launch/route.js), [app/api/evaluation-cycles/[id]/transition/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/transition/route.js), [app/api/evaluations/save-draft/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/save-draft/route.js)
- **Evidence (Automated Test Catch):** Parallel `Promise.all` concurrency testing (`task-1632` & `task-1673`) caught HTTP `500` on `VersionError` and `lockVersion === 2` on standalone retry.
- **Correction Made:** Mapped `err?.name === 'VersionError'` -> HTTP `409` in `handleApiError`; enabled `optimisticConcurrency: true` on the four Phase 04B schemas; bypassed transaction start upfront when `topologyType === 'Single'`; switched `lockVersion += 1` inside `workFn` to precomputed `nextLockVersion`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`: parallel `Promise.all` races across custom goals, `EvaluationTemplate`, `EvaluationCycle`, `save-draft`, `EvaluationAssignment` enrollment, direct two-reader `VersionError` -> `409`, and direct parallel `E11000` proof).
- **Remaining Limitation:** Multi-document replica-set transaction abort rollback behavior cannot execute against standalone `mongod.exe` and remains to be exercised in a replica-set environment.
- **Final Status:** **RESOLVED**

---

### F-05 — Admin Exemption on Self-Goal Approval & Unvalidated Assignment Status Filter
- **Severity:** Medium
- **Description:** Admins assigned as evaluatees could approve their own custom goals via `PUT /api/evaluation-assignments/[id]/goals`, and `GET /api/evaluation-assignments` accepted arbitrary unvalidated `status` query values.
- **Source File & Function:**
  - [app/api/evaluation-assignments/[id]/goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js) (`PUT`)
  - [app/api/evaluation-assignments/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/route.js) (`GET`)
- **Evidence (Source Inspection):** Line 64 of `goals/route.js` checked `action === 'approve' && isEvaluatee && auth.user.role !== 'admin'`, and `evaluation-assignments/route.js` passed unvalidated `status` into the Mongo query.
- **Correction Made:** Removed the admin exemption (`if (action === 'approve' && isEvaluatee) return apiError(403, ...)`); added `VALID_OVERALL_STATUSES` validation returning HTTP `400` on invalid `status`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`, asserting `adminUser` receives `403` attempting to approve own goals).
- **Remaining Limitation:** None.
- **Final Status:** **RESOLVED**

---

### F-06 — Unreleased Score Exposure on Legacy Self-Results & Private Draft Leakage
- **Severity:** High
- **Description:** `GET /api/employee/evaluation-results` returned unapproved `'submitted'` and `'reviewed'` evaluations across both `v1` and `v2` records, `GET /api/evaluations` could expose another author's private `'draft'`, and `POST /api/evaluations` did not validate criteria bounds or reject client `overallScore` overrides upfront.
- **Source File & Function:**
  - [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js) (`GET`)
  - [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) (`GET`, `POST`)
- **Evidence (Source Inspection):** `evaluation-results/route.js` queried `status: { $in: ['submitted', 'reviewed', 'approved'] }` without `schemaVersion: { $ne: 2 }`; `evaluations/route.js` lacked non-author `'draft'` filtering and upfront criteria/override validation.
- **Correction Made:** Restricted `GET /api/employee/evaluation-results` to `{ schemaVersion: { $ne: 2 }, status: 'approved', isActive: true }`; excluded `'draft'` evaluations for non-authors (`!isEvaluator`) in `GET /api/evaluations`; added `normalizeLegacyCriteria` validation and `overallScore`/`evaluator` tamper rejection in `POST /api/evaluations`.
- **Tests Proving Correction:** [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7` draft hiding & `Subtest 8` unreleased result blocking / approved visibility).
- **Remaining Limitation:** `GET /api/employee/evaluation-results` preserves its legacy summary formula (`0.7 / 0.15 / 0.15`) strictly for approved `v1` records until Phase 04D UI cutover.
- **Final Status:** **RESOLVED**

---

### F-07 — Scoring Engine & Concurrency Test Coverage Gaps
- **Severity:** Low
- **Description:** Prior unit and integration tests lacked explicit coverage for `minRaters` insufficiency, custom-goal status filtering, `exemptComponentKeys`, client normalized score tampering in responses, and parallel `Promise.all` MongoDB concurrency/uniqueness races.
- **Source File & Function:** [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) (`Tests 1–9`), [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) (`Subtest 7`)
- **Evidence (Test Audit):** Inspected [lib/evaluation/scoringEngine.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/scoringEngine.js) branches against `Tests 1–6` and expanded unit assertions (`9/9`) plus isolated MongoDB concurrency assertions (`8/8`).
- **Correction Made:** Added unit tests (`Tests 7–9` and expanded `Tests 1, 3, 4, 5`) and isolated MongoDB parallel integration tests (`Subtest 7`).
- **Tests Proving Correction:** `npm test` (`9/9` in `phase04b-scoring-engine.test.mjs`, `8/8` in `phase04b-evaluation-integration.test.mjs`).
- **Remaining Limitation:** None within Phase 04B scoring/configuration scope; Phase 04D workflow endpoints (`/submit`, `/approve-step`, `/finalize`, `/appeal`) remain out of Phase 04B scope.
- **Final Status:** **RESOLVED**

---

### F-08 (`DEC-02`) — Production Atlas Connectivity & Backup Restoration Unverified
- **Severity:** Blocker (Deployment Gate — External)
- **Description:** Production MongoDB Atlas cluster inspection, schema-version distribution verification, and backup restoration testing have not been completed because Atlas cluster connectivity is unavailable.
- **Source File & Function:** Production environment / [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) (`connectDB`, gated externally — zero Atlas access attempted in Phase 04B)
- **Evidence (Environment Constraint / Source Rule):** Prior Atlas TCP/TLS port `27017` timed out across cluster shards; Phase 04B strictly prohibited Atlas connections, writes, migrations, backfills, or production index syncs.
- **Correction Made:** None (strictly preserved production database isolation with `autoIndex: false` in production and `{ schemaVersion: { $ne: 2 } }` legacy query partitioning).
- **Tests Proving Correction:** Isolated local ephemeral `mongod.exe` tests verify legacy `v1` records remain outside the `v2` partial index and legacy query partition filters cleanly without touching production Atlas.
- **Remaining Limitation:** Production index sync and production deployment cannot proceed until `DEC-02` connectivity and verified backup-restoration evidence are completed separately.
- **Final Status:** **OPEN**
