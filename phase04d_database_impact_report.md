# Phase 04D — Database Impact & Non-Destructive Compatibility Report (ASTU-EPMS)

**Date:** 2026-12-16  
**Phase:** Phase 04D Stage B — Core Evaluation Execution  
**Production Database Decision (`DEC-02`):** **BLOCKED — UNTOUCHED**

---

## 1. Production MongoDB Atlas Non-Modification Compliance

Per Governance Decisions `DEC-02` and `REQ-18`:
- **Zero Production Atlas Access:** No command, test, build, or seed script connected to MongoDB Atlas during Phase 04D.
- **Zero Legacy Data Alteration:** Zero legacy `evaluations`, `tasks`, `users`, or `auditlogs` documents were modified, migrated, or backfilled.
- **Production Index Safety Preserved:** Existing production `autoIndex: false` guarantees remain untouched; Phase 04D did not execute `syncIndexes()` or `createIndexes()` on production.
- **Isolated Local Verification Only:** All Phase 04D database execution tests ran exclusively against ephemeral `127.0.0.1` MongoDB 8.0 instances (`port 27033` in `npm test`, `port 27034` in browser E2E).

---

## 2. Additive Schema & Index Summary

### New Collections Introduced (Zero Impact on Existing Collections)
1. **`notifications`** ([models/Notification.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Notification.js))
   - Indexes: `{ recipient: 1 }` (`index: true`), `{ recipient: 1, readAt: 1, createdAt: -1 }`.
2. **`evaluationappeals`** ([models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js))
   - Indexes: `{ cycle: 1 }`, `{ evaluationAssignment: 1 }`, `{ appellant: 1 }`, plus unique partial index `{ evaluationAssignment: 1, appellant: 1, isActive: 1 }` (`partialFilterExpression: { isActive: true }`).
   - Delete Guard Hook: `pre(['findOneAndDelete', 'deleteOne', 'deleteMany'])` blocks physical deletion to preserve immutable appellate history.

### Existing Collections Extended Non-Destructively
1. **`evaluationevidences`** ([models/EvaluationEvidence.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js))
   - Additive optional fields: `scanStatus` (default `'pending'`), `scanEngine`, `scannedAt`, `deletedBy`, `deletedAt`. Zero breaking changes to existing document shapes; physical-delete prevention hooks remain active.
2. **`auditlogs`** ([models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js))
   - Additive enum expansion (`targetEntity` adds `'EvaluationAppeal'` and `'Notification'`). Existing historical logs remain unaffected and immutable.

### Legacy Partitioning Invariant Preserved
- All Phase 04D workflow transitions operate strictly on `Evaluation` documents with `{ schemaVersion: 2, superseded: false }`.
- Hardened legacy `v1` endpoints (`/api/self-evaluation/submit`, `/api/peer-evaluation/submit`) remain scoped cleanly to `schemaVersion: 1` for backward UI compatibility until portal decommissioning (`2.G`).

---

## 3. Controlled Deployment Index Prerequisites

Before activating Phase 04B–04D workflows in any staging/production MongoDB cluster (only **after** `DEC-02` inspection & backup restoration verification receive written approval):
1. Run an explicit, controlled out-of-band index build (`syncIndexes`) for `notifications`, `evaluationappeals`, `evaluationevidences`, `evaluationassignments`, `evaluationcycles`, `evaluationtemplates`, and the `v2` partial index on `evaluations`.
2. Verify `autoIndex: false` remains configured on production application connections ([lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js)).
