# Database and Data Architecture Assessment (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-07`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-05` / `COR-BP-07`)  
**Covers:** Part 6 — Existing 11 Mongoose Models (`DR-01`–`DR-07` verified baseline + `DR-08`–`DR-12` proposed additive changes), Indexes, Hooks, Legacy Compatibility & Migration Gates.  
> **Revision History:** `v1.0` (2026-12-15) initial assessment -> `v1.1` (2026-12-15) assigns explicit `DR-01`–`DR-07` identifiers matching `FR-EMP-07` (`DR-01`) and §§1–2 verified behaviors, preserves `DR-08`–`DR-12`, and clarifies `DEC-02`/`REQ-18` production gating.  
> **Non-Negotiable Constraint (`DEC-02` / `REQ-18`):** Zero MongoDB Atlas access, zero schema edits, zero migrations, zero backfills, and zero production index synchronization occurred during this specification. `autoIndex: false` remains forced whenever `NODE_ENV === 'production'` ([lib/mongodb.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js)).

---

## 1. Existing Models & Ownership Inventory (`VERIFIED FACT`)

| Model | Primary Purpose & Owner | Key Relationships | Schema Protections & Hooks | Lifecycle States |
|---|---|---|---|---|
| [User.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) | Employee identity, auth role (`3` enum roles), profile, HR metadata, `tokenVersion` (Admin HR) | `department`->`Department`, `team`->`Team`, `supervisor`->`User` | Single-hash bcrypt `pre('save')`; direct password update hook blocks `findOneAndUpdate` | `approvalStatus`: `pending`, `approved`, `rejected`; `employmentStatus`: `active`, `on_leave`, `suspended`, `terminated`, `retired`, `inactive` |
| [Department.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Department.js) | Multi-level ASTU org tree (`unitType`, materialized `ancestors`, `manager`) (Admin) | `parentUnit`->`Department`, `ancestors[]`, `manager`->`User`, `employees[]` | `pre('validate')` rejects self-parenting & `effectiveTo < effectiveFrom`; `pre('save')` rejects circular hierarchy & computes `ancestors[]` | `isActive`, `effectiveFrom`, `effectiveTo` |
| [Team.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Team.js) | Operational team unit inside a Department (Admin / Team Leader) | `department`->`Department`, `leader`->`User`, `members[]`->`User` | `pre('save')` deduplicates `members[]` | `isActive`, `effectiveFrom`, `effectiveTo` |
| [EmploymentAssignment.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EmploymentAssignment.js) | Immutable historical org/role/supervisor record (System on onboarding/transfers) | `employee`->`User`, `department`, `team`, `supervisor`, `changedBy` | Historical records closed (`endDate`, `isCurrent: false`) upon transfer (`lib/assignments.js`) | `changeType`: `initial`, `department_transfer`, `position_change`, `team_change`, `supervisor_change`, `reorganization`, `status_change` |
| [AuditLog.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) | Tamper-resistant append-only compliance trail across `43` actions & `10` entities | `actor`->`User`, `targetEntity`, `targetId`, `correlationId` | `pre('save')` strips `password/token/secret/hash/dob/emergencyContact`; `pre(['findOneAndUpdate','update*','*Delete*'])` throws immutability error | Append-only (`createdAt` only) |
| [Task.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Task.js) | Operational tasks & legacy pre-cycle self/peer prompt containers (Legacy) | `assignedTo`, `assignedBy`, `team`, `department` | Virtual `totalScore`; coexistence kept during legacy window | `status`: `pending`, `in_progress`, `completed`, `cancelled`; `category`: `self_evaluation`, `peer_evaluation`, `other` |
| [Evaluation.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) | Dual-version evaluation records (`schemaVersion: 1` legacy vs `2` v2 engine) | `cycle`, `evaluationAssignment`, `template`, `evaluator`, `evaluatee`, `criteria[].evidenceIds[]` | `optimisticConcurrency: true`; v1 legacy `pre('save')` bypassed for `schemaVersion === 2`; v2 finalized immutability hooks + bulk update/delete hooks | v1: `draft`, `submitted`, `reviewed`, `approved`, `rejected`; v2 adds `under_review`, `finalized` |
| [EvaluationTemplate.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationTemplate.js) | Policy-agnostic versioned evaluation blueprint (`templateKey` + `version`) | `createdBy`, `publishedBy` | `optimisticConcurrency: true`; `pre('validate')` checks scale bounds & `max >= min`; `pre('save')` locks non-draft except retirement; blocks updates/deletes | `status`: `draft`, `published`, `retired` |
| [EvaluationCycle.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationCycle.js) | Appraisal period, eligibility filters, privacy `visibilityPolicy`, policy gates | `eligibilityRules.unitIds[]`, `templateBindings[].templateId`, `launchedBy` | `optimisticConcurrency: true`; `enableStudentEvaluation` default `false`; `appealConfig.enabled` default `false`; `requirePerformanceBands` default `false` | `status`: `draft`, `scheduled`, `active`, `review_locked`, `closed`, `archived` |
| [EvaluationAssignment.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js) | Per-employee cycle enrollment freezing `orgSnapshot` & `templateSnapshot`, plus `customGoals`, `raters`, `approvalSteps` | `cycle`, `evaluatee`, `template`, `raters[].evaluator`, `customGoals` | `optimisticConcurrency: true`; frozen snapshot insulates active cycles from mid-cycle transfers | `overallStatus`: `pending`, `in_progress`, `ready_for_review`, `under_review`, `revision_requested`, `approved`, `finalized`, `appealed`, `appeal_resolved`, `exempt` |
| [EvaluationEvidence.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js) | Metadata for private criterion attachments (`storageKey`, `sha256`, `mimeType`) | `cycle`, `evaluationAssignment`, `evaluation`, `uploadedBy` | `pre(['findOneAndDelete','deleteOne','deleteMany'])` blocks physical deletion | `storageProvider`: `object_storage`, `local_private`; soft-archive via `isActive` |

---

## 2. Database Indexes, Concurrency & Integrity Assessment (`VERIFIED FACT`)

1. **Duplicate Prevention & Normalized Indexes ([phase04b_production_index_safety_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04b_production_index_safety_report.md)):**
   - `evaluationtemplates`: unique `{ templateKey: 1, version: 1 }`
   - `evaluationcycles`: unique `{ code: 1 }`
   - `evaluationassignments`: unique `{ cycle: 1, evaluatee: 1 }` with `partialFilterExpression: { isActive: true }`
   - `evaluationevidences`: unique `{ storageKey: 1 }`
   - `evaluations` v2 duplicate lock: unique `{ cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 }` with `partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: false }`
   - `evaluations` v2 lookup: `{ evaluationAssignment: 1, componentKey: 1, schemaVersion: 1 }` (ascending normalized per `F-03`)
2. **Production Safety (`F-02`):** `getMongoConnectOptions()` sets `autoIndex: false` under `NODE_ENV === 'production'`, and zero startup `syncIndexes()` calls exist. Index deployment requires a deliberate maintenance-window script **after `DEC-02`**.
3. **Transaction & Concurrency Safety (`F-04`):** `withTransaction()` executes multi-document MongoDB sessions on replica sets and falls back safely on standalone local dev DBs without double-invoking `lockVersion` increments; `optimisticConcurrency: true` + Mongoose `VersionError` mapping (`409`) prevents lost updates.
4. **Legacy Isolation (`DEC-02` / `REQ-18`):** Phase 04 APIs strictly query `{ schemaVersion: 2 }` whereas legacy archive/results strictly query `{ schemaVersion: { $ne: 2 } }`, leaving existing `evaluations`/`tasks` records completely untouched until `DEC-02` 8-step inspection, verified backup restore, dry-run, rollback test, and owner sign-off.

### 2.1 Verified Existing Data Requirements Inventory (`DR-01`–`DR-07`)

| ID | Data Requirement Specification | Status Label | Verified Anchor / Model | Acceptance Criteria |
|---|---|---|---|---|
| `DR-01` | **Non-Destructive Employee & History Preservation (`FR-EMP-07`):** Employee deactivation preserves `User`, historical `EmploymentAssignment` (`endDate`, `isCurrent: false`), legacy `Evaluation`, and `AuditLog`; destructive deletion with history is blocked. | `VERIFIED FACT` | `User.js`, `EmploymentAssignment.js`, `lib/assignments.js` | Archiving/deactivating employee preserves ordered assignment & audit history cleanly. |
| `DR-02` | **Identity & Credential Integrity (`User`):** Enforces 3-role `enum`, `approvalStatus`, `employmentStatus`, `tokenVersion` revocation, single-hash bcrypt `pre('save')`, and blocked direct password `findOneAndUpdate`/`updateOne`. | `VERIFIED FACT` | `User.js`, `lib/authOptions.js` | Invalid roles rejected; direct password update throws hook error; tokenVersion mismatch invalidates JWT. |
| `DR-03` | **Hierarchy & Team Referential Consistency (`Department`, `Team`):** Materializes `ancestors[]`, blocks self-parent/circular units & invalid effective dates, deduplicates `Team.members[]`, and requires team members belong to team's `Department`. | `VERIFIED FACT` | `Department.js`, `Team.js` | Ancestor cycles & cross-department team assignments fail cleanly at schema & API layers (`422`). |
| `DR-04` | **Append-Only `AuditLog` & PII Stripping:** Blocks updates/deletes via pre-hooks and strips `password`, `token`, `secret`, `hash`, `dob`, `emergencyContact` in `pre('save')` across `43` actions & `10` entities. | `VERIFIED FACT` | `models/AuditLog.js` | `update*`/`delete*` throw immutability errors; sensitive fields stripped before write. |
| `DR-05` | **Cycle Snapshot Isolation & Duplicate Prevention Indexes:** `EvaluationTemplate` locks post-publish; `EvaluationCycle` / `EvaluationAssignment` freeze `orgSnapshot` & `templateSnapshot`; unique partial indexes & normalized ascending `{ evaluationAssignment: 1, componentKey: 1, schemaVersion: 1 }` prevent duplicates. | `VERIFIED FACT` | `EvaluationTemplate.js`, `EvaluationCycle.js`, `EvaluationAssignment.js`, `EvaluationEvidence.js` | Parallel duplicate assignment/eval creation returns `409` (`E11000`); HR transfers do not alter frozen snapshots. |
| `DR-06` | **Dual-Version Evaluation Partitioning (`schemaVersion: 1` vs `2` & `DEC-02` / `REQ-18` Gate):** Phase 04 APIs query `{ schemaVersion: 2 }` and legacy archive queries `{ schemaVersion: { $ne: 2 } }`; legacy `pre('save')` hook bypassed for v2; production Atlas backfill/inspection remains `BLOCKED` pending `DEC-02` & restore test. | `VERIFIED FACT` (Code) / `BLOCKED` (`DEC-02` / `REQ-18` Prod Atlas) | `models/Evaluation.js`, `app/api/evaluations/legacy/route.js` | Zero writes from Phase 04 flows mutate legacy `v1` records; Atlas migration stays gated until owner approval. |
| `DR-07` | **Production Index Safety & Optimistic Concurrency:** Forces `autoIndex: false` under `NODE_ENV === 'production'`, performs zero startup `syncIndexes()`, wraps multi-doc writes in `withTransaction()`, and enforces `optimisticConcurrency: true` + `lockVersion` (`VersionError` -> `409`). | `VERIFIED FACT` | `lib/mongodb.js`, `lib/authz.js` | Stale concurrent updates return HTTP `409`; production startup performs zero automatic index changes. |

---

## 3. Readiness Assessment of Existing Models Against Blueprint Requirements

**Conclusion (`VERIFIED FACT` + `TECHNICAL RECOMMENDATION`):** The existing 11 models support Phases 01–04E **without redesigning any core schema**. Five targeted, additive schema/query additions are proposed below for future phases (`NOT IMPLEMENTED` / `NOT AUTHORIZED`).

### Proposed Change 1 (`DR-08` / `FR-NTF-01`): New `Notification` Collection (Phase 04D)
- **Proposed Schema:** `recipient` (`User`, indexed), `type` (enum e.g. `assignment_enrolled`, `goal_status`, `eval_submitted`, `revision_requested`, `eval_finalized`, `appeal_update`, `cycle_reminder`), `title`, `message` (redacted—zero peer names/draft scores), `link`, `relatedEntity`, `relatedId`, `readAt`, `deliveryChannels` (`inApp`, `emailStatus`, `retryCount`), `timestamps: true`, TTL or archival policy (`REQ-16`).
- **Business Justification:** Avoids silent workflow deadlocks when employees wait on reviews, approvals, or revisions even while campus SMTP is disabled.
- **Technical Justification:** Decouples in-app notifications from optional SMTP mail delivery so email faults never fail DB transactions.
- **Migration / Backward Compatibility / Rollback / Preservation / Test Strategy:** Zero migration on existing tables (new collection); additive-only; rollback removes collection cleanly; zero impact on legacy evaluations; integration + IDOR tests verify recipient isolation.

### Proposed Change 2 (`DR-09` / `FR-EVL-11`): `EvaluationAppeal` (or `appeals[]` Subdocument Verification in Phase 04D)
- **Note:** `EvaluationAssignment` tracks `overallStatus: 'appealed' | 'appeal_resolved'`; adding a dedicated immutable `EvaluationAppeal` collection (preserving original finalized score snapshot + appellant reason + adjudicator resolution + amendment delta) guarantees multi-appeal history without mutating finalized `Evaluation` documents.
- **Business / Technical Justification:** Strict non-repudiation and historical preservation (`COR-02`, `DEC-09`). Only built when Phase 04D & HR `appealConfig` (`REQ-11`) are approved; additive collection only; reversible rollback.

### Proposed Change 3 (`DR-10` / `FR-ADM-03`): Fix `targetEntity` Query Whitelist in `app/api/admin/audit-logs/route.js`
- **Defect Identified (`VERIFIED FACT`):** `models/AuditLog.js` (`L86-97`) already includes `EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`, yet `app/api/admin/audit-logs/route.js` (`L32`) hardcodes an outdated 6-entity whitelist returning `400` on Phase 04 filters.
- **Justification:** No DB schema change required—single whitelist alignment unlocks Admin audit log filtering for all Phase 04 audit records; 100% backward compatible; verified by unit/integration filter tests.

### Proposed Change 4 (`DR-11` / `FR-EVD-03`): `EvaluationEvidence` Scan & Soft-Delete Metadata (Phase 04D)
- **Proposed Fields (Additive):** `scanStatus: { enum: ['pending', 'clean', 'quarantined', 'bypassed_dev'], default: 'pending' }`, `scannedAt`, `deletedBy`, `deletedAt` (keeping physical delete blocked).
- **Justification:** Required for malware scanning workflow (`FR-EVD-03`) and audited soft-delete before submission without altering legacy records; zero impact on empty collection (`DEC-04` gate).

### Proposed Change 5 (`DR-12` / `FR-EMP-06`): Persistent Profile Media Storage Key Migration Strategy
- **Current Hazard (`VERIFIED FACT`):** `User.profileImage` stores `/api/uploads/profiles/<uuid>.ext` backed by local `public/uploads/profiles` filesystem (`lib/upload.js`).
- **Proposed Extension:** Once shared object storage (`INT-05`) is provisioned, support `profileImageKey` / storage adapter fallback in `/api/uploads/profiles/[filename]` without breaking existing legacy `/image/astuLogo.png` or valid UUID records; reversible adapter switch cleanly testable in staging.
