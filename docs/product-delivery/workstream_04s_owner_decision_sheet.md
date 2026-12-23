# ASTU-EPMS — Formal Project Owner (`SH-08`) Decision Sheet

**Document ID:** `ASTU-EPMS-WS04S-DECISION-SHEET`  
**Date Prepared:** 2026-12-23  
**Git Baseline:** `main` HEAD `0682fd747a6b9a9618481e949098913109914989` | Frozen App Baseline: `6696093`  
**Response State:** **`NOT PROVIDED — ALL FIELDS LEFT BLANK FOR ACTUAL OWNER DETERMINATION`**

> [!NOTE]
> Please record an explicit choice for **Decisions A through F** below, complete the Sign-Off block, and return via the confirmed institutional delivery channel. Zero options are pre-selected.

---

## Decision A — Isolated Synthetic-Data Staging Authorization (`AUTH-04S-01` / `SBR-A1`)

**Question:** Is isolated, synthetic-data staging infrastructure provisioning (`Track B` & `Track C` staging) and integration verification (Workstream 04 Stages B–F against frozen code `6696093`) authorized?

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

## Decision C — Engineering Disposition: `WS04-003` (`SBR-E1`, High)

**Topic:** Profile image persistence ([lib/upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js) writes avatars `<=2MB` locally to `public/uploads/profiles`).

- `[ ] Approve` — **Specify selected option:** `[ ] Option 1: Require ICT shared persistent POSIX mount (SBR-B5, zero code PR)` OR `[ ] Option 2: Authorize scoped PR migrating avatars to S3ObjectStorageAdapter`
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-003`):**
> `______________________________________________________________________`

---

## Decision D — Engineering Disposition: `WS04-004` (`SBR-E2`, Medium)

**Topic:** `/api/auth/register` and `/api/auth/change-password` currently use single-node in-memory `checkRateLimit` instead of distributed Redis REST `checkDistributedRateLimit`.

- `[ ] Approve` — **Specify selected option:** `[ ] Option 1: Accept in-memory behavior for isolated staging verification` OR `[ ] Option 2: Authorize scoped PR migrating both routes to checkDistributedRateLimit`
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-004`):**
> `______________________________________________________________________`

---

## Decision E — Engineering Disposition: `WS04-005` (`SBR-E3`, Low)

**Topic:** `validateAndParseS3Endpoint()` ([lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js)) calls `decodeURIComponent()` without catching malformed `%` sequences in operator-supplied `S3_ENDPOINT`.

- `[ ] Approve` — **Specify selected option:** `[ ] Option 1: Enforce syntax validation in staging preflight (no code change)` OR `[ ] Option 2: Include bounded try/catch inside an authorized maintenance PR`
- `[ ] Approve with conditions`
- `[ ] Reject`
- `[ ] Return for amendment`

**Owner Directive (`WS04-005`):**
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
