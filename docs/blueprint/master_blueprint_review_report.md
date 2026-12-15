# ASTU-EPMS Master Engineering Blueprint — Executive Review & Synthesis Report

**Document ID:** `ASTU-EPMS-BP-15`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-01` through `COR-BP-07`)  
**Date:** 2026-12-15  
**Execution Mode:** Documentation Reconciliation Only (`VERIFIED FACTS` preserved; zero source edits, zero Atlas queries, zero Phase 04D implementation).  
> **Revision History:** `v1.0` (2026-12-15) initial executive blueprint synthesis -> `v1.1` (2026-12-15) applied owner-authorized corrections `COR-BP-01`–`COR-BP-07` (taxonomy reconciliation across `220` active tracked IDs + `1` reserved `BR-09`, granular RTM elimination of dangling IDs `SEC-12`/`FR-REP-07..08`, explicit `DR-01..07` tags, 4-tier security schedule, 5-layer prerequisite separation, `NFR-PRF-04` hosting/timeout clarification, and explicit `REQ-18`/`DEC-02` linkage).  

---

## 1. Executive Summary

This blueprint consolidates the complete institutional requirements, technical baseline, security threat model, data architecture, testing strategy, traceability matrix, and dependency-aware roadmap for the **Adama Science and Technology University Employee Management & Performance Evaluation System (ASTU-EPMS)** across all 15 engineering specifications in [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/).

- **Completed & Accepted Foundation (`VERIFIED FACT`):** Phases 01–04C are verified and formally accepted (`Phase 04C: APPROVED — CLOSED`), backed by `npm run lint` (`0` warnings/errors), `npm test` (`75/75` across 6 suites), `npm run build` (`75/75` static pages), and isolated headless Chrome E2E verification (`14/14` hydrated scenarios across desktop, tablet, and mobile viewports).
- **Strict Active Boundaries (`NOT AUTHORIZED` / `BLOCKED`):** **Phase 04D** and **Phase 04E** remain **`NOT AUTHORIZED — ON HOLD`**, **`DEC-02`** (production MongoDB Atlas inspection and backup restoration verification) remains **`BLOCKED`**, and **official ASTU HR policies (`REQ-01`–`REQ-17`)** remain **`ASTU HR CONFIRMATION REQUIRED`**.

---

## 2. Quality Gate Verification Audit (Part 12)

| Quality Gate Check | Verification Outcome | Supporting Basis |
|---|---|---|
| Unique identifiers across all requirement domains (`FR-*` [57], `NFR-*` [36], `UX/A11Y/L10N` [12], `BR-*` [21 active + `BR-09` reserved], `UR-*` [6], `UC-*` [10], `DR-*` [12], `SEC-*` [10], `THREAT-*` [12], `API-*` [4], `INT-*` [6], `REP-*` [8], `QA-*` [10], `GOV-*` [8], `RSK-*` [8]) | **PASS (`v1.1` Reconciled)** | Reconciled in `v1.1` (`COR-BP-01`, `COR-BP-02`, `COR-BP-05`): zero duplicate IDs, zero dangling refs (`SEC-12`, `FR-REP-07/08` removed; `FR-ORG-05` & `DR-01..07` added). |
| No duplicated or contradictory requirements; FR/NFR alignment verified | **PASS** | `FR-EVL`, `FR-REP`, `NFR-DAT`, and `NFR-SEC` share canonical Phase 04B/04C rules (`lockVersion`, `autoIndex: false`, `roundHalfUp`, 3 roles). |
| Consistency with existing repository & approved Phase 04A `v2.0` / 04B / 04C architecture | **PASS** | Inspected all 11 Mongoose schemas, `lib/*`, non-04C APIs, legacy UIs, `next.config.mjs`, and `app/layout.js` directly in read-only mode. |
| Security & STRIDE coverage across every sensitive workflow & attack surface | **PASS** | 12 STRIDE threats (`THREAT-01`–`12`) mapped across auth, API, UI, uploads, reports, DB, delegated org scope, and integrations in Doc 08. |
| Measurable acceptance criteria defined for every requirement | **PASS** | Every FR/NFR/BR/INT/REP/QA table entry carries explicit observable acceptance criteria. |
| Zero unapproved ASTU HR policies invented; existing decisions (`DEC-01`–`09`) preserved | **PASS** | All `17` policy dependencies remain explicitly unconfigured (`[]`, `null`, `false`) and tagged `ASTU HR CONFIRMATION REQUIRED`. |
| Consistent Part 12 labels (`VERIFIED FACT`, `TECHNICAL RECOMMENDATION`, `ASTU HR CONFIRMATION REQUIRED`, `OWNER APPROVAL REQUIRED`, `INFRASTRUCTURE DEPENDENCY`, `BLOCKED`, `NOT IMPLEMENTED`, `NOT AUTHORIZED`) | **PASS** | Applied explicitly across all 15 deliverables so facts, proposals, blockers, and HR gaps never blend. |

---

## 3. Nine Core Executive Engineering Answers (Final Deliverable Synthesis)

### 1. What does the complete target system need to do?
Deliver an institutionally auditable, role- and hierarchy-scoped Employee Management & Performance Evaluation platform for ASTU supporting: (a) 3-role authentication + delegated unit management across colleges, schools, departments, and teams (`FR-IAM`, `FR-ORG`); (b) structured HR onboarding, lifecycle enforcement, and immutable employment history (`FR-EMP`); (c) policy-agnostic, versioned templates, cycles, dry-run enrollment, point-in-time `orgSnapshot` freezing, custom goals, deterministic server scoring, draft/submit/review/multi-step approval/finalization/appeals (`FR-EVL`, `BR-10`–`21`); (d) private encrypted evidence attachments (`FR-EVD`); (e) privacy-preserving unit/employee analytics, server-side Amharic/English PDFs, and formula-safe CSVs (`FR-REP`); and (f) in-app notifications (`FR-NTF`) with optional campus system integrations (`INT-01`–`06`).

### 2. What is already implemented? (`VERIFIED FACT`)
- **IAM & Employee/Org Core (Phases 01–03):** Credentials/JWT auth (`bcryptjs` single hash, `tokenVersion` revocation, `/register` pending hold), admin approval/termination enforcement, onboarding (`POST /api/new-user`), HR lifecycle & history (`EmploymentAssignment`), circular hierarchy prevention (`Department.ancestors`), atomic transfers (`withTransaction`), team sync, immutable PII-stripping `AuditLog`, and magic-byte avatar validation (`<= 2MB`).
- **Evaluation Engine & Security Hardening (Phase 04B):** Models (`EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, `EvaluationEvidence`, `Evaluation` v2 extensions), centralized `scoringEngine.js` (`proportional_max`, `zero_anchored_range`, `percentage`, `roundHalfUp`), strict policy gates (`performanceBands: []`, `enableStudentEvaluation: false`, `appealConfig.enabled: false`), production `autoIndex: false` + `optimisticConcurrency` (`409`), delegated `assertEvaluationAssignmentScope`, `privacy.js` redaction, `AUD-03` legacy submit protection (`legacySubmission.js`), and `501` legacy PDF safety block.
- **Evaluation Workspaces UI (Phase 04C):** Full `/evaluations/**` admin, unit manager (`Department.manager` / `team-leader`), employee, and dossier UIs, silent-refresh state fixes, mobile `aria-label="Sign Out"`, and `75/75` automated tests + `14/14` Chrome E2E passes.

### 3. What is missing? (`NOT IMPLEMENTED` / `NOT AUTHORIZED`)
- **Phase 04D Execution & Storage:** Component `/submit`, multi-step `/approve-step`, `/override`, `/acknowledge`, `/appeal`, `EvidenceStorageProvider` + `/api/evaluation-evidence/**`, persistent `Notification` inbox (`FR-NTF-01`–`04`), and 6-step legacy submit retirement (`410`).
- **Phase 04E Reporting & Localization:** Cycle analytics endpoints replacing stubs (`/api/admin/reports` `performance` stub, `admin/reports` `alert`, `peer-and-self-report` `fetch('')`, `app/report` HTML form), `pdfkit` + Noto Sans Ethiopic bilingual PDF export (`DEC-05`), formula-safe CSV export, and Amharic/Afaan Oromoo UI i18n (`L10N-01`).
- **Operational/Security Hardening Items Identified:** Functional forgot-password flow (`app/auth/forgot-password` is a UI stub), `app/api/admin/audit-logs/route.js` (`L32`) filter whitelist for the 4 Phase 04 entities, CSP/HSTS HTTP headers in `next.config.mjs` (`NFR-SEC-04`), distributed Redis rate limiting (`NFR-SEC-06`), `/api/health`, and automated `axe-core` WCAG CI checks.

### 4. What is technically blocked? (`BLOCKED`)
- **`DEC-02` / `ACT-01` (Production MongoDB Atlas Read-Only Inspection & Backup Restoration Verification):** Host access to Atlas `27017` timed out (`ETIMEDOUT` across shards) and backup restoration remains unverified, blocking any production `schemaVersion` backfill, legacy data cleanup, or maintenance-window index sync (`NFR-DAT-05`, `QA-10`).

### 5. What requires ASTU HR decisions? (`ASTU HR CONFIRMATION REQUIRED`)
- All 17 institutional rules (`REQ-01`–`REQ-17`): staff classification mapping, official cycles/calendars (`REQ-02`), component weightings (`REQ-03`), rubric scales/normalization/grading bands (`REQ-04`), criteria & custom-goal rules (`REQ-05`), student evaluation scope (`REQ-06`), approval hierarchy (`REQ-07`), peer pairing/minimum count (`REQ-08`), blind/release rules (`REQ-09`), evidence MIME/quotas (`REQ-10`), appeal rules/deadlines (`REQ-11`), mid-cycle transfer/leave rules (`REQ-12`), probation rules (`REQ-13`), bilingual transcript letterhead & language scope (`REQ-14`), reminder channels (`REQ-15`), retention periods (`REQ-16`), and statistical anonymity cutoffs (`REQ-17`).

### 6. What requires owner approval? (`OWNER APPROVAL REQUIRED`)
- **Gate 2 (Phase 04D Launch + `ACT-02`):** Formal authorization to start Phase 04D plus production/dev `EvidenceStorageProvider` target approval (`DEC-04`).
- **Gate 3 (Phase 04E Launch + `ACT-03`):** Formal authorization to implement Phase 04E plus `pdfkit` / Noto font dependencies (`DEC-05`).
- **Operational Approvals:** Production Atlas allowlist & backup restoration exercise (`DEC-02`), security header/rate-limit rollout, and final production deployment approval.

### 7. What are the most important security and reliability risks?
1. **`RSK-01` (Critical):** Uninspected production MongoDB Atlas & unverified backup restoration (`DEC-02`) before any migration or production index sync.
2. **`RSK-02` (High):** Local ephemeral disk storage for profile images (`lib/upload.js`) breaks across container restarts or multi-instance scaling until persistent object storage (`INT-05` / `ACT-02`) is connected.
3. **`RSK-04` / `THREAT-08` (High prior to Phase 04D release):** Document upload/AV quarantine/peer-evidence isolation controls must be rigorously built and tested in Phase 04D before allowing attachments.
4. **`RSK-06` / `RSK-08` (Medium):** Single-process in-memory rate limiting, missing `/login` throttling & security headers (`NFR-SEC-04`), and standalone-only transaction verification (needing replica-set staging abort verification).

### 8. What dependencies must be resolved before the next implementation phase (Phase 04D)?
1. **Explicit Owner Authorization (Gate 2)** unholding Phase 04D (`Phase 04D` is currently `NOT AUTHORIZED — ON HOLD`).
2. **`ACT-02` Infrastructure Selection (`INFRASTRUCTURE DEPENDENCY`):** Target object storage configuration (`S3`-compatible bucket vs persistent volume) & file quotas (`REQ-10`).
3. *Recommended before Institutional Cycle Pilot:* ASTU HR confirmation of official `approvalChainTemplate` (`REQ-07`), `appealConfig` (`REQ-11`), and `visibilityPolicy` thresholds (`REQ-08`/`REQ-09`).

### 9. What is the recommended implementation sequence?
1. **Immediate (Governance & Infra Prep — Zero Code Change):** Unblock Atlas read-only connectivity & execute backup restore drill (`DEC-02` / `ACT-01`); provision private object storage (`ACT-02`); obtain ASTU HR sign-offs (`REQ-01`–`REQ-17`).
2. **Next Authorized Stage — Phase 04D (Gate 2 Required):** Implement evaluation submission, multi-step review/approval/finalization, private `EvidenceStorageProvider` + AV scan hook, persistent `Notification` inbox, targeted fixes (`audit-logs` Phase 04 filter + forgot-password flow), and safe legacy UI cutover + `410` retirement (`COR-11`).
3. **Subsequent Stage — Phase 04E (Gate 3 Required):** Implement cycle analytics, `pdfkit` + Noto Sans Ethiopic bilingual transcripts, formula-safe CSV exports, `/api/health`, HTTP security headers, Redis rate limiting, staging replica-set & load verification, and `DEC-02`-gated Atlas maintenance migration & controlled index sync.

---

## 4. Formal Blueprint `v1.1` Verdict

**Recommendation:** **`BLUEPRINT v1.1 APPROVED (DOCUMENTATION BASELINE)`**

This reconciled 15-document Master Engineering Blueprint (`v1.1`) resolves all seven independent audit findings (`COR-BP-01`–`COR-BP-07`) and accurately captures all implemented Phase 01–04C realities, missing Phase 04D/04E capabilities, `DEC-02` / `REQ-18` and infrastructure blockers, 4-tier STRIDE security priorities, 5-layer prerequisite separation, and unconfirmed ASTU HR policies without inventing requirements or modifying governance decisions.

> **Governance Boundary Confirmation:** Approval of Blueprint `v1.1` closes the **documentation specification baseline ONLY** and **does NOT authorize** Phase 04D implementation, Phase 04E implementation, application source-code edits, schema changes, dependency installation, institutional policy configuration, or production MongoDB Atlas access (`DEC-02` / `REQ-18` remains `BLOCKED`; Phase 04D & 04E remain `NOT AUTHORIZED — ON HOLD`).
