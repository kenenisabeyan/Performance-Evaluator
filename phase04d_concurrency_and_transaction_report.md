# Phase 04D — Concurrency & Transaction Integrity Report (`F-04D-02`)

**Date:** 2026-12-16  
**Project:** ASTU-EPMS  
**Finding Addressed:** `F-04D-02` — Atomic Database-Level Concurrency & Multi-Document Consistency

---

## 1. Atomic Compare-and-Swap (`lockVersion`) Architecture

Previously, workflow transitions in [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js) validated `lockVersion` in JavaScript memory prior to `withTransaction`, relying on Mongoose's default `__v` concurrency token during `.save()`.

In this remediation:
1. **Atomic Database Filter Predicates:** All state transitions execute MongoDB-level atomic `findOneAndUpdate` guards matching `{ _id, isActive: true, lockVersion, <validStatusGuard> }` and atomically applying `$inc: { lockVersion: 1, __v: 1 }`:
   - `executeReviewComponent`: Atomic guard on `Evaluation` (`status: 'submitted', lockVersion`) and `EvaluationAssignment` (`lockVersion`).
   - `executeApproveStep`: Atomic guard on `EvaluationAssignment` (`overallStatus: { $in: ['ready_for_review', 'under_review'] }`, `lockVersion`, `approvalSteps: { $elemMatch: { stepOrder, decision: 'pending' } }`) followed by atomic child `Evaluation` CAS updates.
   - `executeFinalizeAssignment`: Atomic guard on `EvaluationAssignment` (`overallStatus` eligible, `lockVersion`, zero pending `approvalSteps` via `$not: { $elemMatch: { decision: { $ne: 'approved' } } }`) before promoting child `Evaluation` records.
   - `executeOverrideAssignment`: Single-document atomic CAS on `EvaluationAssignment` excluding `['finalized', 'appealed', 'appeal_resolved']` plus `$push: { overrideHistory }`.
   - `executeAcknowledgeAssignment`: Single-document atomic CAS enforcing `'evaluateeAcknowledgment.acknowledged': { $ne: true }` and `lockVersion`.
   - `executeSubmitAppeal`: Atomic CAS on `EvaluationAssignment` (`overallStatus: 'finalized'`, `'appeal.status': { $in: ['none', null] }`, `lockVersion`) followed by `EvaluationAppeal` insert (also backed by partial unique index `{ evaluationAssignment: 1, appellant: 1, isActive: true }`).
   - `executeResolveAppeal`: Atomic CAS on `EvaluationAssignment` (`overallStatus: 'appealed'`, `lockVersion`) followed by schema-hook-guarded CAS on `EvaluationAppeal` (`status: { $in: ['submitted', 'under_review'] }`, `lockVersion`).
   - `executeComponentSubmit`: Guards `Evaluation` via Mongoose `optimisticConcurrency: true` + `lockVersion` (for existing drafts, since [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L242-L256) blocks query updates to `criteria`/`overallScore`/`configSnapshot`) and unique partial index (`11000` -> `409` for new inserts), then executes atomic `EvaluationAssignment.findOneAndUpdate({ _id, lockVersion })`.
2. **In-Transaction Error Handling:** Added `WorkflowConflictError(409)` thrown inside `withTransaction(...)` whenever any CAS filter matches zero documents so active replica-set transactions abort cleanly before converting to HTTP `409 Conflict`.

---

## 2. Standalone vs Replica-Set Behavior (`lib/mongodb.js`)

In [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js#L47-L85), `withTransaction(workFn)` explicitly passes `(session, { isTransactional: true | false })`:

| Topology | Transaction Mechanism | Consistency Guarantee & Behavior | Verification Status |
|---|---|---|---|
| **MongoDB Replica Set / Atlas** (`session !== null`, `isTransactional === true`) | Real MongoDB ACID multi-document session via `session.withTransaction(...)` | Automatic full ACID abort across `EvaluationAssignment`, `Evaluation`, `EvaluationAppeal`, `AuditLog`, and `Notification` on any failure or `WorkflowConflictError`. | **Verified locally** against ephemeral MongoDB 8.0 `--replSet rs0` on `127.0.0.1:27036` ([tests/phase04d-replicaset-tx.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-replicaset-tx.test.mjs)). |
| **MongoDB Standalone** (`Single`, `session === null`, `isTransactional === false`) | No native MongoDB multi-doc ACID rollback exists. | Single-doc endpoints (`override`, `acknowledge`) are natively atomic (`findOneAndUpdate`). Multi-doc endpoints (`submit`, `review`, `approve-step`, `finalize`, `appeal`, `resolve-appeal`) execute compensating rollback handlers inside `catch` whenever `!session` to revert modified state cleanly if a downstream step fails. | **Verified locally** against standalone `mongod` (`127.0.0.1:27035`) with fault-injected `AuditLog.save` & `EvaluationAppeal.save` failures ([tests/phase04d-concurrency-tx.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-concurrency-tx.test.mjs) Test `#3`). |

> **Honest Governance Note:** Standalone sequential compensating handlers are best-effort fail-safe mitigations (assuming MongoDB process stability during rollback); production institutional deployments require replica-set MongoDB (Atlas or self-hosted RS), which still awaits `DEC-02` governance closure before Atlas access is permitted.
