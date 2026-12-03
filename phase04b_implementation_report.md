# Phase 04B — Core Evaluation Engine & Security Implementation Report (ASTU-EPMS)

**Date:** 2026-12-03  
**Phase:** Phase 04B — Core Domain Models, Scoring Engine, Configuration APIs, Delegated Authorization & Immediate Security Hardening  
**Architecture Baseline:** Phase 04A `v2.0` ([phase04a_target_architecture.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_target_architecture.md), [phase04a_api_design.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_api_design.md))

---

## 1. Completed Implementation Stages (`04B.1`–`04B.6`)

| Stage | Scope Implemented | Status |
|---|---|---|
| **04B.1** | Core Mongoose models (`EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, `EvaluationEvidence`, `Evaluation` v2 extensions, `AuditLog` expanded entities/actions) | **Completed & Tested** |
| **04B.2** | Centralized backend scoring engine ([lib/evaluation/scoringEngine.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/scoringEngine.js)) & privacy/pagination helpers ([lib/evaluation/privacy.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js)) | **Completed & Tested** |
| **04B.3** | Configuration & enrollment APIs (`/api/evaluation-templates/**`, `/api/evaluation-cycles/**`, `/api/evaluation-assignments/**`, `/api/evaluations/save-draft`, `/api/evaluations/legacy`) | **Completed & Tested** |
| **04B.4** | Delegated organizational authorization under the 3 authentication roles ([lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js)) | **Completed & Tested** |
| **04B.5** | Immediate privacy & security hardening on `/api/evaluations`, `/api/evaluations/[id]/approve`, and `/api/reports/generate-pdf` | **Completed & Tested** |
| **04B.6** | Automated unit, isolated MongoDB 8.0 integration, security, ESLint, and production Next.js build verification | **Completed (67/67 Passing)** |

---

## 2. Changed & Added Files Inventory

### New Models
- [models/EvaluationTemplate.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationTemplate.js)
- [models/EvaluationCycle.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationCycle.js)
- [models/EvaluationAssignment.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAssignment.js)
- [models/EvaluationEvidence.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js)

### Updated Core Models & Security Libraries
- [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js) — Version-aware `schemaVersion: 2` extensions, conditional `criteria.score` draft validation, `v2` bypass on legacy `pre('save')` math, `post('save')`/`post('init')` immutability guards once `approved`/`finalized`, `lockVersion`, `superseded`, partial unique index `{ cycle, evaluationAssignment, evaluator, componentKey }`.
- [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js) — Expanded `targetEntity` (`EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`) and `AUDIT_ACTIONS`.
- [lib/evaluation/scoringEngine.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/scoringEngine.js) — Deterministic `roundHalfUp`, normalization modes (`proportional_max`, `zero_anchored_range`, `percentage`), custom-goal + component weight invariants, `missingComponentPolicy`, nullable unconfigured `performanceBands`.
- [lib/evaluation/privacy.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js) — Server-side DTO redaction, threshold suppression, pagination helpers.
- [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) — Retained 3 auth roles (`admin`, `team-leader`, `employee`); added `resolveActorOrgScope`, `assertHierarchyDepartmentScope`, `checkOrgSnapshotManagementScope`, `assertEvaluationAssignmentScope`, and `ScoringValidationError` mapping in `handleApiError`.
- [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) — Added authenticated `/evaluations/:path*` passthrough without modifying `/admin` or `/team-leader` role guards.

### New Phase 04B API Routes
- [app/api/evaluation-templates/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-templates/route.js) (`GET`, `POST`)
- [app/api/evaluation-templates/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-templates/%5Bid%5D/route.js) (`GET`, `PATCH`)
- [app/api/evaluation-templates/[id]/publish/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-templates/%5Bid%5D/publish/route.js) (`POST`)
- [app/api/evaluation-templates/[id]/clone/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-templates/%5Bid%5D/clone/route.js) (`POST`)
- [app/api/evaluation-cycles/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/route.js) (`GET`, `POST`)
- [app/api/evaluation-cycles/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/route.js) (`GET`, `PATCH`)
- [app/api/evaluation-cycles/[id]/launch/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/launch/route.js) (`POST` with `dryRun` & policy gates)
- [app/api/evaluation-cycles/[id]/transition/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/transition/route.js) (`POST`)
- [app/api/evaluation-assignments/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/route.js) (`GET`, `POST`)
- [app/api/evaluation-assignments/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/route.js) (`GET`)
- [app/api/evaluation-assignments/[id]/goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js) (`PUT`)
- [app/api/evaluations/save-draft/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/save-draft/route.js) (`POST`)
- [app/api/evaluations/legacy/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/legacy/route.js) (`GET`)

### Hardened Legacy Routes (Backward-Compatible)
- [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js)
- [app/api/evaluations/[id]/approve/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/approve/route.js)
- [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js)

### Test Suites Added
- [tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs)
- [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs)

---

## 3. Scoring-Engine & Authorization Design Summary

- **Single Deterministic Engine:** Client-supplied weights and calculations are rejected (`422`); intermediate weighted contributions round at `6` decimals using string-shifted `roundHalfUp`, rounding final persisted normalized and composite scores once at `ratingScale.roundingPrecision`. Unconfigured `performanceBands` (`[]`) yield `performanceBand: null`.
- **Policy Gates:** Cycles cannot enable student evaluation (`DEC-08`), launch with `requirePerformanceBands: true` against empty bands (`DEC-07`), launch with `requireMultiStepApproval: true` against empty `approvalChainTemplate`, or enable incomplete `appealConfig` (`DEC-09`).
- **Delegated 3-Role Scope:** Without adding any new auth roles, `resolveActorOrgScope` checks `Department.manager` (with `ancestors` subtree traversal), `Team.leader`, and point-in-time `orgSnapshot.supervisor` independently in every route.

---

## 4. Known Limitations, Outstanding HR Decisions & Deployment Requirements

1. **Scope Intentionally Deferred to Phases 04C–04E:** Admin/Employee/Supervisor UI forms (`04C`/`04D`), `/submit`/`/review`/`/approve-step`/`/finalize`/`/appeal` routes (`04D`), private `EvidenceStorageProvider` binaries (`04D`), and server-side Ethiopic PDF rendering (`04E`).
2. **Legacy UI Consumers Intact (`COR-11`):** `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` remain temporarily active for existing UI consumers until Phase 04D UI cutover.
3. **Browser Verification Note:** Because Phase 04B delivered backend models, scoring, authz, and hardened JSON APIs without modifying existing UI pages, full automated + build + API security verification ran against isolated MongoDB 8.0; live Chrome E2E verification of new evaluation UIs applies starting in Phase 04C/04D.
4. **`DEC-02` & HR Policies Remaining Unconfigured:** Read-only Atlas DB inspection remains `BLOCKED`; no ASTU policy weights/bands/chains/windows were hardcoded. Production deployment requires provisioning S3-compatible object storage before Phase 04D and syncing `Evaluation`/`EvaluationAssignment` partial indexes when transitioning to production MongoDB Atlas.
