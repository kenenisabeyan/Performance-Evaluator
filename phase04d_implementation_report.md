# Phase 04D — Stage B Core Evaluation Execution Implementation Report (ASTU-EPMS)

**Date:** 2026-12-16  
**Authorization Gate:** Gate 2 — Phase 04D Stage B (Isolated Local Development Only)  
**Architecture Baseline:** Master Enterprise System Engineering Blueprint v1.1 (`Phase 04A v2.0`)  
**Phase 04E Status:** **NOT AUTHORIZED — ON HOLD**

---

## 1. Executive Summary

Phase 04D Stage B implemented the core end-to-end performance evaluation execution backend, private evidence storage contract, persistent notification inbox, conditional acknowledgment/appeals foundation, audit log entity filter repair, and hydrated UI workflow actions on top of the approved Phase 04B and Phase 04C baselines.

No ASTU institutional policies (`REQ-01`–`REQ-17`) were invented, no Phase 04E deliverables (`pdfkit`/Noto PDF exports, CSV bundles, analytics dashboards) were implemented, and production MongoDB Atlas (`DEC-02`) remained completely untouched.

---

## 2. Implemented Capabilities Inventory

### A. Data Models & Audit Extensions
1. **`Notification`** ([models/Notification.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/Notification.js))
   - Persistent in-app notification inbox schema with `recipient`, `type` (`NOTIFICATION_TYPES`), `title`, `message`, `link`, `relatedEntity`, `relatedId`, `readAt`, `deliveryChannels: { inApp, emailStatus }` (defaults `'not_configured'`), and compound index `{ recipient: 1, readAt: 1, createdAt: -1 }`.
2. **`EvaluationAppeal`** ([models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js))
   - Immutable appeal case model tracking `cycle`, `evaluationAssignment`, `appellant`, `reason`, `disputedComponentKeys`, `supportingEvidenceIds`, frozen `originalCompositeScore` & `originalPerformanceBand`, `status` (`['submitted', 'under_review', 'upheld', 'denied']`), `resolvedBy`, `resolutionNotes`, `adjustedCompositeScore`, `adjustedPerformanceBand`, `resolvedAt`, and `lockVersion` (`optimisticConcurrency: true`).
   - Enforces physical-delete protection via Mongoose `pre(['findOneAndDelete', 'deleteOne', 'deleteMany'])` hook and unique partial active index `{ evaluationAssignment: 1, appellant: 1, isActive: 1 }`.
3. **`EvaluationEvidence` Extensions** ([models/EvaluationEvidence.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js))
   - Added malware scan metadata fields (`scanStatus`: `['pending', 'clean', 'quarantined', 'bypassed_dev']`, `scanEngine`, `scannedAt`) and soft-archive tracking (`deletedBy`, `deletedAt`) while preserving existing physical-delete immutability hooks.
4. **`AuditLog` Target Entities** ([models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js#L84-L99))
   - Extended `targetEntity` enum to include `'EvaluationAppeal'` and `'Notification'` (`12` total supported entities).

### B. Centralized Execution Workflow Service (`lib/evaluation/workflowService.js`)
Implemented atomic/lock-guarded server workflow execution across [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js):
- `executeComponentSubmit`: Re-computes criterion & component scores strictly on the server, locks approved custom goals upon component submission, enforces component completeness (`incomplete_submission` checks) and Separation of Duties, blocks duplicate submissions (`409`), transitions assignment status to `ready_for_review` when all required components are submitted, notifies next approvers, and records immutable audit entries.
- `executeReviewComponent`: Supports `approve` or `request_revision` decisions on submitted components with SoD blocking evaluator/evaluatee review and creating superseded replacement revisions safely.
- `executeApproveStep`: Executes sequential multi-step approval strictly matching step `stepOrder`, validates actor delegated/unit/admin authority per `approverRoleKey`, blocks self-approval (`evaluatee` and component `evaluator`) even for `admin` (`403`), and rejects unconfigured chains cleanly with `422` without inventing ASTU levels.
- `executeFinalizeAssignment`: Computes authoritative weighted composite score from the cycle template config snapshot via `computeCompositeScore`, respects `DEC-07` (`performanceBand: null` when institutional grading bands are unconfigured), locks assignment against subsequent edits, notifies employee & supervisors, and logs audit history.
- `executeOverrideAssignment`: Restricted authorized score/decision override requiring mandatory non-empty `reason`, preserving original snapshot history without silent erasure, notifying affected actors, and recording immutable audit logs.
- `executeAcknowledgeAssignment`: Employee sign-off transition after `finalized` / `released`, recording acknowledgment timestamp, optional comment, notification, and audit event.
- `executeSubmitAppeal` & `executeResolveAppeal`: Conditional appeal initiation & adjudication enforcing `DEC-09` (`422` block when `appealEnabled` / cycle appeal rules remain disabled/unconfigured) and `hr_admin` authorization (`upheld` / `denied`), creating immutable `EvaluationAppeal` records alongside preserved original composite snapshots.

### C. Private Evidence Storage & Malware Hook (`lib/storage/evidenceStorage.js`)
Implemented provider-neutral storage contract in [lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js):
- `validateEvidenceBuffer`: Validates file presence, `MAX_EVIDENCE_BYTES` (`5MB`), `ALLOWED_EVIDENCE_MIME_MAP` (`PDF`, `JPEG`, `PNG`, `WEBP`), magic-byte signature verification (`detectEvidenceExtension`), and SHA-256 hashing.
- `runMalwareScanHook`: Explicit scanning interface hook returning `{ scanStatus: 'bypassed_dev', scanEngine: 'unconfigured_dev_stub', scannedAt }` by default in local development so missing antivirus infrastructure (`ACT-02`) is never disguised as operational virus protection.
- `LocalPrivateStorageAdapter`: Stores files under `EVIDENCE_LOCAL_DIR` or repo-root `storage/uploads/evidence` (ignored via `.gitignore`, strictly outside `public/`) using UUID storage keys and path-traversal guards (`resolveSafeLocalPath`). Throws explicitly if `EVIDENCE_STORAGE_PROVIDER === 'object_storage'` (`ACT-02` pending).

### D. Persistent Notification Dispatcher (`lib/notifications/dispatcher.js`)
Implemented `createNotification` and `dispatchNotifications` in [lib/notifications/dispatcher.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/notifications/dispatcher.js) with honest `emailStatus: 'not_configured'` channel defaults until SMTP/relay provisioning.

### E. API Routes Implemented
- Evaluation Component Submission & Review:
  - [app/api/evaluations/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/submit/route.js)
  - [app/api/evaluations/[id]/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/submit/route.js)
  - [app/api/evaluations/[id]/review/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/%5Bid%5D/review/route.js)
- Assignment Approval, Finalization, Override, Acknowledgment & Appeals:
  - [app/api/evaluation-assignments/[id]/approve-step/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/approve-step/route.js)
  - [app/api/evaluation-assignments/[id]/finalize/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/finalize/route.js)
  - [app/api/evaluation-assignments/[id]/override/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/override/route.js)
  - [app/api/evaluation-assignments/[id]/acknowledge/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/acknowledge/route.js)
  - [app/api/evaluation-assignments/[id]/appeal/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/appeal/route.js)
  - [app/api/evaluation-assignments/[id]/resolve-appeal/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/resolve-appeal/route.js)
- Private Evidence Upload, Streaming & Soft-Archive:
  - [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js) (`GET` scoped list, `POST` validated upload + compensating file delete on DB failure)
  - [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js) (`GET` private streaming w/ `X-Content-Type-Options: nosniff`, `DELETE` soft-archive blocked `409` post-submit/finalize)
- Persistent Notifications:
  - [app/api/notifications/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/notifications/route.js)
  - [app/api/notifications/[id]/read/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/notifications/%5Bid%5D/read/route.js) (`403` ownership check + `'all'` mark-read)
- Audit Log Filtering Repair:
  - [app/api/admin/audit-logs/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/audit-logs/route.js#L31-L48) (`targetEntity` filter whitelist updated to support all Phase 04 entities)

### F. Evaluation UI Workspaces & Components
- Created [components/evaluations/EvidenceAttachmentPanel.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/evaluations/EvidenceAttachmentPanel.jsx) & [components/evaluations/AssignmentWorkflowActions.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/evaluations/AssignmentWorkflowActions.jsx).
- Created [app/evaluations/inbox/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/evaluations/inbox/page.jsx) & [app/evaluations/review/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/evaluations/review/page.jsx).
- Updated [components/evaluations/EvaluationsShell.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/evaluations/EvaluationsShell.jsx) (Action Inbox link with unread badge + Review Queue nav), [app/evaluations/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/evaluations/page.jsx), [app/admin/audit-logs/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/audit-logs/page.jsx#L91-L102), and [app/evaluations/assignments/[id]/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/evaluations/assignments/%5Bid%5D/page.jsx).
- **UI Defect Discovered & Resolved During E2E:** In `assignments/[id]/page.jsx`, silent dossier refreshes (`loadDossier({ silent: true })` triggered by child panels like goal approval or evidence upload) previously reset `ratingsByCrit` back to `{}` when no draft existed yet. Added `lastLoadedDraftKeyRef` keyed by `${selectedComp.componentKey}:${existing ? existing.lockVersion : 'none'}` so unsaved rater ratings remain intact across child refreshes.

---

## 3. Legacy Submission Endpoint Caller Assessment (`2.G`)

Source audit across `app/` and `components/` confirmed that active Phase 01–03 UI portals still post directly to legacy `v1` endpoints:
- `/api/self-evaluation/submit`: called by `app/employee/self-evaluation-form/page.jsx`, `app/team-leader/self-evaluationform/page.jsx`, and `components/forms/SelfEvaluationForm.jsx`.
- `/api/peer-evaluation/submit`: called by `app/employee/peer-evaluation/page.jsx`, `app/team-leader/peer-evaluation/page.jsx`, and `components/forms/PeerSelectionTable.jsx`.
- Covered by active regression tests in [tests/security-auth.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/security-auth.test.mjs) and [tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs).

Because Gate 2 Section 2.G authorizes HTTP `410` retirement **only after confirming no active interface or supported workflow depends on the endpoint**, both hardened `v1` routes (`schemaVersion: 1`, `AUD-03` server validation protected) remain active and isolated until legacy portal views are decommissioned after ASTU rollout cutover.

---

## 4. Items Explicitly Excluded / Deferred

- **Phase 04E Scope (NOT Implemented):** Server-side institutional PDF export (`pdfkit` + Noto fonts), CSV/bundle exports, department/university reporting analytics, and Amharic i18n expansion remain on hold pending Gate 3+ owner authorization.
- **Unconfirmed Institutional Policies (`REQ-01`–`REQ-17`):** Approval levels, grading bands (`DEC-07`), appeal rules (`DEC-09`), and cycle weights remain admin-configurable and blank/disabled by default.
- **Production Infrastructure (`ACT-02`):** S3-compatible object storage adapter, real antivirus scanner daemon, and email SMTP delivery remain unprovisioned (`unconfigured` / dev-isolated).
