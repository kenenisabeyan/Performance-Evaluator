# ASTU-EPMS — Master Blueprint Final Acceptance Matrix

**Document ID:** `ASTU-EPMS-IR-03`  
**Audit Date:** 2026-12-15 (`v1.0` -> `v1.1` Reconciled)  
**Companion Deliverables:**  
- [master_blueprint_independent_review.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_independent_review.md) (`ASTU-EPMS-IR-01`)  
- [master_blueprint_corrections_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_corrections_register.md) (`ASTU-EPMS-IR-02`)  
**Verdict:** **`APPROVED — BLUEPRINT v1.1 CLOSED.`** *(Documentation baseline ONLY; Phase 04D/04E remain `NOT AUTHORIZED — ON HOLD`, `DEC-02`/`REQ-18` remain `BLOCKED`.)*

---

## 1. Document-by-Document Blueprint Acceptance Matrix (All 15 Files)

All 15 specifications in [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/) were revised to **`v1.1`** under formal owner authorization covering `COR-BP-01` through `COR-BP-07` strictly without altering application source files, models, dependencies, or databases.

| # | Blueprint Document (`v1.1`) | Defined Identifiers | Accuracy vs Code & Governance (`01`–`04C`) | `v1.1` Resolution Applied | Document Status |
|---|---|---|---|---|---|
| 1 | [master_system_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_system_requirements.md) | Index / Governance (`REQ-01`–`18`) | Exact — governance holds & architecture baseline accurate | `COR-BP-01` & `COR-BP-07` applied (`§3` exact counts, `DEC-02`/`REQ-18` explicit gate) | **Accepted (`v1.1`)** |
| 2 | [functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/functional_requirements_specification.md) | `57` (`FR-IAM-01..08`, `FR-EMP-01..07`, `FR-ORG-01..05`, `FR-ESS-01..05`, `FR-EVL-01..12`, `FR-REP-01..06`, `FR-NTF-01..04`, `FR-EVD-01..05`, `FR-ADM-01..05`) | Exact — `VERIFIED FACT` & `NOT IMPLEMENTED` states match repository | `FR-EMP-07` ref to `DR-01` resolved cleanly via Doc 07 `§2.1` | **Accepted (`v1.1`)** |
| 3 | [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) | `48` (`36` `NFR-*` + `12` `UX/A11Y/L10N`) | Exact — measurable bounds & privacy/a11y realities match code | `COR-BP-01` (`§4.4` heading cleaned) & `COR-BP-06` (`NFR-PRF-04` host/timeout + `NFR-AVL-01` `/api/health`) | **Accepted (`v1.1`)** |
| 4 | [business_rules_catalog.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/business_rules_catalog.md) | `22` slots (`21` active `BR-01..08`, `10..22`; `BR-09` `[RESERVED]`) | Exact — zero ASTU HR policy assumptions; Phase 04B/04C guards exact | `COR-BP-01` (`BR-09` explicitly documented as reserved slot without inventing policy) | **Accepted (`v1.1`)** |
| 5 | [user_roles_and_permissions_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/user_roles_and_permissions_matrix.md) | `6` (`UR-01..06`) | Exact — strictly preserves `3` JWT roles + delegated manager distinction | Preserved cleanly (`v1.0` Baseline valid) | **Accepted (`v1.1`)** |
| 6 | [system_workflows_and_use_cases.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/system_workflows_and_use_cases.md) | `10` (`UC-01..10`) + Mermaid State & Sequence Diagrams | Exact — matches `authz.js`, `privacy.js`, `Evaluation` v2 state flow & SoD | `COR-BP-01` (`UC-10` split to dedicated `###` heading -> `10/10`) | **Accepted (`v1.1`)** |
| 7 | [database_and_data_architecture_assessment.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/database_and_data_architecture_assessment.md) | `12` (`DR-01..07` verified + `DR-08..12` additive) | Exact — `autoIndex: false`, `schemaVersion` isolation & `DEC-02`/`REQ-18` accurate | `COR-BP-05` & `COR-BP-07` (`§2.1` adds `DR-01..07` + explicit `DEC-02`/`REQ-18` link) | **Accepted (`v1.1`)** |
| 8 | [security_threat_model.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/security_threat_model.md) | `22` (`SEC-01..10`, `THREAT-01..12`) | Exact — accurately reflects `audit-logs L32`, CSP/HSTS, Redis RL, SoD, uploads | `COR-BP-01` (`L4` subtitle range fixed) & `COR-BP-03` (§3 4-Tier Security Schedule added) | **Accepted (`v1.1`)** |
| 9 | [api_and_integration_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/api_and_integration_requirements.md) | `10` (`API-01..04`, `INT-01..06`) | Exact — envelopes, `409 VersionError`, `501` PDF, `422` student guard match | `API` & `INT` counts (`10`) indexed cleanly in Doc 01 §3 | **Accepted (`v1.1`)** |
| 10 | [reporting_and_analytics_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/reporting_and_analytics_specification.md) | `8` (`REP-01..08`) | Exact — exposes stubbed legacy PDF/`admin/reports`/`peer-and-self-report` cleanly | Cross-mapped cleanly as `FR-REP-01..06` + `REP-01..08` in Doc 12 `v1.1` | **Accepted (`v1.1`)** |
| 11 | [testing_and_quality_strategy.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/testing_and_quality_strategy.md) | `10` (`QA-01..10`) | Exact — `75/75` unit/integration, `14/14` Chrome E2E, isolated DB gate accurate | `COR-BP-01` (`v1.1` ops cross-ref aligned without phantom `OPS-*` counts) | **Accepted (`v1.1`)** |
| 12 | [requirements_traceability_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/requirements_traceability_matrix.md) | Granular Cross-Reference Matrix (`100%` Active Coverage) | Exact — `DanglingCount=0`, `MissingInRTMCount=0` across all active IDs | `COR-BP-02` applied cleanly (`FR-ORG-05` + individual `FR`/`NFR`/`UX`/`A11Y`/`L10N`/`API`/`INT`/`QA`/`GOV`/`RSK` rows; zero dangling refs) | **Accepted (`v1.1`)** |
| 13 | [implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) | Phased Roadmap + 5-Layer Model + Governance Gates | Exact — preserves Phase 04D/04E holds, `DEC-02`/`REQ-18`, and `ACT-01..04` | `COR-BP-03`, `COR-BP-04` & `COR-BP-07` (`§1.1` 5-layer table + updated Mermaid + §4 security tiers) | **Accepted (`v1.1`)** |
| 14 | [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) | `16` (`GOV-01..08`, `RSK-01..08`) + `DEC`/`REQ` | Exact — zero unapproved assumptions; `DEC-02` & `REQ-01..18` faithful | `COR-BP-04` & `COR-BP-07` (`§4` aligned with 5-layer gates & `DEC-02`/`REQ-18`) | **Accepted (`v1.1`)** |
| 15 | [master_blueprint_review_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_blueprint_review_report.md) | Synthesis Report (`ASTU-EPMS-BP-15` `v1.1`) | Exact — accurate Q1–Q9 synthesis, `v1.1` counts, and explicit hold boundaries | Updated to `v1.1` Revision History & explicit `DOCUMENTATION BASELINE ONLY` closure gate | **Accepted (`v1.1`)** |

---

## 2. Domain & Governance Acceptance Matrix

| Domain / Scope | Requirement Scope | Current Code & Evidence Status | Institutional / Infra Blocker | Blueprint Acceptance Status |
|---|---|---|---|---|
| **IAM & Session Security** | `FR-IAM-01..08`, `SEC-01`, `SEC-10`, `UR-01..06` | Implemented (`VERIFIED FACT`, `security-auth.test.mjs` `15/15`); `FR-IAM-04` (`forgot-password`) stubbed | `INT-02` (SMTP) + login throttling before Prod | **Accepted Baseline** *(Forgot-password + login RL gated before Prod)* |
| **Employee Onboarding & Lifecycle** | `FR-EMP-01..07`, `BR-02..05` | Implemented (`phase02`, `phase03` tests, `DEF-06` populated refs); avatars on local disk; `DR-01` tagged in `v1.1` | `ACT-02` / `INT-05` shared object storage before Prod scaling (`RSK-02`) | **Accepted (`v1.1` — `DR-01` Reconciled; Pre-Prod Storage Gated)** |
| **Organizational Hierarchy & Delegation** | `FR-ORG-01..05`, `BR-06..08`, `SEC-02` | Implemented (`ancestors[]`, `withTransaction`, delegated `Department.manager` / `Team.leader`); `FR-ORG-05` added in Doc 12 `v1.1` | `admin/reports?type=departments` live headcount fix queued in Phase 04E | **Accepted (`v1.1` — `FR-ORG-05` Traced)** |
| **Employee Self-Service & Dossier UI** | `FR-ESS-01..05`, `UX-01..04`, `A11Y-01..04` | Implemented & verified (`14/14` Chrome E2E, desktop/tablet/mobile responsive, silent-refresh fixed) | Full `axe-core` audit (`A11Y-04`) queued in QA pipeline | **Accepted (`v1.1`)** |
| **Evaluation Templates, Cycles & Scoring Engine** | `FR-EVL-01..07`, `BR-10..13`, `BR-18`, `SEC-06`, `SEC-08` | Implemented (`scoringEngine.js`, `409` concurrency, `422` `DEC-08` guard, `75/75` tests) | **HR Policy (`REQ-01`–`10`)** gates institutional templates/cycles | **Accepted (`v1.1`)** |
| **Evaluation Execution, Approvals & Appeals** | `FR-EVL-08..12`, `BR-14..17`, `BR-19..20`, `SEC-03` | **`NOT IMPLEMENTED` / `NOT AUTHORIZED`** (Phase 04D On Hold) | **Gate 2 Owner Approval** for isolated dev; **`REQ-07`/`09`/`11`** for live campus pilot | **Target Architecture Approved (`v1.1` — Phase 04D On Hold)** |
| **Private Evaluation Evidence & Notifications** | `FR-EVD-01..05`, `FR-NTF-01..04`, `THREAT-08`, `DR-11` | **`NOT IMPLEMENTED` / `NOT AUTHORIZED`** (Phase 04D On Hold) | **Gate 2** + **`ACT-02`** storage adapter contract (dev/prod) + AV hook | **Target Architecture Approved (`v1.1` — Phase 04D On Hold)** |
| **Reporting, Analytics & Ge'ez Exports** | `FR-REP-01..06`, `REP-01..08`, `L10N-01..04` | Legacy PDF returns `501`; `admin/reports` & `peer-and-self-report` stubbed; Phase 04E On Hold; RTM `FR-REP-01..06` fixed in `v1.1` | **Gate 3 Owner Approval** + **`ACT-03`** (`pdfkit`/fonts) + **`REQ-14`/`17`** | **Accepted (`v1.1` — Phase 04E On Hold)** |
| **Administration, Audit Logs & Health** | `FR-ADM-01..05`, `SEC-05`, `NFR-AVL-01..05` | Immutable `AuditLog` active; **`audit-logs L32` missing Phase 04 filter** (tracked explicitly in RTM `v1.1` & Tier 2A); `/api/health` missing | Tier 2A patch for `audit-logs L32` before Phase 04D (`COR-BP-03`) | **Accepted (`v1.1` — Tier 2A Patch Tracked)** |
| **Production Database & Recovery (`DEC-02` / `REQ-18`)** | `DR-01..12`, `NFR-DAT-01..05`, `GOV-02`, `RSK-01` | **`BLOCKED`** — Atlas port `27017` `ETIMEDOUT`, backup restore unverified; `autoIndex: false` active; `DR-01..07` added in `v1.1` | **Authorized Atlas IP/Inspection + Actual Restore Drill + Owner Gate (`ACT-01`)** | **Accepted (`v1.1` — `DEC-02`/`REQ-18` Remains BLOCKED)** |

---

## 3. Five-Layer Prerequisite Separation Acceptance Matrix (`COR-BP-04`)

| Gate Layer | Required Prerequisites | What It Unlocks | What It Does **NOT** Require |
|---|---|---|---|
| **Blueprint `v1.1` Closure *(Completed 2026-12-15)*** | Owner approval applied `COR-BP-01`–`COR-BP-07` to `docs/blueprint/` + programmatic ID/RTM audit passed (`0` dups, `0` dangling) | **`APPROVED — BLUEPRINT v1.1 CLOSED.`** *(Docs only)* | N/A (`Phase 04D/04E` & `DEC-02` remain held) |
| **Layer 2: Isolated Phase 04D Dev** | **Gate 2 Owner Approval** + local/mock `EvidenceStorageProvider` contract (`ACT-02` dev interface) | Isolated local-DB implementation & testing of Phase 04D (`FR-EVL-08..12`, `FR-EVD`, `FR-NTF`, `audit-logs L32` fix) | Production Atlas (`DEC-02`) or finalized ASTU weights/grading rules (`REQ-01`–`17`) |
| **Layer 3: ASTU HR Institutional Config** | Official ASTU HR documentation for `REQ-01`–`REQ-17` (`GOV-01`) | Live configuration of official templates, weights, scales, approval chains, appeal rules & bilingual reports | Code changes to the policy-agnostic Phase 04 engine |
| **Layer 4: Production Infra & DB (`ACT-01` / `02`)** | `S3`-compatible private storage + AV hook (`ACT-02`), Redis (`NFR-SEC-06`), SMTP (`INT-02`), Atlas read-only inspection + tested backup restoration (`DEC-02` / `ACT-01`) | Staging replica-set/load testing, shared avatar migration, and controlled maintenance-window `syncIndexes` (`REQ-18`) | Live institutional employee onboarding prior to deployment sign-off |
| **Layer 5: Production Go-Live Auth** | Final Owner Release Sign-Off after Phase 04D/04E QA, security header verification (CSP/HSTS), and `DEC-02` closure | Production campus deployment & live ASTU evaluation cycle launch | N/A |

---

## 4. Four-Tier Security Control Acceptance Matrix (`COR-BP-03`)

| Control Item | Security Tier | Verification Evidence / Target Gate |
|---|---|---|
| Credentials `bcryptjs` + `tokenVersion` revocation, server-side `lib/authz.js` scoping, `privacy.js` blinding, `AUD-03` math fix, `autoIndex: false` prod | **Tier 1: Immediate *(Verified Active)*** | **Verified Active** (`75/75` automated tests, Phases 01–04C) |
| `app/api/admin/audit-logs/route.js` (`L32`) Phase 04 `targetEntity` whitelist fix | **Tier 2: Before Next Phase *(Pre-04D / Pre-Pilot)*** | Include as mandatory first task upon Gate 2 authorization |
| Private `EvidenceStorageProvider`, magic-byte/SHA-256/AV scan, peer-evidence `403` isolation, `/submit` & `/approve-step` SoD | **Tier 2: Before Next Phase *(Core Phase 04D)*** | Required concurrently inside Phase 04D PRs & integration suite |
| Avatar migration off ephemeral disk -> persistent storage (`RSK-02`), HTTP headers (CSP, HSTS, `X-Frame-Options`), Redis distributed RL (incl. NextAuth login), working/disabled `forgot-password`, CSV formula escaping | **Tier 3: Before Production Deployment** | Mandatory pre-go-live security gate prior to Layer 5 sign-off |
| University SSO (`INT-01`), LDAP/AD (`INT-04`), HRIS Payroll (`INT-03`), Registrar/SIS (`INT-06` under `DEC-08`) | **Tier 4: Long-Term Enhancement** | Post-baseline roadmap contingent on external ICT contracts & `DEC-08` |

---

## 5. Final Release & Verdict Sign-Off

- **Review Verdict:** **`APPROVED — BLUEPRINT v1.1 CLOSED.`**
- **Rationale:** All seven independent review discrepancies (`COR-BP-01` through `COR-BP-07`) have been cleanly reconciled in Blueprint `v1.1` while preserving the `v1.0` baseline and revision history. Programmatic validation confirms **0 duplicate IDs** across `221` defined slots (`220` active + `1` reserved `BR-09`), **`DanglingCount=0`**, and **`MissingInRTMCount=0`**.
- **Strict Authorization Boundaries Confirmed Intact:** Documentation approval closes the Blueprint `v1.1` specification ONLY. **Phase 04D** and **Phase 04E** remain **`NOT AUTHORIZED — ON HOLD`**; **`DEC-02` / `REQ-18`** remains **`BLOCKED`**; ASTU HR policies (`REQ-01`–`REQ-17`) remain **`ASTU HR CONFIRMATION REQUIRED`**; and zero application source files, models, dependencies, or databases were modified.
