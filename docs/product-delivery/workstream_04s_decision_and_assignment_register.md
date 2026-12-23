# ASTU-EPMS — Institutional Decision, Assignment & 25-Blocker Status Register

**Document ID:** `ASTU-EPMS-WS04S-REGISTER`  
**Date Updated:** 2026-12-23  
**Baseline:** `main` (`0bd40a0`) | App Code Baseline: `6696093`  
**Submission & Verification Links:** [workstream_04s_submission_and_decision_log.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_and_decision_log.md) | [workstream_04s_owner_response_verification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md)  
**Lifecycle Status Rule:** Preparing documents transitions tracking **only** to `Prepared`. No item may be marked `Submitted`, `Formally authorized`, `Assigned`, `Provisioned`, `Executed`, or `Independently verified` without verifiable physical evidence. Unknown individuals stay `UNASSIGNED`; unconfirmed dates stay `NOT AGREED`.

---

## 1. Institutional Decision & Ownership Assignment Register

| Decision / Role Ref | Authorization / Assignment Requested | Decision State (`Granted / Rejected`) | Institutional Office | Confirmed Responsible Individual | Assignment Acceptance | Required Closure Evidence | Actual Completion Status | Target Date | Outstanding Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| **`AUTH-04S-01`** (`SBR-A1`) | Written Staging Deployment Authorization (synthetic-only; zero Atlas/PII/prod/pilot) | **`NOT PROVIDED`** *(Submission `PENDING`)* | Project Owner (`SH-08`) | `UNASSIGNED` | `PENDING` | Signed [workstream_04s_owner_authorization_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_authorization_package.md) + receipt (`0 / 6` checks pass) | `Prepared` (`0%` Executed) | `NOT AGREED` | Channel/receipt + Owner signature |
| **`ASSIGN-04S-ICT`** (`SBR-A2`, Track B) | Confirm Campus ICT Infrastructure, Network & SecOps Lead(s) | **`NOT PROVIDED`** *(Pending Assignment)* | ICT Directorate / SecOps (`SH-07`) | `UNASSIGNED` | `PENDING` | Written lead designation & acceptance | `Prepared` (`0%` Assigned) | `NOT AGREED` | `AUTH-04S-01` + ICT Directorate confirmation |
| **`ASSIGN-04S-DBA`** (`SBR-A2`, Track C) | Confirm Staging Database Administrator | **`NOT PROVIDED`** *(Pending Assignment)* | ICT / DBA (`SH-07`) | `UNASSIGNED` | `PENDING` | Written DBA lead confirmation & acceptance | `Prepared` (`0%` Assigned) | `NOT AGREED` | `AUTH-04S-01` + DBA Office confirmation |
| **`ASSIGN-04S-ENG`** (`SBR-A2`, Track E) | Confirm Application Engineering Lead & Track E Triage (`WS04-003`–`005`) | **`NOT PROVIDED`** *(Pending Decision & Assignment)* | Application Engineering (`SH-08`) | `UNASSIGNED` | `PENDING` | Signed Owner triage (`WS04-003`–`005`) + named lead | `Prepared` (`0%` Assigned) | `NOT AGREED` | `AUTH-04S-01` Owner triage selections |
| **`AUTH-DEC02-PROD`** (`SBR-C5`) | Separate Production Atlas `DEC-02` Read-Only Inspection Authorization | **`BLOCKED — SEPARATE PROD GATE`** | Project Owner (`SH-08`) + DBA (`SH-07`) | `UNASSIGNED` | `PENDING` | Separate signed `DEC-02` authorization + `:27017` allowlist proof | `Blocked` *(Separate from Staging)* | `NOT AGREED` | Network allowlist + separate prod Owner sign-off |
| **`AUTH-HR-01..17`** (`SBR-D1`–`D4`) | Official ASTU HR Policies (`REQ-01`–`REQ-17`) & `DEC-08` Lock Confirmation | **`PENDING INSTITUTIONAL RESPONSE`** | ASTU HR (`SH-01`), Acad (`SH-02/03`), QA (`SH-05`), Legal (`SH-06`) | `UNASSIGNED` | `PENDING` | Physically verified `EVD-DOC-01`–`13` + signed `HR-DEC-01`–`17` | `Submitted Prep Complete (WS01)` / `Unresolved` | `NOT AGREED` | Formal ASTU governance consultation *(non-blocking for synthetic staging)* |

---

## 2. Consolidated 25-Blocker Lifecycle Status Register (`SBR-A1` through `SBR-E5`)

**Allowed Lifecycle Stages (Strict Evidence Ladder):**
`Prepared` -> `Submitted` -> `Formally authorized` -> `Assigned` -> `Provisioned` -> `Executed` -> `Independently verified`

*(Notice: Every blocker below preserves its exact Workstream 04R ID and honest pre-submission state. Preparing Workstream 04S documentation moves `Artifact State` to `Prepared`, while operational readiness remains **`NOT AUTHORIZED`** / **`NOT PROVISIONED`** / **`BLOCKED`**.)*

| Blocker ID | Track | Short Summary | Confirmed Owner | Artifact State | Submitted? | Formally Authorized? | Assigned? | Provisioned / Coded? | Executed? | Independently Verified? | Honest Overall Status | Next Required Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **`SBR-A1`** | Track A | Written staging deploy auth & safety boundaries | `UNASSIGNED` (`SH-08`) | `Prepared` | No | No | No | N/A | No | No | **`BLOCKED — AUTHORIZATION`** | Signed `AUTH-04S-01` decision form |
| **`SBR-A2`** | Track A | Named staging leads & synthetic test rules | `UNASSIGNED` (`SH-08`/`07`) | `Prepared` | No | No | No | N/A | No | No | **`BLOCKED — AUTHORIZATION`** | Confirmed non-empty named leads in §1 |
| **`SBR-B1`** | Track B | Isolated staging Node `>=20` host | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | Provisioned host ID + `node -v` |
| **`SBR-B2`** | Track B | Staging HTTPS, TLS 1.2+, `X-Forwarded-For` overwrite | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | Proxy config + `IAT-08`/`IAT-09` logs |
| **`SBR-B3`** | Track B | Staging secrets vault & `.env.staging` | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | Redacted key-presence audit |
| **`SBR-B4`** | Track B | Private S3-compatible staging bucket | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | Private ACL + `IAT-04` live logs |
| **`SBR-B5`** | Track B | Persistent profile-image storage (`RSK-02`) | `UNASSIGNED` (`SH-07`/`08`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | `IAT-04` part (e) restart persistence |
| **`SBR-B6`** | Track B | ClamAV (`3310`) or HTTP AV webhook | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | `IAT-05` clean/`EICAR`/`503` logs |
| **`SBR-B7`** | Track B | Upstash-compatible Redis HTTP REST (`/pipeline`) | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | `IAT-06` `429` & fail-closed logs |
| **`SBR-B8`** | Track B | Staging SMTP relay & synthetic inbox | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | `IAT-07` sanitized SPF/DKIM proof |
| **`SBR-B9`** | Track B | `HEALTH_CHECK_TOKEN`, alerts & ops contacts | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | `IAT-10` logs + synthetic alert proof |
| **`SBR-C1`** | Track C | Isolated staging MongoDB RS & accounts | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT PROVISIONED`** | Staging cluster spec + `db.getUsers()` |
| **`SBR-C2`** | Track C | Staging DB topology verification (`PRIMARY`) | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`NOT VERIFIED`** | Redacted `rs.status()` + `?detail=full` |
| **`SBR-C3`** | Track C | Actual vs `69` declared index inspect & additive build | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`BLOCKED — CONFIGURATION`** | Pre/post `getIndexes()` diff + `IXSCAN` |
| **`SBR-C4`** | Track C | Staging backup capture & isolated restore (`IAT-03`) | `UNASSIGNED` (`SH-07`) | `Prepared` | No | No | No | No | No | No | **`BLOCKED — AUTHORIZATION`** | Snapshot ID + parity counts (`IAT-03`) |
| **`SBR-C5`** | Track C *(Prod)* | Production Atlas `DEC-02` `:27017` audit & restore | `UNASSIGNED` (`SH-07`/`08`) | `Prepared` | No | No | No | N/A | No | No | **`BLOCKED — NETWORK`** | Redacted `inspect-atlas-readonly` + restore |
| **`SBR-D1`** | Track D | ASTU staff categories, cadence, weights, bands | `UNASSIGNED` (`SH-01`..`05`) | `Prepared` *(WS01)* | No | No | No | N/A | No | No | **`PENDING INSTITUTIONAL RESPONSE`** | `EVD-DOC-01`–`04` + signed `HR-DEC-*` |
| **`SBR-D2`** | Track D | Approval chain, anonymity, visibility, appeals | `UNASSIGNED` (`SH-01`/`06`/`07`) | `Prepared` *(WS01)* | No | No | No | N/A | No | No | **`PENDING INSTITUTIONAL RESPONSE`** | `EVD-DOC-06`–`09` + signed `HR-DEC-*` |
| **`SBR-D3`** | Track D | Letterhead, reminders, retention & stats cutoff | `UNASSIGNED` (`SH-01`/`05`/`06`) | `Prepared` *(WS01)* | No | No | No | N/A | No | No | **`PENDING INSTITUTIONAL RESPONSE`** | `EVD-DOC-10`–`13` + signed `HR-DEC-*` |
| **`SBR-D4`** | Track D | Student evaluation policy (`REQ-06`/`DEC-08`) | `UNASSIGNED` (`SH-02`/`05`) | `Prepared` *(WS01)* | No | No | No | N/A | No | No | **`PENDING INSTITUTIONAL RESPONSE`** | Signed `HR-DEC-06` (`DEC-08` kept locked) |
| **`SBR-E1`** | Track E | `WS04-003` (`lib/upload.js` shared vol vs S3 PR) | `UNASSIGNED` (`SH-08`/`07`) | `Prepared` | No | No | No | No | No | No | **`OPEN — DESIGN CHOICE`** | Owner decision + `IAT-04` part (e) pass |
| **`SBR-E2`** | Track E | `WS04-004` (`/register` & `/change-password` rate limit) | `UNASSIGNED` (`SH-08`) | `Prepared` | No | No | No | No | No | No | **`OPEN — TRIAGE REQUIRED`** | Owner waiver OR approved PR + tests |
| **`SBR-E3`** | Track E | `WS04-005` (`validateAndParseS3Endpoint` `%` catch) | `UNASSIGNED` (`SH-08`) | `Prepared` | No | No | No | No | No | No | **`OPEN — LOW CAVEAT`** | `S3_ENDPOINT` check OR approved PR + test |
| **`SBR-E4`** | Track E | `WS04-006` (`DBA-11` `62` -> `69` index doc alignment) | `UNASSIGNED` (`SH-08`) | `Prepared` | No | N/A *(Doc Only)* | No | `Verified (Doc Edited)` | N/A | Yes *(Schema/Doc Verify)* | **`VERIFIED (DOC RECONCILED)`** | Re-count when `MediaAsset` PR lands |
| **`SBR-E5`** | Track E | `WS04-007` (`next-auth` peer & `select.jsx` warning) | `UNASSIGNED` (`SH-08`) | `Prepared` | No | No | No | N/A *(Caveat)* | No | No | **`OPEN — PRESERVED CAVEAT`** | Staging build `npm audit --omit=dev` = `0` |
