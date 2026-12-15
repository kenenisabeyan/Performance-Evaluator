# ASTU-EPMS — Master Enterprise Blueprint Independent Engineering Review

**Document ID:** `ASTU-EPMS-IR-01`  
**Audit Date:** 2026-12-15  
**Scope:** Strictly read-only independent audit of all 15 specifications in [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/) against the verified Phase 01–04C codebase, tests (`75/75`), build (`75/75` static pages), Chrome E2E (`14/14`), and approved Phase 04A `v2.0`–04C governance records.  
**Non-Modification Confirmation:** Zero application files, zero dependencies, zero MongoDB Atlas queries, and **zero** files inside `docs/blueprint/` were altered during this review.

---

## 1. Executive Assessment & Final Verdict

### Recommendation: **`CONDITIONALLY APPROVED`**

The Master Enterprise System Engineering Blueprint establishes an institutionally defensible, security-first technical specification grounded faithfully in verified Phase 01–04C behavior (`VERIFIED FACT`), with zero invented ASTU HR policies (`REQ-01`–`REQ-17`), intact `DEC-01`–`DEC-09` governance protections, and explicit hold boundaries on Phase 04D/04E and `DEC-02`.

However, programmatic cross-document verification revealed **seven concrete specification & traceability discrepancies** (`COR-BP-01`–`COR-BP-07`, detailed in [master_blueprint_corrections_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_corrections_register.md)), including three broken requirement cross-references (`SEC-12`, `FR-REP-08`, `DR-01`), summary-count inaccuracies in `master_system_requirements.md` (`BR-09` gap, `DR-01..07` & `OPS-01..08` missing explicit IDs), overly coarse RTM grouping, and incomplete 4-tier security scheduling granularity. Because original blueprint documents cannot be overwritten without explicit owner authorization, the blueprint is **`CONDITIONALLY APPROVED`** pending those targeted documentation reconciliations.

---

## 2. Evaluation Across All 10 Independent Review Objectives

| Objective | Rating | Concrete Evidence & Observations |
|---|---|---|
| **1. Cross-Document Consistency** | **Partial (Needs Doc Reconciliation)** | Policy/governance rules (`3` roles, `lockVersion`, `autoIndex: false`, `performanceBands: []`) align cleanly across all 15 files. Discrepancies exist in summary table counts & omitted identifiers (`COR-BP-01`, `COR-BP-02`, `COR-BP-05`). |
| **2. ID Uniqueness & Traceability** | **Partial (0 Duplicates / 3 Dangling Refs)** | Programmatic regex scan confirmed **0 duplicate ID definitions** within each specification (`57` `FR`, `36` `NFR`, `12` `UX/A11Y/L10N`, `21` `BR`, `6` `UR`, `10` `SEC`, `12` `THREAT`, `10` `API/INT`, `8` `REP`, `10` `QA`, `16` `GOV/RSK`, `5` explicit `DR`). However, **3 dangling refs** (`SEC-12`, `FR-REP-08`, `DR-01`) and missing `BR-09` / `DR-02..07` / `OPS-01..08` exist (`COR-BP-02`, `COR-BP-05`). |
| **3. Conflicting / Vague / Untestable Reqs** | **Strong (Minor Sharpening Needed)** | Criteria are concrete across `FR-*`, `BR-*`, and `SEC-*`. Minor ambiguity found in `NFR-PRF-04` (batch launch timeout vs Vercel/Node deployment tier) and `NFR-AVL-01` (`99.5%` target vs campus SLA verification) (`COR-BP-06`). |
| **4. Measurable Acceptance Criteria** | **Passed** | Every functional, non-functional, reporting, integration, and QA table row specifies observable HTTP codes, bounds, thresholds, or explicit unconfigured states. |
| **5. Alignment With Phase 01–04C & Governance** | **Passed (100% Aligned)** | Verified against `lib/mongodb.js`, `lib/authz.js`, `lib/evaluation/*`, `models/*.js`, `app/api/admin/audit-logs/route.js` (`L32`), `app/auth/forgot-password/page.jsx`, `next.config.mjs`, and `phase04c_final_readiness_report.md`. |
| **6. Roadmap vs `DEC-01..09`, `ACT-01..04`, `REQ-01..18`** | **Passed With Refinement Note** | Roadmap preserves `Phase 04D` / `04E` ordering and hold gates accurately; needs clearer distinction between isolated technical dev vs institutional pilot launch (`COR-BP-04`). |
| **7. Recommendations Separated From ASTU Policy** | **Passed** | Zero invented weights, bands, calendars, or legal claims; Part 12 labels cleanly separate `TECHNICAL RECOMMENDATION` from `ASTU HR CONFIRMATION REQUIRED`. |
| **8. Risk Classification & Release Gates** | **Passed** | `RSK-01`–`RSK-08` match actual verified code hazards (`DEC-02`, local ephemeral disk avatars, unimplemented Phase 04D evidence AV/IDOR, standalone-only txns). |
| **9. Security Control Priorities** | **Needs 4-Tier Classification (`COR-BP-03`)** | Controls exist in `SEC-*` and `implementation_dependency_roadmap.md`, but Phase 04D vs Pre-Prod vs Long-Term sequencing needs crisp 4-tier classification (see Section 3.B). |
| **10. Evidence Verification of Implemented Claims** | **Passed (100% Grounded)** | Every `VERIFIED FACT` traces accurately to inspected routes/models, `75/75` automated tests, `0`-error lint/build, or `14/14` Chrome E2E passes; all broken stubs (`admin/reports`, `peer-and-self-report`, `forgot-password`, `audit-logs L32`) are honestly flagged. |

---

## 3. Specific Architectural Review Findings

### A. Phase Dependency Separation Verification
To avoid blocking isolated engineering unnecessarily while keeping institutional and production gates airtight, remaining prerequisites must stay strictly partitioned into **five** non-conflating bands (`COR-BP-04`):

1. **Isolated Development Prerequisites (Local Test DB Only):**
   - Requires ONLY **Gate 2 Owner Authorization** (plus mock/dev `LocalPrivateStorageAdapter` interface contract for `ACT-02`). Does **NOT** require `DEC-02` production Atlas access or all 17 ASTU HR policy matrices (`REQ-01`–`REQ-17`), because Phase 04D evaluation execution, evidence storage adapters, notifications, and multi-step workflows are fully **policy-agnostic** by design (`DEC-06`–`DEC-09`).
2. **ASTU HR Policy Prerequisites (`ASTU HR CONFIRMATION REQUIRED` — `REQ-01`–`REQ-17`):**
   - Required **before configuring live ASTU templates/cycles or enabling institutional policy flags** (official staff categories, weights, scales/bands, approval hierarchy chains `approvalChainTemplate`, appeal windows `appealConfig`, statistical cutoffs `minGroupSizeForStats`, bilingual transcript specimen `REQ-14`, and any student evaluation charter `DEC-08`).
3. **Infrastructure Prerequisites (`INFRASTRUCTURE DEPENDENCY`):**
   - `ACT-02` private S3-compatible object storage + AV scanner hook (`FR-EVD-01`, `FR-EMP-06` multi-instance migration), distributed Redis cache for rate limiting (`NFR-SEC-06`), and ASTU ICT SMTP credentials (`INT-02`) required prior to staging/production activation of shared state or mail delivery.
4. **Production Database Prerequisites (`DEC-02` / `ACT-01` — `BLOCKED`):**
   - Outbound/IP-allowlisted read-only Atlas inspection (`evaluations`, `tasks`), fresh backup snapshot, **actual restoration drill into an isolated test cluster**, dry-run script check, and controlled maintenance-window Phase 04 index creation (`syncIndexes`) — strictly required **before any backfill or production schema/index cutover**.
5. **Production Deployment Authorization (`OWNER APPROVAL REQUIRED`):**
   - Formal release sign-off after Phase 04D/04E completion, replica-set transaction abort verification, peak campus load verification, security header verification, and `DEC-02` closure.

---

### B. Four-Tier Security Priority Classification Assessment

| Control / Remediation Area | Required Tier Classification | Architectural & Code Justification |
|---|---|---|
| **Authentication (`bcrypt`, `tokenVersion`), Server-Side Org Scope (`lib/authz.js`), Legacy `AUD-03` Math Protection, Phase 04 `privacy.js` Redaction, `autoIndex: false` Prod** | **Immediate Security Requirement *(Verified Active Baseline)*** | Protects active authentication, PII isolation, historical score integrity, and runtime Atlas stability across Phases 01–04C right now. Zero weakening permitted. |
| **`app/api/admin/audit-logs/route.js` (`L32`) Phase 04 `targetEntity` Filter Fix** | **Before Next Implementation Phase *(Pre-04D / Next Patch)*** | Phase 04B/04C **already persist** `EvaluationTemplate`, `EvaluationCycle`, and `EvaluationAssignment` audit logs; omitting them in the admin query whitelist blinds security audit filtering today. Low-risk single-file fix. |
| **Private `EvidenceStorageProvider` + Magic-Byte/MIME + SHA-256 + AV Scan Hook + `evaluatee` Peer-Evidence `403` Block + Multi-Step `approve-step` SoD** | **Before Next Implementation Phase *(Core Phase 04D Gate)*** | Required concurrently with any file attachment or submission execution endpoint so zero unauthenticated `public/` files or self-approved reviews can ever be saved (`DEC-04`, `THREAT-08`). |
| **Profile Photo Migration off Local Disk (`public/uploads/profiles` -> `ObjectStorageAdapter`), HTTP Security Headers (CSP, HSTS, `X-Frame-Options: DENY`), Distributed Rate Limiting (incl. `/api/auth/[...nextauth]` Login), Functional/Disabled `forgot-password` Flow, CSV Formula Escaping** | **Before Production Deployment *(Pre-Go-Live Hardening Gate)*** | Multi-replica container restarts wipe local uploads (`RSK-02`); unthrottled login enables brute force (`THREAT-01`); missing CSP/HSTS increases XSS/clickjacking blast radius; stubbed `forgot-password` confuses campus users; CSV export introduces Excel formula risk. |
| **Institutional SSO (`INT-01` SAML/OIDC), LDAP Sync (`INT-04`), HRIS Payroll Sync (`INT-03`), Registrar/SIS Integration (`INT-06` gated by `DEC-08`)** | **Long-Term Enhancement** | Optional institutional ecosystem automations requiring external ASTU ICT APIs & governance charters; standalone Credentials auth + Admin HR console remain fully functional without them. |

---

### C. Database & Recovery Gate Verification (`DEC-02` & `ACT-01`)
Confirmed across Docs 01, 07, 11, 13, 14, and 15:
- `DEC-02` and `ACT-01` remain strictly **`BLOCKED`** (`MongoServerSelectionError` / port `27017` `ETIMEDOUT`; backup restoration **UNVERIFIED**).
- Zero production Atlas access, migrations, backfills, or `syncIndexes()` calls occurred, and `phase04a_owner_decision_register.md` §4 & `phase04a_implementation_roadmap.md` §0 remain unmodified and honored.
- Legacy `v1` documents stay protected behind `{ schemaVersion: { $ne: 2 } }` query isolation.

---

### D. Representative End-to-End Traceability Audit (All Domains)

| Domain | Sample Traced Path | Trace Status & Audit Observation |
|---|---|---|
| **1. IAM (`FR-IAM-02` / `03`)** | `FR-IAM-02` -> `BR-01` -> `POST /api/auth/register` -> `User` -> `SEC-01`/`SEC-10` -> `security-auth.test.mjs` #6 -> `15/15 PASS` | **Complete (`VERIFIED FACT`)**. *(Gap: `FR-IAM-04` forgot-password UI stub traced honestly as `NOT IMPLEMENTED`.)* |
| **2. Employee (`FR-EMP-04`)** | `FR-EMP-04` -> `BR-03` -> `PATCH /api/admin/employees/[id]` -> `User` (`isActive`, `tokenVersion`) -> `SEC-01` -> `phase03` #14–15 -> `PASS` | **Complete (`VERIFIED FACT`)**. |
| **3. Org (`FR-ORG-02` / `04`)** | `FR-ORG-04` -> `BR-07` -> `PATCH /api/admin/employees/[id]` -> `Department`/`Team`/`EmploymentAssignment` -> `SEC-02` -> `phase02` #7–8, `phase03` #16 -> `PASS` | **Complete (`VERIFIED FACT`)**. |
| **4. Self-Service (`FR-ESS-03`)** | `FR-ESS-03` -> `BR-17`/`18` -> `CustomGoalsManager` + `PUT /goals` -> `EvaluationAssignment.customGoals` -> `SEC-03` (`403` SoD) -> `phase04b` #4, `phase04c` #2, Chrome E2E -> `PASS` | **Complete (`VERIFIED FACT`)**. |
| **5. Evaluations (`FR-EVL-01` / `06`)** | `FR-EVL-01` -> `BR-10..12` -> `admin/templates` + `POST /publish` -> `EvaluationTemplate` -> `SEC-06`/`08` -> `phase04b` #2, `scoringEngine` #2, Chrome E2E -> `PASS` | **Complete (`VERIFIED FACT`)**. |
| **6. Phase 04D Eval (`FR-EVL-09`)** | `FR-EVL-09` -> `BR-15`/`17`/`20` -> Planned `approve-step` -> `EvaluationAssignment` + `Evaluation` -> `SEC-03` -> Planned Phase 04D SoD suite | **Complete Target Trace (`NOT IMPLEMENTED` / `NOT AUTHORIZED`)**. |
| **7. Evidence (`FR-EVD-04`)** | `FR-EVD-04` -> `BR-21` -> Planned `/api/evaluation-evidence/[id]` -> `EvaluationEvidence` (`DR-11`) -> `SEC-07` / `THREAT-08` -> Planned IDOR test | **Complete Target Trace (`NOT IMPLEMENTED` / `ACT-02`)**. |
| **8. Reporting (`FR-REP-05` / `REP-06`)** | `FR-REP-05`/`REP-06` -> `BR-21`/`22` -> Legacy `generate-pdf` (`501`) / Planned `/export` -> `EvaluationAssignment` -> `SEC-04`/`THREAT-09` -> Planned Ge'ez PDF test | **Broken Link in Doc 12:** Doc 12 cited `FR-REP-01..08` (`FR-REP-07`/`08` do not exist; `REP-07`/`08` do) (`COR-BP-02`). |
| **9. Integrations (`INT-06`)** | `INT-06` -> `BR-13` (`DEC-08`) -> `EvaluationCycle` (`enableStudentEvaluation: false`) -> `phase04b` #3 (`422` block) | **Dangling Ref in Doc 12:** Doc 12 cited `SEC-12` (Doc 8 defines only `SEC-01..10`) (`COR-BP-02`). |
| **10. Database (`NFR-DAT-05` / `DR-01..12`)** | `FR-EMP-07` cites `DR-01`, Doc 7 defines `DR-08..12` | **Missing Link (`COR-BP-05`):** Doc 7 §1 omits explicit `DR-01`–`DR-07` ID tags despite `master_system_requirements.md` counting `DR: 12`. Also `OPS-01`–`08` lack explicit IDs in Doc 3/11 (`COR-BP-01`). |
