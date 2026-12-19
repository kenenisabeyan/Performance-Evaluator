# ASTU-EPMS — Product Delivery and Real-World Launch Master Plan

**Document ID:** `ASTU-EPMS-PD-01`  
**Version:** `v1.1`  
**Date:** 2026-12-19 (Updated from 2026-12-17 baseline)  
**Approved Engineering Baseline:** Master Enterprise System Engineering Blueprint `v1.1` ([docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/))  
**Technical Implementation Baseline:** Phases 01–04E (**`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** at commit `6696093`)  
**Governance Consultation Baseline:** ASTU HR Policy & Stakeholder Validation Package ([docs/hr-policy-validation/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/))  
**Release Authority Scope:** **Production Launch & Atlas Modification remain `NOT AUTHORIZED` / `BLOCKED`**; **ASTU HR policies (`REQ-01`–`REQ-17`) remain `PENDING ASTU CONFIRMATION`**.

---

## Executive Summary

ASTU-EPMS has crossed the initial prototype stage for identity, employee management, organizational hierarchy, evaluation configuration, scoring calculation, custom goal drafting, and v2 workspace UI—verified by `npm run lint` (`0` errors/warnings), `npm test` (`75/75` across 6 suites on local MongoDB `8.0`), `npm run build` (`75/75` static pages), and `14/14` isolated Chrome browser E2E checks across desktop, tablet, and mobile viewports.

However, **the application is NOT yet a deployable end-to-end production evaluation product.** Three critical product gaps separate the current Phase 04C baseline from institutional adoption:
1. **Unbuilt Core Lifecycle & Evidence Workflows (Governance Hold — Phase 04D):** Raters and reviewers cannot yet perform final component submission (`/submit`), multi-step workflow approvals (`/approve-step`), composite finalization, appeals, private supporting evidence uploads/downloads (`EvidenceStorageProvider`), or action notifications—and legacy self/peer submit forms remain live in parallel.
2. **Unbuilt Analytics, Bilingual Official Transcripts & Operational Hardening (Governance Hold — Phase 04E):** Cycle analytics (`/api/admin/reports` performance stub, `/team-leader/peer-and-self-report` unwired `fetch('')`, `/admin/reports` `alert()` placeholder), official server-side English/Amharic Ge'ez PDF transcripts (`501` block on legacy PDF endpoint), CSV exports, `/api/health`, HTTP CSP/HSTS headers, Redis distributed rate limiting, forgot-password recovery, and persistent shared avatar storage remain unimplemented.
3. **Unresolved External Prerequisites:**
   - **Database Gate (`DEC-02` / `REQ-18` / `ACT-01`):** Production MongoDB Atlas port `27017` times out (`ETIMEDOUT`) and backup restoration remains unverified.
   - **Institutional Policy Gate (`REQ-01`–`REQ-17` / `ACT-04`):** Zero ASTU HR classifications, component weights, grading bands, approval hierarchies, peer thresholds, appeal deadlines, or transcript letterheads have been formally confirmed.
   - **Infrastructure Gate (`ACT-02` / `ACT-03`):** Private S3-compatible object storage + malware scanner, Redis cache, ASTU ICT SMTP relay, and `pdfkit` / Noto fonts are unprovisioned.

**Strategic Verdict:** **`CONDITIONALLY READY — EXTERNAL PREREQUISITES REQUIRED`**

**Next Concrete Product-Delivery Action (Zero Further Abstract Planning):**
Execute two parallel unblocking tracks immediately without modifying application code:
1. **ASTU Stakeholder Consultation + ICT Access Check:** Transmit [astU_hr_policy_validation_questionnaire.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md) & [hr_policy_evidence_and_document_checklist.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_evidence_and_document_checklist.md) to ASTU HR / Leadership (`REQ-01`–`REQ-17`), and task ASTU ICT/DBA to restore Atlas port `27017` reachability + run the isolated backup restore test (`ACT-01` / `DEC-02`) while confirming target private object storage (`ACT-02`).
2. **Owner Gate 2 Decision (`Phase 04D`):** Because Phase 04D's policy-agnostic evaluation workflow and evidence storage adapter interface do not depend on fixed ASTU policy weights (`COR-BP-04`), issue **formal Owner Gate 2 authorization + `ACT-02` storage adapter contract** so engineering can immediately implement, test, and browser-verify Phase 04D (`/submit`, `/approve-step`, `/finalize`, `/appeal`, private `EvidenceStorageProvider`, persistent `Notification` inbox, `audit-logs L32` fix, and safe legacy `410` retirement) in parallel with HR consultations.

---

## 1. Current Product Status & Evidence-Based Capability Audit

Every assessment below reflects direct source-code inspection and verified test/build/E2E logs recorded in [phase03_final_verification_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase03_final_verification_report.md), [phase04b_final_verification_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04b_final_verification_report.md), and [phase04c_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04c_final_readiness_report.md).

| # | Product Capability | Classification | Observed Implementation & Evidence | Concrete Remaining Gaps / Blockers |
|---|---|---|---|---|
| 1 | **Employee Management** | `IMPLEMENTED AND VERIFIED` *(Core)* / `BLOCKED BY ASTU POLICY` *(Official HR taxonomy)* | `POST /api/new-user`, `GET/PATCH /api/admin/employees/**`, `POST /api/admin/users/[id]/approve`, separation lockout (`terminated`/`retired` -> `isActive: false` + `tokenVersion++`); verified in `phase03-employee-org.test.mjs` (`22/22`) and Chrome E2E. | Official ASTU employee classifications (`REQ-01`, `BR-08`) remain unconfirmed; profile photos stored on local disk (`RSK-02`, see #5/#21). |
| 2 | **Authentication & Authorization** | `PARTIALLY IMPLEMENTED` | Credentials + JWT NextAuth (`lib/authOptions.js`), single `bcryptjs` hash (`User.js`), `tokenVersion` revocation, `/register` pending lock (`403` role escalation block), `middleware.js` + `lib/authz.js` (`3` roles + delegated org scope); `security-auth.test.mjs` (`15/15`). | `app/auth/forgot-password/page.jsx` (`L24-25`) is a `setTimeout` UI stub with no backend endpoint; `/api/auth/[...nextauth]` login lacks rate limiting; `lib/rateLimit.js` is in-memory only. |
| 3 | **Organizational Hierarchy** | `IMPLEMENTED AND VERIFIED` | `Department` materialized `ancestors[]`, circular cycle & invalid `effectiveTo` pre-hooks (`Department.js`), `assertHierarchyDepartmentScope` & `orgSnapshot` subtree checks (`lib/authz.js`); `phase02` (`18/18`), `phase03` (`22/22`), Chrome E2E. | Requires live ASTU org structure import/entry for institutional pilot (`EVD-DOC-06`). |
| 4 | **Departments & Teams** | `IMPLEMENTED AND VERIFIED` | `admin/departments/**`, `admin/teams/**`, `team/members/**`, same-department team validation & member deduplication (`Team.js`), `/evaluations/manage` link repaired (`phase04c` Chrome E2E). | Legacy `/api/admin/reports?type=departments` relies on `Department.employees.length` array cache rather than live user/assignment counts (`FR-ORG-05`). |
| 5 | **Employee Profiles & Employment History** | `IMPLEMENTED AND VERIFIED` *(History & DB)* / `BLOCKED BY INFRASTRUCTURE` *(Prod avatar persistence)* | `EmploymentAssignment` immutable history closing `isCurrent: false` (`lib/assignments.js`), `PUT /api/employee/profile` (`DEF-06` populated unit/team refs), magic-byte PNG/JPG/WEBP upload validation (`lib/upload.js`, `<= 2MB`) + authenticated streaming (`/api/uploads/profiles/[filename]`). | `lib/upload.js` writes to ephemeral local `public/uploads/profiles` disk (`L70-75`), which is lost on container restart / multi-instance deploy until persistent shared storage (`INT-05` / `DR-12` / `RSK-02`) is connected. |
| 6 | **Evaluation Templates** | `IMPLEMENTED AND VERIFIED` *(Engine/UI)* / `BLOCKED BY ASTU POLICY` *(Institutional content)* | `/api/evaluation-templates/**` (`POST`, `PATCH`, `publish`, `clone`), `/evaluations/admin/templates`, strict weight-sum (`100%`) & published immutability (`409`), configurable normalization (`DEC-06`), `performanceBands: []` safe empty default (`DEC-07`); `phase04b` & Chrome E2E. | Official ASTU criteria catalogs, weights (`REQ-03`), rating scales/normalization/grading bands (`REQ-04`), and custom goals (`REQ-05`) await HR confirmation (`ACT-04`). |
| 7 | **Evaluation Cycles** | `IMPLEMENTED AND VERIFIED` *(Engine/UI)* / `BLOCKED BY ASTU POLICY` *(Institutional rules)* | `/api/evaluation-cycles/**` (`POST`, `PATCH`, `launch` w/ `dryRun`, `transition`), `/evaluations/admin/cycles/**`, `422` guards preventing unconfigured student eval (`DEC-08`), appeals (`DEC-09`), or missing bands/approval chains; Chrome E2E (`headers=1`, silent refresh). | Official institutional schedules (`REQ-02`), mid-cycle transfer/leave eligibility (`REQ-12`), probation tenure rules (`REQ-13`), approval chains (`REQ-07`), and student eval policy (`REQ-06`) await ASTU sign-off. |
| 8 | **Evaluation Assignments** | `IMPLEMENTED AND VERIFIED` *(Core enrollment & dossier)* / `PARTIALLY IMPLEMENTED` *(Mid-cycle overrides)* | Transactional `orgSnapshot` + `templateSnapshot` freeze, partial unique `{ cycle, evaluatee }` index, all `10` enum statuses in `/api/evaluation-assignments`, scoped dossier UI (`/evaluations/assignments/[id]`), parallel duplicate race tests (`phase04b` #7). | Mid-cycle administrative override route (`/api/evaluation-assignments/[id]/override` for `exempt`, `reassign_supervisor`, `reassign_peer` — `FR-EVL-10`) belongs to unimplemented Phase 04D. |
| 9 | **Self-Evaluation** | `PARTIALLY IMPLEMENTED` | **v2 Workspace:** Draft saving (`POST /api/evaluations/save-draft`) + dossier UI (`schemaVersion: 2`, `scoringEngine`, optimistic concurrency `409`) verified in `phase04b` & Chrome E2E.<br>**Legacy v1:** `POST /api/self-evaluation/submit` math protected (`AUD-03` fixed via `legacySubmission.js`). | Formal **v2 final submission** (`POST /api/evaluations/submit` locking self draft & toggling blind-supervisor visibility — `FR-EVL-08`) is **`NOT AUTHORIZED` / Phase 04D**; legacy submit form (`app/employee/self-evaluation-form/page.jsx`) not yet cut over (`COR-11`). |
| 10 | **Supervisor & Peer Evaluation** | `PARTIALLY IMPLEMENTED` | **v2 Engine & Privacy (`DEC-03`):** Draft saving (`/save-draft`), blind self-draft masking (`blindSupervisorUntilSelfSubmitted: true`), peer identity/timestamp stripping (`lib/evaluation/privacy.js`), `scoringEngine` (`proportional_max`, `zero_anchored_range`, `percentage`, `roundHalfUp`).<br>**Legacy v1:** `peer-evaluation/submit` hardened (`legacySubmission.js`). | Supervisor & peer formal **submission** (`/submit`), peer pairing rules & `minPeersForAggregate` threshold (`REQ-08`), release visibility (`REQ-09`), and legacy cutover (`410`) await Phase 04D & HR sign-off. |
| 11 | **Custom Goals** | `IMPLEMENTED AND VERIFIED` | `PUT /api/evaluation-assignments/[id]/goals` (`save_draft`, `submit_for_approval`, `approve`), `CustomGoalsManager.jsx` (`silent: true` DOM stability), strict SoD (`403` self-approval block for all roles including `admin`), `409` lock post-submission; `phase04b`, `phase04c`, Chrome E2E (`14/14`). | Institutional mandate on whether ASTU permits custom employee KPIs & weight caps (`REQ-05`) awaits HR confirmation. |
| 12 | **Evaluation Submission & Review** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` | Architecture & state machine specified (`Blueprint v1.1` §UC-06, `FR-EVL-08..09`). | `/api/evaluations/submit`, review queue UI (`/evaluations/review`), completeness/required-evidence gates, and `request_revision` (`superseded: true` replacement flow) are held in **Phase 04D (`NOT AUTHORIZED`)**. |
| 13 | **Multi-Step Approval** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY ASTU POLICY` | `EvaluationAssignment.approvalSteps[]` schema exists and legacy `/api/evaluations/[id]/approve` verifies SoD (`phase04b` #5). `approvalChainTemplate` stays empty (`[]`, `422` guarded). | Phase 04D `/api/evaluation-assignments/[id]/approve-step` (`FR-EVL-09`, multi-tier SoD) is **`NOT AUTHORIZED`**, and ASTU's official hierarchy per unit type (`REQ-07`) is **`PENDING ASTU CONFIRMATION`**. |
| 14 | **Finalization & Appeals** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY ASTU POLICY` | Composite score math (`computeCompositeScore`) verified in unit tests (`phase04b-scoring-engine.test.mjs` `9/9`); `appealConfig` locked off (`DEC-09`, `422`); v2 finalized immutability hooks verified (`Evaluation.js`). | `/finalize`, `/acknowledge`, `/appeal`, `/resolve-appeal`, and dedicated `EvaluationAppeal` collection (`DR-09`, `FR-EVL-09`, `FR-EVL-11`) are held in **Phase 04D**; appeal window/authority rules (`REQ-11`) await HR confirmation. |
| 15 | **Evidence Management** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY INFRASTRUCTURE` | `EvaluationEvidence.js` metadata model & physical-delete pre-hooks exist (`DR-11`, `DEC-04`). Zero binary upload/download routes exist. | `EvidenceStorageProvider` (`ObjectStorageAdapter` prod / `LocalPrivateStorageAdapter` dev), `/api/evaluation-evidence/**`, magic-byte/SHA-256 verification, `AV_SCAN_HOOK`, and peer-evidence `403` isolation are held in **Phase 04D** & gated by **`ACT-02`** + `REQ-10`. |
| 16 | **Notifications** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY INFRASTRUCTURE` | `nodemailer` `6.10.1` sits unused in `package.json`. Zero `Notification` schema, inbox API, or UI exists. | Persistent `Notification` collection (`DR-08`), `/api/notifications/**`, inbox UI, async SMTP dispatch (`INT-02`), and reminder schedules (`FR-NTF-01..04`) await **Phase 04D** + `REQ-15` + campus SMTP. |
| 17 | **Reporting & Analytics** | `PARTIALLY IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY ASTU POLICY` | Hardened `GET /api/employee/evaluation-results` (`v1` approved only), `/api/evaluations/legacy` read-only archive, hardened JSON unit checks in `/api/reports/generate-pdf`, and cycle `completionSummary` (`FR-REP-03`). | `/api/admin/reports` `type=performance` returns login counts & placeholder message (`L151-172`); `app/admin/reports/page.jsx` calls `alert()` (`L71`); `app/team-leader/peer-and-self-report/page.jsx` calls `fetch('')` (`L12`); `app/report/page.jsx` is legacy HTML form; v2 analytics (`/summary`, `REP-01..04`) held in **Phase 04E**; `minGroupSizeForStats` (`REQ-17`) pending HR. |
| 18 | **PDF & CSV Generation** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY INFRASTRUCTURE` / `BLOCKED BY ASTU POLICY` | `POST /api/reports/generate-pdf` safely returns HTTP `501` for `format: 'pdf'` (`L38-43`). Client `html2canvas` + `jspdf` in `app/employee/employee-result/page.jsx` has hardcoded weights & fake contact text (`AUD-15`) and fails on Ge'ez script (`DEC-05`). | Server-side `pdfkit` + Noto Sans Ethiopic bilingual transcripts (`REP-06`) & formula-safe CSV exports (`REP-07`) await **Phase 04E (`NOT AUTHORIZED`)**, **`ACT-03` dependency approval**, and **`REQ-14` official transcript specimen**. |
| 19 | **Audit Logs** | `IMPLEMENTED BUT NOT FULLY VERIFIED` *(Core works; Filter Defect on Phase 04 Entities)* | `AuditLog.js` (`43` actions, `10` entities including Phase 04 models, PII-stripping `pre('save')`, update/delete immutability hooks), `recordAudit()`, and `/admin/audit-logs` UI verified (`phase02`, `phase03` #22, Chrome E2E). | **Confirmed Bug (`DR-10` / `FR-ADM-03`):** `app/api/admin/audit-logs/route.js` (`L32`) restricts `targetEntity` query filters to `['User', 'Department', 'Team', 'EmploymentAssignment', 'Evaluation', 'Task']`, returning HTTP `400` when filtering Phase 04 `EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, or `EvaluationEvidence` logs. |
| 20 | **Localization** | `NOT IMPLEMENTED` / `BLOCKED BY ASTU POLICY` | UTF-8 MongoDB BSON works natively; English-only `<html lang="en">` & local `geist-latin.woff2` / `geist-mono-latin.woff2` fonts (`app/layout.js`). | Bilingual Amharic/English PDF requires `Noto Sans Ethiopic` (`Phase 04E` / `ACT-03` / `DEC-05`); UI translations (`L10N-01`), Amharic/Oromo collation search tests (`L10N-02`), and Gregorian vs Ethiopian Calendar policy (`L10N-04`, `REQ-02`, `REQ-14`) await ASTU confirmation. |
| 21 | **Security & Infrastructure** | `PARTIALLY IMPLEMENTED` / `BLOCKED BY INFRASTRUCTURE` | Auth/hashing (`SEC-01`), route authz (`SEC-02`), `privacy.js` (`SEC-04`), immutability (`SEC-05`), `AUD-03` fix (`SEC-06`), avatar magic-bytes (`SEC-07`), `autoIndex: false` + `409 VersionError` (`SEC-08`) active and verified. `poweredByHeader: false` active (`next.config.mjs` `L5`). | Missing CSP/HSTS/`X-Frame-Options` headers (`SEC-09` in `next.config.mjs`); in-memory `Map` rate limiter (`lib/rateLimit.js`) doesn't cover NextAuth login or multi-node deploys (`SEC-10`); `withTransaction` only verified on standalone MongoDB (`RSK-08`), not Atlas replica-set abort rollback; external S3/AV (`ACT-02`) & Redis unprovisioned. |
| 22 | **Deployment & Operational Monitoring** | `NOT IMPLEMENTED` / `BLOCKED BY GOVERNANCE` / `BLOCKED BY INFRASTRUCTURE` | `npm run build` produces clean production Next.js bundle (`75/75` static pages, `autoIndex: false` in prod `lib/mongodb.js` `L25`). `DEC-02` isolation (`{ $ne: 2 }`) active. | **No `/api/health` readiness endpoint (`FR-ADM-04`)**; no CI/CD deployment pipeline; no centralized structured logging/alerting; **MongoDB Atlas connectivity (`ETIMEDOUT` `27017`) & backup restoration verification (`DEC-02` / `ACT-01` / `QA-10`) remain `BLOCKED` & `UNVERIFIED`**; zero production index deployment CLI script. |

---

## 2. First Production Release Scope (`V1.0`) vs Post-Launch (`V1.1+`)

Delivering a working institutional product to ASTU requires ruthless scope clarity without ever compromising authentication, privacy, auditability, or historical data integrity.

### 2.1 `V1.0` Realistic Production Release Scope *(Essential for Initial ASTU Adoption)*
To run a real, legally defensible, institution-wide ASTU performance evaluation cycle safely in production, `V1.0` MUST deliver:
1. **Verified Phases 01–04C Baseline:** Onboarding, org hierarchy, transfers, template/cycle config, custom goals, deterministic `scoringEngine`.
2. **Phase 04D Execution & Security Core:** Component `/submit` (enforcing blind self-disclosure & completeness), multi-step `/approve-step`, `/finalize` (`computeCompositeScore`), admin `/override` (`exempt`, `reassign_supervisor`, `reassign_peer`), employee `/acknowledge`, conditional `/appeal` + `/resolve-appeal` *(if confirmed by `REQ-11`)*, private `EvidenceStorageProvider` (`ObjectStorageAdapter` + magic-byte/SHA-256 + `AV_SCAN_HOOK` + `evaluatee` peer-evidence `403` block), persistent `Notification` inbox (`+ async SMTP if INT-02 active`), **`audit-logs L32` Phase 04 filter fix**, and 6-step legacy submit retirement (`410`).
3. **Phase 04E Reporting & Production Readiness Core:** Official unit & employee `v2` analytics (`orgSnapshot` + `minGroupSizeForStats`/`minPeersForAggregate` suppression), server-side bilingual `pdfkit` + Noto Sans Ethiopic transcripts (using official ASTU `REQ-14` letterhead, retiring legacy fake placeholder PDFs), formula-safe CSV exports, working `/api/health`, HTTP security headers (CSP, HSTS, `X-Frame-Options: DENY`), Redis distributed rate limiting (covering `/api/auth/[...nextauth]` login), functional (or safely admin-disabled) `forgot-password`, and shared persistent object storage for `User` profile photos (`RSK-02`).
4. **Validated Institutional Policy & Data Gates:** Signed ASTU HR rules (`REQ-01`–`REQ-17` minus any optional features ASTU defers, configured cleanly via Templates/Cycles), **verified Atlas connectivity + tested backup restore (`DEC-02` / `ACT-01`)**, and controlled production index creation (`DR-07`).

### 2.2 Safely Deferred to `V1.1+` *(Post-Launch Enhancements)*
The following capabilities do **not** block an operational V1.0 campus launch and are deferred to `V1.1+`:
- **`INT-01` Institutional OIDC/SAML SSO** (local `@astu.edu.et` Credentials auth works cleanly for V1.0).
- **`INT-03` Automated HRIS Payroll Webhook Sync & `INT-04` LDAP/AD Lookup** (Admin onboarding/transfer UI + CSV/manual HR entry handles V1.0 cleanly).
- **`INT-06` Registrar/SIS Automated Student Course Evaluation Import** (`REQ-06` / `DEC-08` — remains locked `disabled` unless ASTU mandates immediate V1 inclusion and Registrar provides verified aggregate feed).
- **Multi-Language Full Portal UI (`L10N-01` Amharic / Afaan Oromoo UI chrome & `L10N-04` dual Ethiopian Calendar datepicker)** — unless `REQ-14`/`REQ-02` explicitly makes UI translation mandatory for V1.0 *(Note: V1.0 **does** include UTF-8 Ge'ez DB storage and server-side English/Amharic Ge'ez PDF transcripts via `pdfkit`)*.
- **Full Dark Mode Theme** *(light-theme-only HR portals already accepted under Phase 03D).*

### 2.3 Four Distinct Readiness Milestones

| Readiness Level | What It Means | Primary Verification Proof |
|---|---|---|
| **1. Internal Development Readiness** | Isolated local build/tests pass using ephemeral local MongoDB `8.0` and synthetic data; policy-agnostic features function cleanly without live ASTU policy values. | `npm run lint`, `npm test`, `npm run build`, isolated Chrome E2E (`14/14`+), local mock storage/SMTP fault tests. |
| **2. Controlled Pilot Readiness** | Phase 04D (+ core exports/notifications) deployed to an **isolated staging/pilot environment** (NEVER production Atlas yet unless `DEC-02` closed) with staging S3/Redis, sample/pilot-approved HR template config, replica-set abort verification, and trained pilot unit leaders. | UAT completion by participating test units, verified staging backup/restore, zero P0/P1 security/data defects, formal Pilot Exit sign-off. |
| **3. Production Launch Readiness** | **All** Tier 3 security headers/rate-limits/shared avatar migration active, `DEC-02`/`ACT-01` Atlas read-only inspection & tested backup restoration verified, controlled production indexes synced, ASTU HR directives (`REQ-01`–`REQ-17`) signed & configured, and Layer 5 Owner Go-Live Sign-Off executed. | All 13 Production Acceptance Gates (`Section 6`) passed with documentary evidence. |
| **4. Full Institutional Rollout Readiness** | Campus-wide faculty & administrative onboarding complete, helpdesk/L1-L2 HR+ICT support active, legacy `410` retirement verified, post-pilot tuning applied, and institutional cycle launch active across all colleges and directorates. | Production monitoring green (`/api/health`), cycle completion & support SLAs stable over first campus cycle. |

---

## 3. Execution-Oriented Engineering Roadmap

> **Discipline Note (`Section 8`):** No implementation begins without explicit Gate approval. Once authorized, each phase delivers working, verified software capabilities—never paper-only exercises.

### Stage A — Parallel External Unblocking Track *(Zero Code Edits — Immediate Next Step)*
- **Objective:** Close non-coding governance, DB, infra, and HR blockers so engineering execution flows continuously without idle pauses.
- **Concrete Tasks:**
  1. Dispatch [astU_hr_policy_validation_questionnaire.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md) & [hr_policy_evidence_and_document_checklist.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_evidence_and_document_checklist.md) to ASTU HR (`SH-01`) / Leadership (`SH-02`) to populate `HR-DEC-01`–`HR-DEC-17` (`ACT-04`).
  2. Task ASTU ICT/DBA (`SH-07`) to fix MongoDB Atlas port `27017` egress/allowlisting, run read-only `evaluations`/`tasks` inspection + backup restore verification into isolated test DB (`DEC-02` / `ACT-01` / `REQ-18`), and confirm S3 bucket + AV + SMTP + Redis infrastructure specs (`ACT-02`).
  3. Owner reviews and signs **Gate 2 (Isolated Phase 04D Implementation Authorization)** + dev `LocalPrivateStorageAdapter` contract.

### Stage B — Phase 04D: Core Evaluation Execution, Private Evidence, Approvals & Legacy Cutover *(Requires Gate 2)*
- **Objective:** Transform the draft/config engine into a complete end-to-end evaluation execution product ready for controlled pilot.
- **Actual Product Capabilities Delivered:**
  1. Full evaluation lifecycle: rater final submission (`/submit`), blind self-evaluation unlock trigger, reviewer queue UI (`/evaluations/review`), revision request & replacement flow (`superseded: true`), sequential multi-step approval (`/approve-step`), atomic composite finalization (`/finalize`), admin overrides (`/override`), employee acknowledgment (`/acknowledge`), and conditional appeals (`/appeal`, `/resolve-appeal` + `EvaluationAppeal` model `DR-09`).
  2. Secure private evidence subsystem (`EvidenceStorageProvider` supporting `ObjectStorageAdapter` prod & `LocalPrivateStorageAdapter` outside `public/` dev, `POST/GET/DELETE /api/evaluation-evidence/**`, magic-byte + SHA-256 + `AV_SCAN_HOOK` quarantine, compensating blob cleanup, `403` peer-evidence isolation).
  3. Persistent `Notification` collection (`DR-08`), `/api/notifications/**`, in-app inbox/bell UI (`/evaluations/inbox`), async non-blocking SMTP adapter (`INT-02`), **Tier 2A `audit-logs L32` Phase 04 filter fix (`DR-10`)**, and 6-step legacy submit retirement (`410 Gone` ONLY after Chrome E2E confirms zero UI callers).
- **Relevant Source-Code Modules:**
  - *New/Extended Models:* `models/Notification.js` (`DR-08`), `models/EvaluationAppeal.js` (`DR-09`), `models/EvaluationEvidence.js` (`scanStatus`, soft-delete metadata `DR-11`).
  - *New Libs:* `lib/storage/evidenceStorage.js` (`EvidenceStorageProvider`), `lib/notifications/dispatcher.js`.
  - *API Routes:* `app/api/evaluations/submit/route.js`, `app/api/evaluation-assignments/[id]/{approve-step,override,acknowledge,appeal,resolve-appeal}/route.js`, `app/api/evaluation-evidence/{route.js,[id]/route.js}`, `app/api/notifications/{route.js,[id]/read/route.js}`, `app/api/admin/audit-logs/route.js` (`L32` fix), and controlled `410` cutover on `self-evaluation/submit` & `peer-evaluation/submit`.
  - *UI Workspaces:* `app/evaluations/review/**`, `app/evaluations/inbox/**`, extensions inside `app/evaluations/assignments/[id]/page.jsx` & `components/evaluations/*`.
- **Dependencies:** Gate 2 Owner Authorization + dev `ACT-02` adapter contract (`Layer 1` — independent of pending `REQ-01`–`REQ-17` numeric weights; institutional cycles wait on `REQ-07/09/10/11` in `Layer 2`).
- **Required ASTU Decisions (for Pilot Config, Not Isolated Dev):** `REQ-07`, `REQ-08`, `REQ-09`, `REQ-10`, `REQ-11`, `ACT-02` target bucket.
- **Security Implications:** Multi-step `/approve-step` SoD blocking evaluatee & component rater even for `admin` (`SEC-03`), zero public attachment URLs (`DEC-04`), peer-evidence download `403` (`THREAT-08`), malware quarantine enforcement, `audit-logs L32` admin filtering restored.
- **Testing & Acceptance Criteria:** All existing `75/75` + new Phase 04D unit, security/IDOR (`403` peer evidence, SoD), parallel double-submit (`409`), malware/MIME spoof (`422`), and full Chrome E2E (`desktop/tablet/mobile`) lifecycle checks pass with `0` active legacy callers before `410`.
- **Release Blockers / Owner Gate:** Unprovisioned staging S3/AV blocks staging rollout (`PRQ-L3-01`). Ends with **Gate 3 Review & Owner Authorization for Phase 04E**.

### Stage C — Phase 04E: Institutional Analytics, Bilingual PDF/CSV, Production Hardening & DB Readiness *(Requires Gate 3 + `ACT-03`)*
- **Objective:** Replace all legacy stub reports, deliver official bilingual transcripts, harden edge/multi-node security & availability, and prepare production deployment.
- **Actual Product Capabilities Delivered:**
  1. Authoritative cycle analytics & reporting endpoints (`/api/reports/evaluations/summary`, `/employee/[id]`, `/export`), retiring broken `/api/admin/reports` performance stub, `admin/reports` `alert()`, `peer-and-self-report` `fetch('')`, `employee-result` HTML2Canvas mock PDF, and `app/report`.
  2. Server-side English + Amharic Ge'ez transcripts via `pdfkit` + embedded `Noto Sans` / `Noto Sans Ethiopic` TTF (`DEC-05`, `ACT-03`, official `REQ-14` letterhead) + RFC-4180 formula-safe CSV exports (`REP-07`).
  3. **Tier 3 Production Hardening Bundle:** Persistent object storage migration for `User.profileImage` (`lib/upload.js`, `DR-12`, `RSK-02`), HTTP security headers (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` in `next.config.mjs`), distributed Redis rate limiter (`lib/rateLimit.js` + `/api/auth/[...nextauth]` login protection), resolved/cleanly disabled `forgot-password` flow (`app/auth/forgot-password/page.jsx`), `GET /api/health` readiness endpoint (`FR-ADM-04`), `scripts/sync-indexes.mjs` controlled production CLI, and `@axe-core/playwright` WCAG 2.2 AA CI sweep (`QA-08`).
  4. **Controlled `DEC-02` / `REQ-18` Verification Script (`scripts/migrate-phase04.mjs`):** Executed ONLY if Layer 4 (`DEC-02` 8-step inspection + verified backup restore + Owner approval) succeeds.
- **Dependencies:** Phase 04D verified + Gate 3 Owner Auth + `ACT-03` (`pdfkit`/Noto) + `REQ-14`/`16`/`17` + Layer 3 Infra (S3, Redis, SMTP) + Layer 4 `DEC-02` for production cutover.
- **Testing & Acceptance Criteria:** Programmatic UTF-8 Ge'ez text extraction passes on PDFs (`0` tofu boxes), CSV formula neutralization passes (`=cmd`), `minGroupSizeForStats` suppression verified, `withTransaction` rollback abort verified on a **staging MongoDB Replica Set** (`RSK-08`), k6 peak load verified (`NFR-PRF-02..05`), automated `axe-core` WCAG scan (`0` critical/serious), `DEC-02` backup restore checksum verified (`QA-10`).

### Stage D — Controlled Pilot Execution -> Production Launch
- **Objective:** Validate live ASTU workflows on authorized pilot units, ratify HR configuration templates, execute Atlas index sync & go-live checklist, and launch campus-wide under operational monitoring.

---

## 4. Real-World Deployment & Operational Architecture Plan

**Important:** No external production service below is assumed to be provisioned today. Existing vs target infrastructure is kept strictly separated.

| Area | Existing Baseline (`VERIFIED FACT`) | Target Production Requirement (`TECHNICAL RECOMMENDATION` / `INFRASTRUCTURE DEPENDENCY`) | Readiness / Gap Action |
|---|---|---|---|
| **1. Production Hosting** | Runs locally via `next start` / standard Next.js Node build (`NFR-PRF-01`: `100–122 kB` JS). | **Dedicated Node.js `>= 20` LTS** containers/VMs (min 2 replicas behind load balancer) — recommended over hobby serverless `10s–15s` request caps so bulk `<= 5,000`-staff cycle launches finish in `<= 10s` cleanly (`COR-BP-06`, `NFR-PRF-04`). | Provision ASTU ICT Node hosting or managed container platform; add chunked async worker fallback if serverless. |
| **2. Domain & HTTPS** | Local `http://localhost:3005`; `images.remotePatterns` permits generic HTTPS. | Official ASTU subdomain (e.g., `epms.astu.edu.et`) + TLS 1.2+/1.3 reverse proxy/WAF enforcing HTTPS redirect + `Strict-Transport-Security`. | ICT DNS & TLS certificate issuance; `Strict-Transport-Security` header configured in Phase 04E. |
| **3. MongoDB Atlas Access & Network Controls** | `cluster0.8imbnbu.mongodb.net` configured in `.env`; **currently `BLOCKED` (`ETIMEDOUT` port `27017`)**. | Atlas Replica Set M10+ (or private VPC peering / strict production egress IP allowlist), least-privilege app DB user, Atlas TLS at rest (`NFR-SEC-03`), network isolation from public internet. | **Task `ACT-01` (`DEC-02`):** ASTU ICT/DBA unblocks allowlist & validates credentials before any inspection. |
| **4. Backup & Tested Restoration** | **UNVERIFIED** — no restoration proof exists (`DEC-02`, `RSK-01`). | Automated daily Atlas continuous/snapshot backups (`RPO <= 24h`, `RTO <= 4h` recommendation) + **documented staging restore drill (`QA-10`)** comparing collection counts & smoke checks. | Execute mandatory pre-release restore drill into isolated staging DB (`PRQ-L4-03`). |
| **5. Persistent Shared Profile-Image Storage** | `lib/upload.js` saves avatars to ephemeral local `public/uploads/profiles` disk (`RSK-02`). | Migrate avatar reads/writes (`FR-EMP-06`, `DR-12`) to shared private `ObjectStorageAdapter` (`INT-05`) streamed via `/api/uploads/profiles/[filename]` so container restarts lose zero avatars. | Provision `ACT-02` S3 bucket + backward-compatible fallback for `/image/astuLogo.png`. |
| **6. Private Evidence Storage** | `EvaluationEvidence.js` metadata schema only; zero storage backend built (`DEC-04`). | Private S3-compatible bucket (`INT-05` / `ACT-02`, KMS AES-256 encryption, zero public ACLs/URLs) gated strictly via server `assertEvaluationAssignmentScope` streaming (`FR-EVD-04`). | Provision bucket + build `ObjectStorageAdapter` in Phase 04D/04E (`ACT-02`). |
| **7. Malware Scanning** | Not implemented (`FR-EVD-03`). | `AV_SCAN_HOOK` integrating ClamAV sidecar/service or cloud scanner moving uploads `pending -> clean | quarantined`; `quarantined` files blocked from download (`403`/`422`). | Provision AV scanner service alongside private object storage (`PRQ-L3-01`). |
| **8. SMTP Notifications** | `nodemailer` `6.10.1` installed, unused; no SMTP host verified (`INT-02`). | ASTU ICT TLS SMTP relay (port `587`/`465`, SPF/DKIM) triggered asynchronously outside MongoDB transactions (`FR-NTF-03`), with graceful degradation to in-app inbox on mail outage. | Obtain ASTU ICT SMTP credentials + sender domain verification (`REQ-15`). |
| **9. Distributed Rate Limiting** | In-memory `Map` (`lib/rateLimit.js`) on `register` & `change-password` only. | Redis-backed rate limiter (`NFR-SEC-06`, `SEC-10`) uniformly enforced across replicas on `/api/auth/[...nextauth]` login, `/register`, `/change-password`, `/forgot-password`, `/save-draft`, `/submit`, and uploads. | Provision managed Redis instance + swap adapter in Phase 04E. |
| **10. Secrets Management** | Local `.env` file (`MONGODB_URI`, `NEXTAUTH_SECRET`). | Platform secrets manager / KMS-encrypted environment injection (`NFR-SEC-07`); fail-fast startup validation if `NEXTAUTH_SECRET` or storage keys missing; 90-day rotation SOP; zero repo commits. | Configure production env store & key rotation schedule prior to staging. |
| **11. Logging & Monitoring** | `console.error` + structured MongoDB `AuditLog` (`43` actions, `correlationId`). | JSON structured stdout logs (`requestId`, `correlationId`, status, duration, redacted PII) shipped to centralized log aggregator + error/latency alerts + alert on repeated `401`/`403`/`429`/`500` spikes. | Wire request logger & metrics dashboard in Phase 04E (`NFR-AVL-01`). |
| **12. Health Checks** | **Not implemented** (`FR-ADM-04`). | Unauthenticated `GET /api/health` returning `200` (`{ status: 'ok', db: 'connected' }`) or `503` on DB loss without exposing secrets/URIs, probed by load balancer & uptime monitor. | Build `/api/health` in Phase 04E (`FR-ADM-04`). |
| **13. Database Index Deployment** | Runtime `autoIndex: false` enforced in prod (`lib/mongodb.js` `L25`); zero startup syncs. | Controlled maintenance-window script (`scripts/sync-indexes.mjs`) run strictly by authorized DBA **after `DEC-02`** verification, validating unique partial indexes build cleanly without Atlas lockstorms. | Author explicit ops CLI script + run pre-prod staging dry run (`DR-07`). |
| **14. CI/CD Pipeline** | Local manual `npm run lint`, `npm test`, `npm run build`, Chrome E2E. | Automated CI pipeline blocking merge unless `npm run lint` (`0`), `npm test` (`100%`), `npm run build`, `@axe-core/playwright`, and `npm audit` vulnerability triage pass; signed release tags promoted `Dev -> Staging -> Prod`. | Configure GitHub Actions / GitLab CI pipeline alongside Staging deploy. |
| **15. Rollback Procedures** | Zero production DB changes; `schemaVersion: 2` isolated cleanly (`NFR-AVL-05`). | Immutable Git release tags + container image pinning; additive DB schemas only; reversible UI cutover before legacy `410` retirement; pre-migration backup snapshot restore fallback (`DEC-02`). | Document & dry-run container rollback during controlled pilot. |
| **16. Incident Response** | Security controls logged; no campus SOC/on-call SOP exists yet. | Defined L1 (HR Helpdesk) -> L2 (ASTU ICT SysAdmin) -> L3 (Engineering/DBA) escalation tree; `tokenVersion` mass/targeted session revocation procedure; quarantine procedure for malicious uploads; security breach notification SOP. | Ratify joint HR + ICT incident contact tree prior to pilot. |
| **17. Data Retention** | Non-destructive soft deactivation & physical-delete pre-hooks (`DR-01`, `DR-04`, `EVD-05`). | Enforce `REQ-16` retention years (`retentionLockUntil`), immutable `AuditLog` & appeal preservation, and legal disposal review workflow (`GOV-07`, `NFR-PRV-03`). | Obtain Legal/HR retention directive (`EVD-DOC-12`) prior to enabling automated archival locks. |
| **18. Disaster Recovery** | `UNVERIFIED` (`DEC-02` blocked). | Documented `RPO <= 24h`, `RTO <= 4h` recommendation (`NFR-AVL-04`), quarterly restore drill into isolated DB + verified S3 cross-region/snapshot bucket replication + restore checksum runbook. | Execute first verified DR drill under `ACT-01` prior to Go-Live. |

---

## 5. Controlled ASTU Pilot & Institutional Adoption Plan

1. **Pilot Objectives:** Validate end-to-end usability, role/delegated permissions (`UR-01`–`UR-06`), bilingual printed transcripts (`REQ-14`), configured ASTU HR evaluation rules (`REQ-01`–`REQ-17`), operational support workflows, and load/backup resilience under realistic conditions before campus-wide launch.
2. **Authorized Participating Units:** Participating units (e.g., 1 academic department/college + 1 administrative directorate) **must be formally nominated in writing by ASTU Leadership & HR (`SH-01`, `SH-02`)** once `Gate 2` + `Gate 3`/staging readiness are achieved. Engineering **must not** pre-select campus units or pull real staff lists prior to authorization.
3. **Test Data vs Real Employee Data Safeguards:**
   - During **Staging / Functional UAT:** Use strictly **synthetic employee & org datasets** matching confirmed ASTU category/hierarchy shapes—zero real employee PII, emails, or production Atlas credentials.
   - During **Authorized Live Pilot Cycle *(Staging/Pilot Isolated Cluster)***: Load authorized pilot unit rosters only after ASTU HR confirms data authorization, TLS/secrets (`NFR-SEC-03`/`07`), Tier 3 security headers/rate-limits, shared storage (`ACT-02`), and tested backup restoration are active.
4. **User Onboarding, Test Accounts & Roles:** Provision controlled accounts exercising all actor contexts without violating `DEC-01`'s 3-role cap (`admin`, `team-leader`, `employee`, plus delegated `Department.manager` Dean/Director, `Team.leader`, peer raters, and evaluatees). Test self-approval blocks (`403`) and cross-unit IDOR boundaries explicitly during pilot orientation.
5. **Training Plan:** Role-specific 60–90 minute hands-on workshops & crisp 2-page quick-reference guides for: (a) **HR Administrators** (onboarding, transfers, templates, dry-run cycle launch, overrides, audit-log inspection), (b) **Deans / Directors / Team Leaders** (goal review, blind self-eval rules, step approvals, unit progress), and (c) **Academic & Administrative Staff** (goal drafting, self/peer submission, private evidence upload, transcript viewing/acknowledgment).
6. **Support & Defect Prioritization:**
   - Dedicated pilot ticketing/triage channel staffed jointly by ASTU HR Coordinator (`L1` policy/process) and ASTU ICT + Engineering (`L2/L3` bugs).
   - **Defect Triage SLAs:** `P0` Security/Auth/Data Corruption/Privacy Leak (`Immediate pilot pause & hotfix`), `P1` Blocking Workflow/Score Error (`Hotfix before next pilot step`), `P2` Minor UI/UX Issue (`Scheduled post-pilot`), `P3` Enhancement (`Backlog V1.1+`).
7. **UAT & Feedback Collection:** Structured task completion checklist per actor + anonymized 5-minute post-cycle usability & clarity survey measuring error rates, completion friction, and Amharic/English transcript readability.
8. **Measurable Pilot Exit Criteria:**
   - **100%** of planned pilot cycle stages (`Launch -> Goals -> Draft/Evidence -> Submit -> Multi-Step Review -> Finalize -> Transcript Export`) completed end-to-end with zero unresolved `P0` or `P1` defects.
   - Zero unauthorized cross-unit score disclosures, self-approvals, or calculation discrepancies vs manual HR spot-checks (`100%` scoring audit parity).
   - Backup restore drill executed cleanly on pilot DB within target RTO, monitoring metrics stable, and written Pilot Sign-Off issued by participating unit heads, HR (`SH-01`), ICT (`SH-07`), and Project Owner (`SH-08`).

---

## 6. Measurable Production Acceptance Gates

**Rule:** Passing `npm test` alone NEVER authorizes production release. All 13 gates below must carry signed verification evidence before Layer 5 Go-Live authorization:

| Gate # | Acceptance Gate | Mandatory Measurable Evidence Required for Production Go-Live |
|---|---|---|
| **G-01** | **Functional Completeness** | Phases 01–04E V1.0 scope implemented cleanly; broken legacy stubs (`admin/reports`, `peer-and-self-report`, `forgot-password`, fake PDF placeholders) retired (`410`) or replaced; `0` active callers on deprecated endpoints. |
| **G-02** | **Security** | Positive & adversarial security tests pass across every route (`401`/`403` IDOR, SoD, peer-evidence block, AV quarantine); CSP/HSTS/`X-Frame-Options: DENY` headers verified; Redis distributed rate limiting enforced incl. NextAuth login; `audit-logs L32` filters verified; zero Critical/High `npm audit` vulnerabilities unmitigated. |
| **G-03** | **Data Integrity & Concurrency** | Scoring engine deterministic precision verified (`9/9`+); parallel `E11000` & `VersionError` (`409`) verified; **MongoDB Replica-Set transaction rollback abort test passes cleanly (`0` partial docs)**; `autoIndex: false` active in prod; `{ $ne: 2 }` legacy isolation intact. |
| **G-04** | **Performance & Scalability** | Staging `k6`/Artillery benchmark meets targets on dedicated Node LTS (`P95 <= 300ms` CRUD, batch launch `<= 10s` without HTTP `504` up to confirmed staff capacity, streamed PDF/CSV without OOM spike); `.explain()` confirms `IXSCAN` on core queries. |
| **G-05** | **Accessibility (WCAG 2.2 AA)** | Automated `@axe-core/playwright` CI audit reports `0` Critical/Serious violations; keyboard `Tab` focus, `<label>`/`aria-label`, `200%` zoom, and Radix dialog focus trapping pass across all user portals. |
| **G-06** | **Usability & Responsive** | Full Desktop (`1366×900`), Tablet (`768×1024`), and Mobile (`390×844`) Chrome E2E (`0` horizontal overflow, `0` console errors, `0` silent-refresh state loss, explicit empty/error states). |
| **G-07** | **Localization & Official Transcripts** | Programmatic UTF-8 text extraction passes on Amharic Ge'ez + English `pdfkit` PDFs (`0` tofu glyphs); official `REQ-14` ASTU letterhead & signatories verified; CSV formula-prefix escaping (`'`) verified; timezone/calendar policy (`Africa/Addis_Ababa`) verified. |
| **G-08** | **Backup & Restoration (`DEC-02`)** | `ACT-01` Atlas connectivity & read-only legacy inspection complete (`REQ-18`); **actual snapshot backup restoration test executed into isolated DB** with matching record checksums & smoke check pass within RTO (`<= 4h`). |
| **G-09** | **Deployment Reliability & Rollback** | CI/CD automated build/lint/test gate green; persistent shared S3 storage holds avatars & evidence across container restarts; controlled maintenance index script verified on staging; rollback drill succeeds cleanly. |
| **G-10** | **Monitoring & Health** | `GET /api/health` (`200`/`503`) wired to load balancer & uptime alerting; centralized log collection + error/latency alerts active (`0` leaked secrets in logs). |
| **G-11** | **Institutional HR Policy Approval (`ACT-04`)** | All V1.0 applicable policies (`REQ-01`–`REQ-17`) documented cleanly in `HR-DEC-*` logs backed by signed ASTU directives and configured accurately via Admin template/cycle tools (`0` hardcoded code policy defaults). |
| **G-12** | **User Acceptance (Pilot Exit)** | Authorized ASTU pilot completed cleanly across all roles with HR calculation verification, survey feedback reviewed, zero open `P0`/`P1` defects, and formal UAT sign-off. |
| **G-13** | **Operational Support Readiness** | Documented admin/support runbooks, trained L1 HR & L2 ICT personnel, incident escalation contacts, and statutory retention configuration (`REQ-16`) signed off. |

---

## 7. Dependencies, Blockers & Required Owner Decisions

| Blocker / Decision | Exact Owner / Responsible Party | Evidence Required to Unblock | Impact |
|---|---|---|---|
| **Gate 2: Isolated Phase 04D Implementation Authorization + Dev `ACT-02` Storage Contract** | **Project Owner (`SH-08`)** | Written Owner authorization approving Stage B (`Phase 04D`) against ephemeral local MongoDB `8.0` + `LocalPrivateStorageAdapter` interface contract. | Immediately unlocks Stage B software engineering without waiting for institutional HR numbers. |
| **`ACT-01` / `DEC-02` / `REQ-18`: Atlas Port `27017` Access, Legacy Inspection & Backup Restore Drill** | **ASTU ICT / DBA (`SH-07`) + Project Owner (`SH-08`)** | Port `27017` reachability + anonymized `evaluations`/`tasks` audit + executed staging restore test log. | Blocks production DB index sync, legacy `schemaVersion` decision, and Production Go-Live (`G-08`). |
| **`ACT-04`: Institutional HR Policy Confirmations (`REQ-01`–`REQ-17`)** | **ASTU HR (`SH-01`), Leadership (`SH-02`), QA/Registrar (`SH-05`), Legal (`SH-06`)** | Signed responses & official evidence (`EVD-DOC-01`–`13`) recorded into `HR-DEC-01`–`17`. | Blocks configuring live ASTU templates, bands, approval tiers, appeal rules, and Controlled Pilot (`G-11`). |
| **`ACT-02`: Production Private S3 Storage, AV Scanner, Redis & SMTP (`Layer 3 Infra`)** | **ASTU ICT Directorate (`SH-07`) + Owner (`SH-08`)** | Provisioned bucket/volume credentials, AV endpoint, Redis URL, TLS SMTP credentials. | Blocks multi-instance avatar migration, evidence persistence, and staging/prod deployment (`G-02`, `G-09`). |
| **Gate 3: Phase 04E Authorization + `ACT-03` (`pdfkit` + Noto Fonts)** | **Project Owner (`SH-08`) + ASTU HR (`REQ-14`)** | Phase 04D verified complete + `ACT-03` dependency approval + `EVD-DOC-10` official transcript specimen. | Unlocks Stage C (`Phase 04E`) analytics, bilingual PDFs, and Tier 3 pre-prod hardening. |
| **Layer 5: Pilot Sign-Off & Production Go-Live Approval** | **Project Owner (`SH-08`) + University Leadership (`SH-02`)** | All 13 Acceptance Gates (`G-01`–`G-13`) green. | Unlocks Campus Production Deployment. |

---

## 8. Clear End-to-End Path to Full Institutional Launch

```text
NOW (Phase 04C Closed + Blueprint v1.1 + HR Validation Package Ready)
 │
 ├──► Track 1 (Immediate, Non-Code): Send Questionnaire/Checklist to ASTU HR & Task ICT on DEC-02 Restore + ACT-02 Infra
 │
 ├──► Track 2 (Immediate Owner Decision): Owner Grants Gate 2 (Isolated Phase 04D Dev + Dev Storage Contract)
 │        │
 │        ▼
 │   Stage B: Build & Verify Phase 04D (Submit, Multi-Step Approve, Finalize, Appeals, Private Evidence, Notifications, audit-logs Fix, Legacy 410)
 │        │  [Exit: Automated Suite + Security/IDOR + Chrome E2E 100% Pass]
 │        ▼
 ├──► Gate 3 + ACT-03 + Official Transcript Specimen (REQ-14)
 │        │
 │        ▼
 │   Stage C: Build & Verify Phase 04E (Cycle Analytics, Bilingual Ge'ez PDF/CSV, Tier 3 Headers/Redis/Shared Avatars, /api/health, Replica-Set & Load Tests, DEC-02 Verified)
 │        │  [Exit: All Dev + Security + Accessibility + Staging Restore Gates Pass]
 │        ▼
 ├──► Stage D1: Configure Signed ASTU HR Policies (REQ-01..17) & Train Pilot Leaders ─► Controlled ASTU Pilot (Authorized Units Only)
 │        │  [Exit: Pilot Exit Criteria + 0 Open P0/P1 + HR Math Sign-Off]
 │        ▼
 └──► Layer 5 Production Release Gate (G-01..G-13 Green) ─► Controlled Atlas Index Sync ─► Full Institutional Campus Go-Live
```

---

## 9. Final Verdict & Concrete Next Action

**Verdict:** **`CONDITIONALLY READY — EXTERNAL PREREQUISITES REQUIRED`**

**Single Concrete Next Action (No Further General Planning Cycles):**
1. **Owner:** Grant **Gate 2 Authorization** (isolated Phase 04D implementation + `LocalPrivateStorageAdapter` dev contract) so product delivery resumes immediately on Stage B (`submit`, `approve-step`, `finalize`, `appeal`, `EvidenceStorageProvider`, `Notification` inbox, `audit-logs L32` fix, legacy `410` cutover).
2. **In Parallel (ASTU HR & ICT):** Submit the completed [ASTU HR Validation Package](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md) to ASTU leadership/HR (`REQ-01`–`REQ-17`) and instruct ASTU ICT/DBA to resolve MongoDB Atlas `27017` connectivity + run the isolated backup restore verification (`DEC-02` / `ACT-01`) alongside `ACT-02` storage provisioning.

---

## 10. Status Update Addendum (`2026-12-19`)

Following Master Owner Authorizations (`2026-12-16` and `2026-12-19`):
- **Stage B (Phase 04D):** Implemented, independently reviewed (`F-04D-01`–`F-04D-05` resolved), and **`APPROVED — PHASE 04D CLOSED`** ([phase04d_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04d_final_readiness_report.md)).
- **Stage C (Phase 04E Reporting, Remediation & Security Hardening):** Remediated (`DEF-04E-01`, `SEC-04E-01`–`SEC-04E-05`), independently verified (`Verdict A — APPROVED FOR PHASE 04E OWNER ACCEPTANCE` at commit **`6696093`**), and formally closed: **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** ([phase04e_independent_final_acceptance_review.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04e_independent_final_acceptance_review.md), [phase04e_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04e_final_readiness_report.md)).
- **Next Authorized Workstreams (Without Opening Unnecessary Broad Code Phases):**
  1. ASTU HR policy & stakeholder confirmation (`REQ-01`–`REQ-17`, letterhead `REQ-14`, `DEC-08`).
  2. Database & backup readiness (`DEC-02` / `ACT-01`, replica-set check, explicit index procedure, isolated restore drill).
  3. Campus ICT infrastructure provisioning (S3 storage, persistent profile-image storage, AV scanner, Redis, SMTP relay, trusted reverse proxy/HTTPS/TLS, `HEALTH_CHECK_TOKEN`).
  4. Authorized staging deployment & integration verification (including campus S3 compatibility).
  5. Security & operational readiness (`TRUST_PROXY` forwarding headers, `REDIS_STRICT_MODE`, build audit check).
  6. Controlled institutional pilot authorization.
- **Consolidated Live Execution, Gates & External Blockers:** Managed in [product_delivery_tracker.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/product_delivery_tracker.md), [astu_pilot_and_acceptance_gates.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/astu_pilot_and_acceptance_gates.md), [production_deployment_architecture.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_deployment_architecture.md), [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md), and [astU_epms_master_execution_status.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/astU_epms_master_execution_status.md).
