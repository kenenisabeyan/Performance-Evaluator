# ASTU-EPMS — Formal Project Owner (`SH-08`) Decision Sheet

**Document ID:** `ASTU-EPMS-WS04S-DECISION-SHEET`  
**Date Prepared:** 2026-12-30 *(Updated from `2026-12-23` baseline)*  
**Git Baseline:** `main` HEAD `e48f1fa201cfd2915d5e63dca735685d48ce3949` | Release Candidate: `9448e45470c0` (`astu-epms-v0.1.0-9448e45470c0.tar.gz`) | Remote CI Run: `52841704422` *(Historical Phase 04E baseline: `6696093`)*  
**Response State:** **`NOT PROVIDED — ALL FIELDS LEFT BLANK FOR ACTUAL OWNER DETERMINATION`**

> [!NOTE]
> Please record an explicit choice for **Decisions A through F** below, complete the Sign-Off block, and return via the confirmed institutional delivery channel. Zero options are pre-selected.

---

## Decision A — Isolated Synthetic-Data Staging Authorization (`AUTH-04S-01` / `SBR-A1`)

**Question:** Is isolated, synthetic-data staging infrastructure provisioning (`Track B` & `Track C` staging) and integration verification against the verified release baseline (`e48f1fa` / bundle `astu-epms-v0.1.0-9448e45470c0.tar.gz`, Remote CI Run `52841704422`) authorized?

- `[ ] Approve`
- `[ ] Approve with conditions` *(Record conditions under Decision B)*
- `[ ] Reject`
- `[ ] Return for amendment` *(Record requested amendments below)*

**Owner Notes / Conditions / Requested Amendments:**
> `______________________________________________________________________`

---

## Decision B — Approved Scope, Limitations & Rollback Authority (`SBR-A1`)

**Question:** Confirm the binding scope, exclusions, limitations/expiry, and emergency rollback authority governing any approved staging activity.

- **Approved Environment Scope:** `[ ] Isolated Staging VPC/Host & Staging MongoDB RS Only` *(or specify below)*
- **Mandatory Data Boundary:** `[ ] Synthetic-Only Test Data Confirmed` *(Zero real ASTU PII)*
- **Mandatory Exclusions Confirmed:** `[ ] Zero Prod Atlas (DEC-02/SBR-C5)` | `[ ] Zero Prod Deployment` | `[ ] Zero Pilot Launch (G-13)` | `[ ] Student Eval Disabled (DEC-08)`
- **Authorization Expiry / Review Window:** `NOT AGREED` *(Enter approved date/duration if applicable: `________________`)*
- **Emergency Rollback & Halt Authority:** `[ ] Ratify halt-runtime / revoke-staging-secrets / preserve-logs authority across SH-07 & SH-08` *(or specify changes below)*

**Written Limitations / Rollback Directives:**
> `______________________________________________________________________`

---

## Decision C — Ratification of Implemented `WS04-003` (`SBR-E1`, High)

**Topic:** Profile image lifecycle has been migrated to replica-set transactional `MediaAsset` storage targeting S3-compatible private object storage (`PROFILE_STORAGE_PROVIDER=object_storage`, `profiles/` prefix, optional `MEDIA_POSIX_READ_FALLBACK=true` for dual-read migration compatibility); local ephemeral disk (`local_private`) is blocked by staging/production preflight.

- `[ ] Approve` *(Ratify `WS04-003` S3 `object_storage` implementation for staging)*
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-003`):**
> `______________________________________________________________________`

---

## Decision D — Ratification of Implemented `WS04-004` (`SBR-E2`, Medium)

**Topic:** All authentication rate-limit endpoints (`/register`, `/change-password`, login, `/forgot-password`, `/reset-password`) have been updated to use distributed atomic Redis REST `checkDistributedRateLimit` (`REDIS_ATOMIC_MODE=lua_eval` or verified Redis `>= 7.0` `multi_exec_v7`, `REDIS_STRICT_MODE=true` fail-closed).

- `[ ] Approve` *(Ratify `WS04-004` distributed atomic Redis rate limiting for staging)*
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-004`):**
> `______________________________________________________________________`

---

## Decision E — Ratification of Implemented `WS04-005` & Additive `WS04-006` Schema Indexes (`SBR-E3`)

**Topic:** `validateAndParseS3Endpoint()` ([lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js)) has been hardened with pre-URL raw-path grammar validation rejecting malformed `%` sequences, and additive-only staging schema index deployment covers `75` declared indexes across `15` models (`scripts/ensure-staging-indexes.mjs`, `autoIndex: false`, never `syncIndexes()`).

- `[ ] Approve` *(Ratify `WS04-005` S3 parser hardening & `WS04-006` additive `75`-index rollout for staging)*
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-005` / `WS04-006`):**
> `______________________________________________________________________`

---

## Decision F — Formal Appointment of Responsible Institutional Leads (`SBR-A2`)

**Question:** Confirm named, accountable individuals and assignment acceptance for each execution track (keep `UNASSIGNED` until written confirmation exists):

| Track / Function | Governance Office | Confirmed Full Name & Title | Assignment Accepted? | Target Start / Completion Date | Decision Status |
|---|---|---|---|---|---|
| **Campus ICT Infrastructure** | `SH-07` | `UNASSIGNED` | `[ ] Yes` / `[ ] No` | `NOT AGREED` | `[ ] Approve` `[ ] Approve w/ cond.` `[ ] Reject` `[ ] Amend` |
| **DBA / Database Operations** | `SH-07` | `UNASSIGNED` | `[ ] Yes` / `[ ] No` | `NOT AGREED` | `[ ] Approve` `[ ] Approve w/ cond.` `[ ] Reject` `[ ] Amend` |
| **Security Operations (SecOps)** | `SH-07` / `SH-08` | `UNASSIGNED` | `[ ] Yes` / `[ ] No` | `NOT AGREED` | `[ ] Approve` `[ ] Approve w/ cond.` `[ ] Reject` `[ ] Amend` |
| **Application Engineering** | `SH-08` | `UNASSIGNED` | `[ ] Yes` / `[ ] No` | `NOT AGREED` | `[ ] Approve` `[ ] Approve w/ cond.` `[ ] Reject` `[ ] Amend` |

---

## Formal Sign-Off (`SH-08 — Project Owner`)

- **Confirmed Project Owner Name & Office (`SH-08`):** `UNASSIGNED`
- **Owner Signature / Institutional Verification Ref:** `______________________________`
- **Actual Decision Date:** `NOT AGREED` *(Enter actual date upon signing: `________________`)*
- **Submission Reference Acknowledged:** `PENDING`
