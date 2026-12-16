# Phase 04D — Security Remediation Report (`F-04D-01`, `F-04D-03`, `F-04D-04`)

**Date:** 2026-12-16  
**Project:** ASTU-EPMS  
**Security Findings Addressed:** `F-04D-01`, `F-04D-03`, `F-04D-04`

---

## 1. Evidence Visibility Authorization Matrix (`F-04D-01`)

Unified server-side enforcement is implemented in [lib/evaluation/privacy.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js) (`filterAndRedactEvidenceForActor`, `canActorAccessEvidenceBinary`) and shared identically by [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js) (`GET` list) and [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js) (`GET` download):

| Caller Relationship on Assignment | Metadata List (`GET /api/evaluation-evidence`) | Binary Stream (`GET /api/evaluation-evidence/[id]`) | Anonymous Peer Protection |
|---|---|---|---|
| **Admin** (`role === 'admin'`) | All active records | All active records | Full admin audit view |
| **Evaluatee** (`actorId === assignment.evaluatee`) | **Own uploads only** (`uploadedBy === actorId`); others excluded pre-count | **Own uploads only** (`403` otherwise) | Peer & supervisor evidence completely hidden |
| **Supervisor / Team Leader / Delegated Unit Manager** (`mgmtScope.ok && !isEvaluatee`) | All active assignment evidence for oversight | Allowed (`nosniff`, `attachment`) | When `peerAnonymity !== 'open'`, `uploadedBy` on peer uploads is masked to `null` |
| **Assigned Peer / External Rater without management scope** (`rater && !mgmtScope.ok`) | **Own uploads only** (`uploadedBy === actorId`); others excluded pre-count | **Own uploads only** (`403` otherwise) | Zero enumeration of evaluatee, supervisor, or peer filenames, counts, MIME types, or uploaders |
| **Outsider / Unrelated Manager** | **`403 Forbidden`** | **`403 Forbidden`** | Denied |

---

## 2. `EvaluationAppeal` Immutability Hardening (`F-04D-03`)

Updated [models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js) with multi-layer schema protections:
- **Document & Query Delete Guards:** Both query middleware (`findOneAndDelete`, `deleteOne`, `deleteMany`) and document middleware (`pre('deleteOne', { document: true, query: false })`) reject physical deletion.
- **`pre('save')` Snapshot & Resolution Lock:** Tracks `_persistedStatus` via `post('init')`/`post('save')`. Blocks modification of origin snapshot fields (`cycle`, `evaluationAssignment`, `appellant`, `reason`, `disputedComponentKeys`, `supportingEvidenceIds`, `originalCompositeScore`, `originalPerformanceBand`, `submittedAt`) on existing documents and blocks any field modifications once `status` is `'upheld'` or `'denied'`.
- **Query Update Middleware Guard:** `pre(['findOneAndUpdate', 'updateOne', 'updateMany', 'replaceOne'])` rejects bulk updates/replaces and structural operators (`$unset`, `$push`, `$pull`, `$addToSet`), rejects origin snapshot field changes, and rejects updates lacking atomic `{ status: { $in: ['submitted', 'under_review'] }, lockVersion }` guards.
- **Unique Active Constraint:** Partial unique index `{ evaluationAssignment: 1, appellant: 1, isActive: true }` enforces at most one active appeal per assignment at the MongoDB storage layer.

---

## 3. Override Snapshot Protection & Relationship Validation (`F-04D-04`)

- **Frozen `orgSnapshot` Guarantee:** [models/EvaluationAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js) adds `supervisorOverride` and `overrideHistory` fields alongside `pre('save')` and `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` hooks rejecting any post-creation mutation to `orgSnapshot`.
- **Effective Supervisor Scope Resolution:** `reassign_supervisor` records the override in `supervisorOverride` and appends to `overrideHistory` while leaving `orgSnapshot.supervisor` intact. [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) (`checkOrgSnapshotManagementScope`, `assertEvaluationAssignmentScope`) and [app/api/evaluation-assignments/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/route.js) authorize via `effectiveSupervisorId = supervisorOverride.supervisor || orgSnapshot.supervisor`, preventing replaced supervisors from retaining stale access.
- **Authority & SoD Validation on Overrides:** `executeOverrideAssignment` requires `approvalStatus === 'approved'`, validates organizational authority for `reassign_supervisor` (`422` if outsider), validates role/unit authority for `reassign_approver` (`422`), and rejects `reassign_approver` targets who are component evaluators (`403` Separation of Duties).
- **Recognized Relationships in `executeApproveStep`:** Validates `scopeCheck.relationship` against `SUPPORTED_APPROVAL_RELATIONSHIPS = Set(['admin', 'supervisor', 'team_leader', 'department_manager'])` emitted by [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), failing closed (`403`) on unknown relationships and removing dead relationship literals.

---

## 4. Disclosed External Infrastructure Limitations (`F-04D-07`)

Local development adapters remain unchanged and honestly disclosed:
- Evidence binaries reside in local private dev storage outside `public/` (`LocalPrivateStorageAdapter`); production S3-compatible object storage (`ACT-02`) is unprovisioned.
- Malware scanning (`runMalwareScanHook`) records `scanStatus: 'bypassed_dev'` / `scanEngine: 'unconfigured_dev_stub'`.
- Email delivery (`dispatcher.js`) records `emailStatus: 'not_configured'`.
