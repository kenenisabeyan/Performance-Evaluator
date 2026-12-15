# Phase 04D — Security, Authorization & Privacy Report (ASTU-EPMS)

**Date:** 2026-12-16  
**Phase:** Phase 04D Stage B — Core Evaluation Execution  
**Security Baseline:** Approved Blueprint v1.1 + Phase 04B Security Route Matrix

---

## 1. Access Control, RBAC & Delegated Organizational Scope

| Control | Implementation Location | Verification Status |
|---|---|---|
| **3-Role Auth Preservation (`DEC-01`)** | [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js), [middleware.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) | **Verified:** Preserves strictly `['admin', 'team-leader', 'employee']`. No new auth roles added. |
| **Separation of Duties on Component Review & Multi-Step Approvals** | [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js) (`executeReviewComponent`, `executeApproveStep`) | **Verified (`403`):** Blocks evaluatee and component evaluator from approving/reviewing their own component or workflow step — **even if the actor holds `admin` privileges**. |
| **Delegated Organizational Scope (`COR-04`)** | [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js), [lib/authz.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authz.js) | **Verified:** Delegated `Department.manager` / `unit_manager` approvers are bounded strictly by frozen `assignment.orgSnapshot` hierarchy (`ancestors`); unrelated departments receive `403`. |
| **Client Score & Weight Tampering Prevention** | [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js) (`executeComponentSubmit`, `executeFinalizeAssignment`) | **Verified (`422`):** Criteria ratings must stay within template scale; all scores and weighted composites compute strictly on the server from immutable cycle/template snapshots. |
| **Optimistic Concurrency & Duplicate Prevention** | [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js), [models/EvaluationAppeal.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationAppeal.js) | **Verified (`409`):** Validates `lockVersion` across assignment/evaluation transitions (`optimisticConcurrency: true`) and enforces single active submission/appeal constraints. |

---

## 2. Private Evidence Storage & Malware Guardrails (`DEC-04`)

| Security Property | Implementation Location | Status & Evidence |
|---|---|---|
| **No Public Predictable URLs** | [lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js) (`LocalPrivateStorageAdapter`) | **Verified:** Stored under `EVIDENCE_LOCAL_DIR` or `.gitignore`d `storage/uploads/evidence/<assignmentId>/<uuid>.<ext>` outside `public/`. |
| **Path Traversal Protection** | `resolveSafeLocalPath` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L107-L117)) | **Verified:** Rejects `..`, leading/absolute paths, and escapes outside private storage root (`400`/`403`). |
| **Authenticated Streaming & MIME Sniffing Prevention** | [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js) | **Verified:** Streams bytes strictly through authenticated server route returning `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment`. |
| **Peer Evidence IDOR / Anonymity Protection** | [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js), [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js) | **Verified (`403`):** Blocks evaluatees from listing or downloading peer-authored evidence when `peerAnonymity !== 'open'`. |
| **Magic-Byte Signature & Size Limits** | `validateEvidenceBuffer` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L61-L79)) | **Verified (`413`/`422`):** Rejects files `> 5MB`, rejects unsupported MIME types, and verifies `%PDF-`, JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), and WEBP (`RIFF...WEBP`) signatures against declared MIME. |
| **Post-Submission Evidence Deletion Lock** | [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js) | **Verified (`409`):** Rejects deletion of evidence linked to submitted/approved evaluations or finalized/archived assignments; otherwise performs metadata soft-archive (`isActive: false`, `deletedBy`, `deletedAt`). |
| **Honest Antivirus Interface Hook** | `runMalwareScanHook` ([lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js#L85-L99)) | **Explicitly Unconfigured:** Stamps `scanStatus: 'bypassed_dev'`, `scanEngine: 'unconfigured_dev_stub'` so no deployment mistakes dev storage for real malware scanning. |

---

## 3. Privacy, Appeals Gating, Notification Isolation & Audit Integrity

1. **Notification IDOR Isolation** ([app/api/notifications/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/notifications/route.js), [app/api/notifications/[id]/read/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/notifications/%5Bid%5D/read/route.js))
   - Queries filter strictly by `{ recipient: actor.id, isActive: true }`.
   - Marking another user's notification read fails with `403`.
2. **Appeals Institutional Policy Gating (`DEC-09`)**
   - `executeSubmitAppeal` inspects `cycle` appeal configuration; returns `422` whenever institutional appeal policies are disabled/unconfigured so no unapproved ASTU appeal deadline or resolution workflow can run silently.
   - `EvaluationAppeal` blocks physical deletion via pre-hooks and preserves `originalCompositeScore` & `originalPerformanceBand` immutably.
3. **Audit Log Filtering Repair (`COR-01`)**
   - [app/api/admin/audit-logs/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/audit-logs/route.js#L31-L48) updated its `ALLOWED_ENTITIES` filter whitelist to allow `EvaluationCycle`, `EvaluationTemplate`, `EvaluationAssignment`, `EvaluationEvidence`, `EvaluationAppeal`, and `Notification`, eliminating silent filter drops.
   - Audit metadata records only IDs, action codes, lock versions, hashes, and safe org context — never credentials or uploaded evidence binary data.

---

## 4. Residual Pre-Production Security Prerequisites (`ACT-02`)

Before any production pilot or launch outside local isolated environments:
1. Replace `LocalPrivateStorageAdapter` with a persistent private S3-compatible `ObjectStorageProvider` (`DEC-04` / `ACT-02`).
2. Integrate and verify a real malware-scanning engine behind `runMalwareScanHook` (`scanStatus: 'clean'` enforcement before download).
3. Enforce network/API rate limiting, TLS termination, CSP/HSTS headers, and external password-recovery controls (`BP-SEC-01`–`BP-SEC-04` Tier 3 Production Deployment requirements).
