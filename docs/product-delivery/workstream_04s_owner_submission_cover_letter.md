# ASTU-EPMS — Formal Submission Cover Letter for Isolated Staging Authorization

*(Institutional Governance Transmittal Draft — No ASTU Letterhead, Official Logo, Signatory, or Approval Implied)*

---

## Transmittal Control Block *(Complete Upon Actual Institutional Submission)*

- **Submission Reference:** `PENDING` *(Assign official tracking ID upon transmission)*
- **Submission Date:** `PENDING`
- **Submitting Authority / Sender:** `UNCONFIRMED` *(Confirmed authorized sender name & office)*
- **Receiving Authority / Recipient:** `SH-08 — Project Owner` *(Named individual: `UNASSIGNED`)*
- **Delivery Channel:** `PENDING` *(Official institutional channel)*
- **Receipt Acknowledgement:** `PENDING`
- **Package Baseline:** Git `main` HEAD `6e2addfaf4e6ad0058a0da4d2d523487167980ed` *(with synced WS05A manifest)* | Approved App Baseline `6696093`

---

**To:** Project Owner (`SH-08`) — ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Subject:** Formal Request for Isolated Synthetic-Data Staging Authorization, Engineering Triage Directives (`WS04-003`–`005`), and Institutional Track Lead Confirmations

---

### 1. Purpose of This Request

This submission requests formal written authorization from the Project Owner (`SH-08`) to begin **isolated staging infrastructure provisioning and integration verification** for ASTU-EPMS. No staging provisioning, secret injection, or deployment has been started; Workstream 04 remains `C — BLOCKED — INFRASTRUCTURE OR AUTHORIZATION NOT READY` pending your written authorization and confirmed team assignments.

### 2. Business & Technical Readiness Summary

- **Closed & Accepted Software Baseline (`6696093`):** Phases 01 through 04E have been formally accepted and closed by the Project Owner following independent verification (`97/97` automated tests passed, `86/86` production Next.js outputs built cleanly, `npm audit --omit=dev` verified `0` vulnerabilities, and Chrome E2E verification passed).
- **Preparation Complete, Infrastructure Unprovisioned:** Workstreams 01 (`A`), 02 (`A`), 03 (`A`), 04R (`A`), and 04S (`B`) have translated application requirements into concrete ICT provisioning specifications, database readiness checklists, and acceptance tests (`IAT-01`–`IAT-10`). However, actual staging servers, storage, scanning, Redis, SMTP, secrets, and replica-set database instances are **NOT PROVISIONED**.

### 3. Strictly Bounded Scope & Explicit Exclusions

If authorized, staging provisioning and testing will operate strictly within the following non-negotiable boundaries:
- **Synthetic-Only Staging Boundary:** Only synthetic test employee accounts, synthetic organizational units, synthetic appraisal fixtures, synthetic evidence files, and test email recipients will be used.
- **Explicit Exclusion of Production MongoDB Atlas (`DEC-02` / `SBR-C5`):** Zero access, queries, migrations, or index operations against production MongoDB Atlas are requested or permitted under this authorization.
- **Explicit Exclusion of Production PII:** Zero real ASTU employee records or production exports may be copied into staging.
- **Explicit Exclusion of Production Deployment:** Zero production DNS, hosting, or secret cutover is authorized.
- **Explicit Exclusion of Institutional Pilot & Student Evaluation (`G-13` / `DEC-08`):** Institutional HR pilot launch remains on hold (`REQ-01`–`REQ-17` pending formal ASTU HR confirmation), and student evaluation remains disabled (`DEC-08`).

### 4. Specific Decisions & Confirmations Requested (`SH-08`)

Using the enclosed **Owner Decision Sheet**, we formally request your written determination on:
1. **Isolated Synthetic-Data Staging Authorization (`Decision A` & `Decision B`):** Explicit approval (or conditions/amendment/rejection) for isolated staging provisioning and Workstream 04 execution, including approved boundaries and incident/rollback authority.
2. **Engineering Triage Directives (`Decisions C, D, E`):** Written selection among documented options for:
   - `WS04-003` (`SBR-E1`): Profile-image storage persistence (`lib/upload.js` shared POSIX volume vs. scoped S3 PR vs. deferral);
   - `WS04-004` (`SBR-E2`): Distributed Redis rate limiting on `/api/auth/register` and `/api/auth/change-password` (staging waiver vs. scoped Redis PR);
   - `WS04-005` (`SBR-E3`): Malformed `%` percent-escape handling in `validateAndParseS3Endpoint()` (preflight syntax validation vs. scoped maintenance PR).
3. **Institutional Track Lead Confirmations (`Decision F`):** Written naming and confirmation of accountable leads for **Campus ICT**, **DBA / Database Operations**, **Security Operations (SecOps)**, and **Application Engineering** (all currently `UNASSIGNED`).

---

### 5. Attached & Referenced Submission Package

1. [workstream_04s_owner_decision_sheet.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_decision_sheet.md) (`SHA-256: 36C6376A...96F5AB`) — Actionable 6-part Owner response form (`Decisions A–F`).
2. [workstream_04s_owner_authorization_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_authorization_package.md) (`SHA-256: FFD1F887...10B063`) — Full authorization scope, exclusions, and escalation charter.
3. [workstream_04s_institutional_handoff_package.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_institutional_handoff_package.md) (`SHA-256: D8E8DD53...EDD735`) — Track B (ICT), Track C (DBA), and Track E (Engineering) execution handoffs.
4. [workstream_04s_submission_and_decision_log.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_and_decision_log.md) (`SHA-256: B520B877...626005`) & [workstream_04s_owner_response_verification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md) (`SHA-256: ACCF38CB...ECDC5D`) — Submission control, response lifecycle tracker, and 6-point verification gate.
5. [workstream_04s_decision_and_assignment_register.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_decision_and_assignment_register.md) (`SHA-256: 616D25D9...9A2DD2`) — 25-blocker lifecycle tracker (`SBR-A1`–`SBR-E5`, `WS04-006` reconciled).
6. [workstream_04s_submission_delivery_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_delivery_checklist.md) — Operational delivery, follow-up, and team handoff checklist.
