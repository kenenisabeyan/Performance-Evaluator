# ASTU-EPMS — Master Blueprint Final Acceptance Matrix

**Document ID:** `ASTU-EPMS-IR-03`  
**Audit Date:** 2026-12-15  
**Companion Deliverables:**  
- [master_blueprint_independent_review.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_independent_review.md) (`ASTU-EPMS-IR-01`)  
- [master_blueprint_corrections_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/master_blueprint_corrections_register.md) (`ASTU-EPMS-IR-02`)  
**Verdict:** **`CONDITIONALLY APPROVED`**

---

## 1. Document-by-Document Blueprint Acceptance Matrix (All 15 Files)

All 15 specifications in [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/) were audited strictly in read-only mode without modifying any blueprint file, source file, model, dependency, or database.

| # | Blueprint Document | Defined Identifiers | Accuracy vs Code & Governance (`01`–`04C`) | Identified Discrepancies | Document Status |
|---|---|---|---|---|---|
| 1 | [master_system_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_system_requirements.md) | Index / Governance (`REQ-01`–`17` summary) | High — governance holds & architecture baseline accurate | `COR-BP-01` (§3 count & prefix inaccuracies: `FR` `57` not `60+`, `NFR` `36` not `39`, `UX/A11Y/L10N` `12` not `21`, `SEC/THREAT` `22` not `12`, missing `API` & `NFR-PRV`); `COR-BP-07` (`REQ-18` clarification) | **Conditionally Accepted** *(Update summary counts in `v1.1`)* |
| 2 | [functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/functional_requirements_specification.md) | `57` (`FR-IAM-01..08`, `FR-EMP-01..07`, `FR-ORG-01..05`, `FR-ESS-01..05`, `FR-EVL-01..12`, `FR-REP-01..06`, `FR-NTF-01..04`, `FR-EVD-01..05`, `FR-ADM-01..05`) | High — `VERIFIED FACT` & `NOT IMPLEMENTED` states match repository | Minor dependency ref to undefined `DR-01` (`COR-BP-05`) | **Conditionally Accepted** *(Resolves when `DR-01` tagged)* |
| 3 | [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) | `48` (`36` `NFR-*` + `12` `UX/A11Y/L10N`) | High — measurable bounds & privacy/a11y realities match code | `COR-BP-06` (`NFR-PRF-04` batch timeout/deployment host caveat; `NFR-AVL-01` `/api/health` tie-in); `COR-BP-01` (`OPS-01..08` unnumbered) | **Conditionally Accepted** *(Clarify in `v1.1`)* |
| 4 | [business_rules_catalog.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/business_rules_catalog.md) | `21` (`BR-01..08`, `BR-10..22`) | High — zero ASTU HR policy assumptions; Phase 04B/04C guards exact | `COR-BP-01` (`BR-09` numbering skipped, total is `21` vs `22`) | **Conditionally Accepted** *(Fill/mark `BR-09` in `v1.1`)* |
| 5 | [user_roles_and_permissions_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/user_roles_and_permissions_matrix.md) | `6` (`UR-01..06`) | Exact — strictly preserves `3` JWT roles + delegated manager distinction | None | **Accepted** |
| 6 | [system_workflows_and_use_cases.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/system_workflows_and_use_cases.md) | `UC-*` + Mermaid State & Sequence Diagrams | High — matches `authz.js`, `privacy.js`, `Evaluation` v2 state flow & SoD | None | **Accepted** |
| 7 | [database_and_data_architecture_assessment.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/database_and_data_architecture_assessment.md) | `5` explicit (`DR-08..12`) | High — `autoIndex: false`, `schemaVersion` isolation & `DEC-02` accurate | `COR-BP-05` (missing explicit `DR-01..07` tags despite `FR-EMP-07` citing `DR-01`) | **Conditionally Accepted** *(Add `DR-01..07` IDs in `v1.1`)* |
| 8 | [security_threat_model.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/security_threat_model.md) | `22` (`SEC-01..10`, `THREAT-01..12`) | High — accurately reflects `audit-logs L32`, CSP/HSTS, Redis RL, SoD, uploads | `COR-BP-03` (needs 4-tier urgency classification table); `COR-BP-02` (`SEC-12` missing vs RTM) | **Conditionally Accepted** *(Add 4-tier table in `v1.1`)* |
| 9 | [api_and_integration_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/api_and_integration_requirements.md) | `10` (`API-01..04`, `INT-01..06`) | High — envelopes, `409 VersionError`, `501` PDF, `422` student guard match | `COR-BP-01` (`API-01..04` omitted from Doc 01 §3 prefix list) | **Accepted** *(Doc 01 index update only)* |
| 10 | [reporting_and_analytics_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/reporting_and_analytics_specification.md) | `8` (`REP-01..08`) | High — exposes stubbed legacy PDF/`admin/reports`/`peer-and-self-report` cleanly | `COR-BP-02` (Doc 12 referenced non-existent `FR-REP-07/08` alongside `REP-01..08`) | **Accepted** *(Doc 12 fix only)* |
| 11 | [testing_and_quality_strategy.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/testing_and_quality_strategy.md) | `10` (`QA-01..10`) | High — `75/75` unit/integration, `14/14` Chrome E2E, isolated DB gate accurate | `COR-BP-01` (`0` explicit `OPS-01..08` IDs defined despite Doc 01 `OPS, QA: 18`) | **Conditionally Accepted** *(Add `OPS-01..08` IDs in `v1.1`)* |
| 12 | [requirements_traceability_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/requirements_traceability_matrix.md) | Cross-Reference Matrix | Partial — accurate on existing Phases 01–04C routes & tests | **`COR-BP-02` (High):** dangling `SEC-12` (`L23`) & `FR-REP-07/08` (`L20`), omits `FR-ORG-05` (`L14`), lacks row granularity for `NFR-*`/`QA-*`/`OPS-*`/`FR-ADM-03` | **Correction Required (`v1.1`)** |
| 13 | [implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) | Phased Roadmap + Governance Gates | High — preserves Phase 04D/04E holds, `DEC-02`, and `ACT-01..04` | `COR-BP-03` (4-tier security urgency mapping) & `COR-BP-04` (5-layer dev vs policy vs DB split) | **Conditionally Accepted** *(Refine sequencing tables in `v1.1`)* |
| 14 | [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) | `16` (`GOV-01..08`, `RSK-01..08`) + `DEC`/`REQ` | Exact — zero unapproved assumptions; `DEC-02` & `REQ-01..17` faithful | `COR-BP-04` (cross-reference dev vs institutional pilot split) | **Accepted** |
| 15 | [master_blueprint_review_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_blueprint_review_report.md) | Synthesis Report (`ASTU-EPMS-BP-15`) | High — accurate 9-question synthesis and strict governance boundaries | Internal verdict (`BLUEPRINT APPROVED`) superseded by this independent review (`CONDITIONALLY APPROVED`) pending `COR-BP-01`–`07` | **Superseded by IR Verdict (`CONDITIONALLY APPROVED`)** |

---

## 2. Domain & Governance Acceptance Matrix

| Domain / Scope | Requirement Scope | Current Code & Evidence Status | Institutional / Infra Blocker | Blueprint Acceptance Status |
|---|---|---|---|---|
| **IAM & Session Security** | `FR-IAM-01..08`, `SEC-01`, `SEC-10`, `UR-01..06` | Implemented (`VERIFIED FACT`, `security-auth.test.mjs` `15/15`); `FR-IAM-04` (`forgot-password`) stubbed | `INT-02` (SMTP) + login throttling before Prod | **Accepted Baseline** *(Forgot-password + login RL gated before Prod)* |
| **Employee Onboarding & Lifecycle** | `FR-EMP-01..07`, `BR-02..05` | Implemented (`phase02`, `phase03` tests, `DEF-06` populated refs); avatars on local disk | `ACT-02` / `INT-05` shared object storage before Prod scaling (`RSK-02`) | **Accepted Baseline** *(Requires `DR-01` ID tag + Pre-Prod avatar migration)* |
| **Organizational Hierarchy & Delegation** | `FR-ORG-01..05`, `BR-06..08`, `SEC-02` | Implemented (`ancestors[]`, `withTransaction`, delegated `Department.manager` / `Team.leader`) | None for baseline; `FR-ORG-05` omitted from Doc 12 RTM | **Conditionally Accepted** *(Add `FR-ORG-05` row to Doc 12)* |
| **Employee Self-Service & Dossier UI** | `FR-ESS-01..05`, `UX-01..04`, `A11Y-01..04` | Implemented & verified (`14/14` Chrome E2E, desktop/tablet/mobile responsive, silent-refresh fixed) | Full `axe-core` audit (`A11Y-04`) queued in QA pipeline | **Accepted Baseline** |
| **Evaluation Templates, Cycles & Scoring Engine** | `FR-EVL-01..07`, `BR-10..13`, `BR-18`, `SEC-06`, `SEC-08` | Implemented (`scoringEngine.js`, `409` concurrency, `422` `DEC-08` guard, `75/75` tests) | **HR Policy (`REQ-01`–`10`)** gates institutional templates/cycles (`Gate 2` unrequired for existing `04B/04C`) | **Accepted Baseline** |
| **Evaluation Execution, Approvals & Appeals** | `FR-EVL-08..12`, `BR-14..17`, `BR-19..20`, `SEC-03` | **`NOT IMPLEMENTED` / `NOT AUTHORIZED`** (Phase 04D On Hold) | **Gate 2 Owner Approval** for isolated dev; **`REQ-07`/`09`/`11`** for live campus pilot | **Target Architecture Approved *(Phase 04D On Hold)*** |
| **Private Evaluation Evidence & Notifications** | `FR-EVD-01..05`, `FR-NTF-01..04`, `THREAT-08`, `DR-11` | **`NOT IMPLEMENTED` / `NOT AUTHORIZED`** (Phase 04D On Hold) | **Gate 2** + **`ACT-02`** storage adapter contract (dev/prod) + AV hook | **Target Architecture Approved *(Phase 04D On Hold)*** |
| **Reporting, Analytics & Ge'ez Exports** | `FR-REP-01..06`, `REP-01..08`, `L10N-01..04` | Legacy PDF returns `501`; `admin/reports` & `peer-and-self-report` stubbed; Phase 04E On Hold | **Gate 3 Owner Approval** + **`ACT-03`** (`pdfkit`/fonts) + **`REQ-14`/`17`** | **Conditionally Accepted** *(Fix `FR-REP-07/08` dangling ref in Doc 12)* |
| **Administration, Audit Logs & Health** | `FR-ADM-01..05`, `SEC-05`, `NFR-AVL-01..05` | Immutable `AuditLog` active; **`audit-logs L32` missing Phase 04 filter**; `/api/health` missing | Single-file patch for `audit-logs L32` before Phase 04D (`COR-BP-03`) | **Conditionally Accepted** *(Track `audit-logs L32` pre-04D)* |
| **Production Database & Recovery (`DEC-02`)** | `DR-01..12`, `NFR-DAT-01..05`, `GOV-02`, `RSK-01` | **`BLOCKED`** — Atlas port `27017` `ETIMEDOUT`, backup restore unverified; `autoIndex: false` active | **Authorized Atlas IP/Inspection + Actual Restore Drill + Owner Gate (`ACT-01`)** | **Conditionally Accepted** *(Add `DR-01..07` IDs; `DEC-02` stays BLOCKED)* |

---

## 3. Five-Layer Prerequisite Separation Acceptance Matrix (`COR-BP-04`)

| Gate Layer | Required Prerequisites | What It Unlocks | What It Does **NOT** Require |
|---|---|---|---|
| **Layer 1: Blueprint `v1.1` Closure** | Owner approval to apply `COR-BP-01`–`COR-BP-07` edits to `docs/blueprint/` + re-run ID/RTM check | **APPROVED — BLUEPRINT CLOSED** | Production DB, HR policies, infrastructure spend |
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

- **Review Verdict:** **`CONDITIONALLY APPROVED.`**
- **Rationale:** All implemented technical facts, Phases 01–04C security & architectural boundaries, `DEC-01`–`DEC-09` protections, and Phase 04D/04E holds are verified accurate and faithful to the repository. Formal closure as `APPROVED — BLUEPRINT CLOSED` requires owner authorization to apply `COR-BP-01` through `COR-BP-07` in Blueprint `v1.1` (resolving dangling RTM links `SEC-12`/`FR-REP-07..08`, adding `FR-ORG-05` & `DR-01..07` & `OPS-01..08` identifiers, fixing `BR-09` & §3 count totals, embedding the 4-tier security schedule and 5-layer prerequisite separation, and clarifying `NFR-PRF-04`/`NFR-AVL-01` and `REQ-18`).
- **Held Boundaries Confirmed Intact:** Phase 04D & Phase 04E remain **`NOT AUTHORIZED — ON HOLD`**; **`DEC-02`** remains **`BLOCKED`**; zero edits were made to `docs/blueprint/`, source code, models, dependencies, or databases.
