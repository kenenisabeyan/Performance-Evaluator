# ASTU-EPMS — Workstream 04S Submission Control & Owner Decision Log

**Document ID:** `ASTU-EPMS-WS04S-SUBLOG`  
**Date Prepared:** 2026-12-23  
**Verified Repository `HEAD`:** `0bd40a07c6aaf60d294d98763ea0180adad16e65` (`main`)  
**Approved Application Baseline:** `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Operational Status:** **`SUBMISSION PREPARED — OWNER RESPONSE NOT PROVIDED`**

---

## 1. Formal Submission Control Record (`Unchanged Until Actual Transmission`)

> [!IMPORTANT]
> **External Action Required by Project Team:** No actual institutional delivery channel (email address, ticket system, or signed document repository) or named submitting/receiving individual exists inside the project repository. The project team must confirm the official channel and submit the hashed authorization package below. **Zero communications have been sent.**

| Control Field | Verified Current Value | Governance Notes |
|---|---|---|
| **Submission reference** | **`PENDING`** | Assigned only when transmitted through confirmed institutional channel |
| **Submitting authority** | **`UNCONFIRMED`** | Requires named sender authorized to transmit package to `SH-08` |
| **Receiving authority** | **`SH-08 — Project Owner`** | Individual name remains `UNASSIGNED` until formally confirmed |
| **Submission date** | **`PENDING`** | Recorded solely from timestamped transmission/receipt proof |
| **Delivery channel** | **`PENDING`** | External institutional channel required (email/DMS/signed memo intake) |
| **Package commit baseline** | **`0bd40a07c6aaf60d294d98763ea0180adad16e65`** | Git `main` commit sealing the prepared Workstream 04S submission pack |
| **Receipt evidence** | **`PENDING`** | Written acknowledgment / ticket receipt / signed return required |
| **Owner response** | **`PENDING`** (`NOT PROVIDED`) | Evaluated strictly via [workstream_04s_owner_response_verification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md) |

### Submission Artifact Integrity Manifest (`SHA-256` at Commit `0bd40a0`)

| File | Verified `SHA-256` Digest (`0bd40a0`) | Role in Submission Pack |
|---|---|---|
| [workstream_04s_owner_authorization_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_authorization_package.md) | `FFD1F887081B2C4DDF47D032BCA5196153896F3E2936EACB96E0C4A08510B063` | Primary decision & authorization instrument submitted to `SH-08` |
| [workstream_04s_institutional_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_institutional_handoff_package.md) | `D8E8DD5341521D2C7970F49524072F202A601630EDB050DE67F96B62B9EDD735` | Companion ICT (`Track B`), DBA (`Track C`), and Engineering (`Track E`) execution specs |
| [workstream_04s_execution_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_execution_report.md) | `FC24CAC2F0D826E6E0AE3DAF1F1D853F8740EFDAE74F07B7754A07057E9527F1` | Readiness summary at `0bd40a0` |
| [workstream_04s_decision_and_assignment_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_decision_and_assignment_register.md) | `616D25D99EF2B584CEB827E0E89FD46C002FCAD22BC693370981A458F79A2DD2` *(`6e2addf` reconciled)* | Active 25-blocker register (`SBR-E4` reconciled; `0bd40a0` base was `0193E72D...95E`) |

---

## 2. Owner Decision Management (`NOT PROVIDED` Until Signed Written Response)

### A. Staging Authorization Decision (`AUTH-04S-01` / `SBR-A1`)

| Required Decision Dimension | Current Owner Response | Mandatory Requirements for Closure |
|---|---|---|
| **Overall Decision Classification** | **`NOT PROVIDED`** | Must resolve explicitly to `APPROVED`, `APPROVED WITH CONDITIONS`, `REJECTED`, or `RETURNED FOR AMENDMENT` |
| **Authorized Scope** | `NOT PROVIDED` | Explicit permission to provision isolated staging (`SBR-B1`–`B9`, `SBR-C1`–`C4`) & run Workstream 04 Stages B–F against commit `6696093` |
| **Synthetic-Only Data Boundary** | `NOT PROVIDED` | Written mandate restricting staging to synthetic non-PII users, org units, evidence, and test mailboxes |
| **Approved Institutional Environments** | `NOT PROVIDED` | Explicit designation of staging VPC/host/cluster scope only |
| **Permitted Database & Infrastructure Access** | `NOT PROVIDED` | Isolated staging MongoDB `7.0/8.0+` RS + private S3/AV/Redis REST/SMTP only; additive `createIndex()` per `69`-index inventory (zero blind `syncIndexes()`) |
| **Explicit Production Exclusions** | `NOT PROVIDED` *(Mandatory Baseline Active)* | Production MongoDB Atlas (`DEC-02` / `SBR-C5`), production PII, production deployment, `G-13` institutional pilot, and `DEC-08` student evaluation remain strictly prohibited |
| **Security & Rollback Authority** | `NOT PROVIDED` | Written ratification of halt/revoke/preserve-logs escalation authority across `SH-07` & `SH-08` |
| **Named Responsible Leads** | `UNASSIGNED` | Written non-empty confirmation for `SH-08` Owner plus ICT, DBA, SecOps, and Engineering leads |
| **Limitations or Expiry Conditions** | `NOT PROVIDED` | Any Owner time window, synthetic data purge cadence, or budget/infra conditions |

### B. Engineering Dispositions (`WS04-003`, `WS04-004`, `WS04-005` — Do Not Pre-Select)

| Defect / Blocker ID | Summary & Unresolved Choice | Available Owner Options | Current Decision |
|---|---|---|---|
| **`WS04-003`** (`SBR-E1`, High) | `lib/upload.js` writes profile photos (`<=2MB`) to local `public/uploads/profiles` | **Option A:** ICT mounts shared persistent POSIX volume (`SBR-B5`) — zero code change.<br>**Option B:** Authorize separate scoped PR migrating avatar storage to `S3ObjectStorageAdapter`.<br>**Option C:** Explicit staging deferral/acceptance. | **`NOT PROVIDED`** |
| **`WS04-004`** (`SBR-E2`, Medium) | `/api/auth/register` & `/api/auth/change-password` still use in-memory `checkRateLimit` | **Option A:** Formal Owner waiver for isolated single/sticky staging verification.<br>**Option B:** Authorize separate scoped PR switching both routes to `checkDistributedRateLimit`. | **`NOT PROVIDED`** |
| **`WS04-005`** (`SBR-E3`, Low) | `validateAndParseS3Endpoint()` calls `decodeURIComponent()` without catching invalid `%` sequences | **Option A:** Enforce preflight `S3_ENDPOINT` validation without code changes.<br>**Option B:** Include bounded `try/catch` inside an Owner-authorized maintenance PR. | **`NOT PROVIDED`** |

### C. Institutional Assignment Confirmation Register (`SBR-A2`)

| Functional Responsibility | Governance Office | Confirmed Individual | Acceptance Recorded? | Target Date | Status |
|---|---|---|---|---|---|
| **Project Owner / Final Authority** | `SH-08` | **`UNASSIGNED`** | `No` | `NOT AGREED` | `NOT PROVIDED` |
| **ICT Infrastructure Lead** | `SH-07` | **`UNASSIGNED`** | `No` | `NOT AGREED` | `NOT PROVIDED` |
| **DBA / Database Operations Lead** | `SH-07` | **`UNASSIGNED`** | `No` | `NOT AGREED` | `NOT PROVIDED` |
| **Security Operations (SecOps) Lead** | `SH-07` / `SH-08` | **`UNASSIGNED`** | `No` | `NOT AGREED` | `NOT PROVIDED` |
| **Application Engineering Lead** | `SH-08` | **`UNASSIGNED`** | `No` | `NOT AGREED` | `NOT PROVIDED` |

---

## 3. Independent Decision & Lead Response Tracking (`Workstream 05A`)

Allowed tracking states per item: `NOT SUBMITTED` | `SUBMITTED` | `RESPONSE RECEIVED` | `VERIFIED` | `APPROVED` | `REJECTED` | `NEEDS CLARIFICATION`

| Decision / Appointment Item | Current Lifecycle State | Responsible Authority | Target Evidence Required Before Advancement |
|---|---|---|---|
| **Decision A — Synthetic Staging Authz (`SBR-A1`)** | **`NOT SUBMITTED`** | `SH-08` Project Owner (`UNASSIGNED`) | Confirmed transmission receipt + signed Decision Sheet `Decision A` |
| **Decision B — Scope, Limits & Rollback (`SBR-A1`)** | **`NOT SUBMITTED`** | `SH-08` Project Owner (`UNASSIGNED`) | Signed boundaries, synthetic-only clause, exclusions, & rollback authority |
| **Decision C — `WS04-003`/`008` (`MediaAsset` vs POSIX)** | **`NOT SUBMITTED`** | `SH-08` Owner + ICT (`UNASSIGNED`) | Signed `Decision C` option incl. WS04T.4 RS CAS / rollback conditions |
| **Decision D — `WS04-004` (Redis Limiter Scope)** | **`NOT SUBMITTED`** | `SH-08` Owner + Eng (`UNASSIGNED`) | Signed `Decision D` option incl. `lua_eval`/`v7` probe & fail-closed reqs |
| **Decision E — `WS04-005` (S3 Endpoint Grammar)** | **`NOT SUBMITTED`** | `SH-08` Owner + Eng (`UNASSIGNED`) | Signed `Decision E` option (`pre-URL` check + sanitized error PR vs preflight) |
| **Decision F1 — Named Engineering Lead (`SBR-A2`)** | **`NOT SUBMITTED`** | `SH-08` (`UNASSIGNED`) | Written name + role acceptance |
| **Decision F2 — Named Campus ICT Lead (`SBR-A2`)** | **`NOT SUBMITTED`** | `SH-07` / `SH-08` (`UNASSIGNED`) | Written name + role acceptance |
| **Decision F3 — Named DBA Lead (`SBR-A2`)** | **`NOT SUBMITTED`** | `SH-07` (`UNASSIGNED`) | Written name + role acceptance |
| **Decision F4 — Named SecOps Lead (`SBR-A2`)** | **`NOT SUBMITTED`** | `SH-07` / `SH-08` (`UNASSIGNED`) | Written name + role acceptance |

---

## 4. Staging Execution Boundary (`Workstream 04T` Strictly Held)

Even after a verified `APPROVED` Owner response arrives, **staging provisioning does NOT auto-start**. Each operational step below remains a gated Workstream 04T activity requiring verified Owner authorization, confirmed named leads, and prerequisite evidence:
- Creating/modifying staging compute, VPC, S3, AV, Redis REST, SMTP, proxy, or monitoring resources;
- Generating or injecting staging secrets/credentials;
- Connecting to staging MongoDB, deploying additive database indexes, or executing backup/restore drills;
- Deploying application code or running `IAT-01`–`IAT-10` / integration tests.

Production Atlas (`DEC-02` / `SBR-C5`), production PII, production deployment, and institutional pilot launch (`G-13` / `DEC-08`) remain **excluded** unless separately authorized.
