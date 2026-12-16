# Phase 04D — Remaining Engineering Limitations, Infrastructure Blockers & Risks (ASTU-EPMS)

**Date:** 2026-12-16  
**Scope:** Honest post-remediation boundary ledger separating local development acceptance from institutional, database, and production infrastructure prerequisites.

---

## 1. Bounded Standalone-Only Non-ACID Compensation Limitations (`F-04D-02`)

While production deployments require MongoDB Replica Set / Atlas (where real ACID transactions in [lib/mongodb.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) roll back **all** writes atomically, verified in [tests/phase04d-replicaset-tx.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-replicaset-tx.test.mjs)), three low-severity limitations remain inherent to non-transactional **standalone** (`Single`) MongoDB dev nodes:

1. **Post-Audit Notification Throw on Standalone:** In `executeComponentSubmit`, `executeReviewComponent`, `executeApproveStep`, `executeFinalizeAssignment`, and `executeResolveAppeal` ([lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js)), `recordAudit` persists an immutable `AuditLog` document *before* `dispatchNotifications`. On standalone MongoDB (`!session`), if `dispatchNotifications` throws after `recordAudit`, compensation reverts `EvaluationAssignment`/`Evaluation` cleanly, **but** the non-deletable `AuditLog` record remains. *(On replica sets, ACID abort rolls back `AuditLog` cleanly.)*
2. **Unconditional Compensating Filter on Standalone:** Standalone compensating `updateOne` filters target `{ _id }` without asserting `lockVersion: expectedLock + 1`. An unlucky interleaved standalone mutation occurring between initial CAS and error compensation could theoretically be overwritten.
3. **`executeResolveAppeal` Post-Appeal-Update Audit Failure (`L2123`):** On standalone (`!session`), once `EvaluationAppeal` transitions to `'upheld'`/`'denied'` (locked immutable by [models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js)), compensation skips reverting `EvaluationAssignment` if a subsequent audit/notification write fails so both records stay aligned rather than mismatched.
4. **Draft Content Persistence on `!wasNew` Submit Failure:** Because [models/Evaluation.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Evaluation.js#L242-L256) blocks query updates to `criteria`/`overallScore`, standalone compensation on `!wasNew` submission failure restores `status` (`draft`) and `lockVersion` cleanly while retaining newly submitted criterion values inside the editable draft.

---

## 2. External Production Infrastructure Prerequisites (`F-04D-07` / `ACT-02`)

Local Phase 04D verification does **not** establish production operational readiness until these external infrastructure items are provisioned and verified:
- **Private Object Storage (`DEC-04` / `ACT-02`):** Replace local dev disk `LocalPrivateStorageAdapter` with a persistent S3-compatible private bucket (`ObjectStorageAdapter`) and migrate avatar/evidence storage off container-local filesystems.
- **Operational Antivirus Scanning (`AV_SCAN_HOOK`):** Wire a real virus scanning daemon behind `runMalwareScanHook` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L85-L99)), replacing `scanStatus: 'bypassed_dev'` / `scanEngine: 'unconfigured_dev_stub'`.
- **Outbound Email / SMTP (`INT-02`):** Provision institutional SMTP credentials so `deliveryChannels.emailStatus` transitions beyond `'not_configured'`.
- **Tier 3 Platform Security Controls (`COR-BP-03`):** Add HTTP security headers (CSP, HSTS, X-Frame-Options), distributed Redis rate limiting (`NFR-SEC-06`), functional forgot-password reset flow, and `/api/health` readiness endpoint in Phase 04E.

---

## 3. Database, Policy & Future Phase Gates

- **`DEC-02` / `REQ-18` (Atlas DB — `BLOCKED`):** Read-only Atlas inspection, verified backup snapshot restoration drill, and maintenance-window Phase 04 `syncIndexes()` execution remain prerequisites before any production database change.
- **`REQ-01`–`REQ-17` (ASTU HR Policies — `PENDING`):** Official employee classifications, template weights, grading bands (`DEC-07`), approval hierarchies, appeal deadlines/rules (`DEC-09`), student evaluation authorization (`DEC-08`), and PDF transcript templates (`REQ-14`) require formal ASTU sign-off before live campus cycles.
- **Legacy `v1` Endpoints Held Safely:** `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` remain active and `AUD-03`-hardened until legacy UI callers are replaced cleanly in Phase 04E (`410 Gone` deferred per owner rule).
- **Phase 04E (`NOT AUTHORIZED`):** Bilingual `pdfkit` + Noto Sans Ethiopic PDF transcripts (`ACT-03`), formula-safe CSV export, and department/university analytics remain on hold pending separate Owner Gate authorization.
