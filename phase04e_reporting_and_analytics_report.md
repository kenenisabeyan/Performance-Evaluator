# Phase 04E Reporting & Analytics Architecture Report

**Document ID:** `ASTU-EPMS-P04E-03`  
**Phase:** Phase 04E  
**Date:** 2026-12-17  

---

## 1. Authoritative Data Isolation & Privacy Controls

All new analytics endpoints are driven by [lib/reports/analyticsService.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/analyticsService.js):

1. **Frozen Organizational Attribution (`BR-16` / `REP-02`):** Organizational summaries aggregate strictly over `EvaluationAssignment.orgSnapshot` (`department`, `departmentName`, `team`, `teamName`, `supervisor`, `employeeCategory`) captured when the cycle launched. Employee transfers later made on `User.department` do not mutate or re-attribute historical cycle analytics.
2. **Unreleased & Draft Suppression (`DEC-03`):**
   - Evaluatees viewing `/api/reports/evaluations/employee/[id]` or downloading employee transcripts only see released scores when `overallStatus` satisfies the cycle's `visibilityPolicy.releaseDetailsToEvaluateeOn` gate (`finalized`, `appealed`, `appeal_resolved`, or `approved` when configured).
   - Unreleased/draft composite scores are returned cleanly as `null` (`Withheld`), never leaked via JSON summary keys or coerced to `0`.
   - Genuine numerical scores of `0` are explicitly preserved and distinguished from `null`.
3. **Peer Anonymity Enforcement (`DEC-03`):** Component evaluations with `evaluationType === 'peer'` run through `redactEvaluationForActor`, stripping peer `evaluator` identity metadata when `peerAnonymity !== 'named'`.
4. **Statistical Anonymity Cutoff (`REQ-17` / `REP-05`):**
   - When `cycle.visibilityPolicy.minGroupSizeForStats` is `null` (pending institutional `REQ-17` decision), department statistical score averages return `avgCompositeScore: null` with `statisticalStatus: 'policy_unconfigured_REQ_17'`.
   - When `minGroupSizeForStats` is set numerically and a unit's finalized count is below the threshold, `avgCompositeScore` returns `null` with `statisticalStatus: 'suppressed_below_threshold'`.
5. **Version 1 Legacy Coexistence (`DEC-02`):** Legacy `{ schemaVersion: { $ne: 2 } }` records are surfaced solely in a separate read-only `legacyV1Archive` section without blending legacy ratings into Phase 04 v2 cycle scores.

---

## 2. Export & UI Endpoints Summary

| Route / Surface | Audience & Auth Scope | Output Formats | Audit Event |
|---|---|---|---|
| `GET /api/reports/evaluations/summary` | `admin`, `team-leader`, delegated `Department.manager` / `Team.leader` (`403` cross-unit) | Paginated JSON + policy disclosures | Read-only scoped query |
| `GET /api/reports/evaluations/employee/[id]` | Self, unit supervisor/leader, delegated manager, or `admin` (`403` cross-user) | JSON cross-cycle transcript + v1 archive | Read-only scoped query |
| `GET` & `POST /api/reports/evaluations/export` | Same strict actor/unit checks per `scope=employee` or `scope=summary` | Server PDF (`application/pdf`) or Streaming Formula-Safe CSV (`text/csv; charset=utf-8`) | `EVALUATION_REPORT_EXPORTED` |
| `POST /api/reports/generate-pdf` | Legacy unit/user scoped roles (`COR-06`) | JSON, Server PDF (`200`), or Formula-Safe CSV (`200`) | `EVALUATION_REPORT_EXPORTED` |
| `/evaluations/reports` UI + `/admin/reports` + `/team-leader/peer-and-self-report` + `/employee/employee-result` + `/report` | Role-scoped authenticated workspaces | Interactive tables, policy banners, PDF & CSV Blob downloads | Via export API |
