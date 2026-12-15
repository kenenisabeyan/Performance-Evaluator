# ASTU-EPMS — Master System Requirements Index & Engineering Baseline

**Document ID:** `ASTU-EPMS-BP-01`  
**Institution:** Adama Science and Technology University (ASTU), Ethiopia  
**Date:** 2026-12-15  
**Execution Mode:** Read-Only Architecture & Requirements Engineering (No Phase 04D implementation, no code/DB edits)  

---

## 1. Governance Baseline & Mandatory Labels

| Governance Control | Authoritative Status | Evidence Source |
|---|---|---|
| **Phases 01–03** | `VERIFIED FACT` (Closed) | [phase03_final_verification_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase03_final_verification_report.md) |
| **Phase 04A (`v2.0`) & Phase 04B** | `VERIFIED FACT` (Conditionally Approved) | [phase04b_final_verification_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04b_final_verification_report.md) |
| **Phase 04C (Evaluation Management UI)** | `VERIFIED FACT` (`APPROVED — CLOSED`) | [phase04c_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04c_final_readiness_report.md) |
| **Phase 04D (Execution, Evidence, Appeals)** | `NOT AUTHORIZED` (`ON HOLD`) | [phase04a_implementation_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_implementation_roadmap.md) |
| **Phase 04E (Analytics, Multilingual Exports, Migration)** | `NOT AUTHORIZED` (`ON HOLD`) | [phase04a_implementation_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_implementation_roadmap.md) |
| **`DEC-02` Production Atlas Inspection & Backfill** | `BLOCKED` | Network/IP allowlist timeout (`ETIMEDOUT` port `27017`); backup restoration unverified |
| **ASTU HR Policies (`REQ-01`–`REQ-17`)** | `ASTU HR CONFIRMATION REQUIRED` | Unconfigured defaults (`performanceBands: []`, `approvalChainTemplate: []`, `appealConfig.enabled: false`, `enableStudentEvaluation: false`) |
| **Production DB Modifications / Index Sync** | `NOT AUTHORIZED` | `autoIndex: false` in [lib/mongodb.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js) under `NODE_ENV === 'production'` |

### Standard Classification Labels Used Across Blueprint Documents
1. `VERIFIED FACT` — Directly observed in current repository code, schemas, test execution (`75/75` tests), lint (`0`), build (`75/75` static pages), or Chrome E2E (`14/14`).
2. `TECHNICAL RECOMMENDATION` — Proposed engineering architecture, target SLO, schema addition, or operational hardening not yet approved or implemented.
3. `ASTU HR CONFIRMATION REQUIRED` — Institutional rule, weight, classification, scale, calendar, or policy that cannot be inferred or invented by engineering.
4. `OWNER APPROVAL REQUIRED` — Milestone gate, dependency addition, or privilege change requiring formal project-owner sign-off.
5. `INFRASTRUCTURE DEPENDENCY` — Hosting, Atlas connectivity, S3/object storage, Redis, SMTP, or antivirus service external to application code.
6. `BLOCKED` — Currently prevented by an unresolved technical or access gate (`DEC-02`).
7. `NOT IMPLEMENTED` — Specified target capability not yet built in codebase.
8. `NOT AUTHORIZED` — Explicitly prohibited or on hold until separate owner approval (`Phase 04D`, `Phase 04E`, production DB mutations).

---

## 2. Verified Technology Stack (`VERIFIED FACT`)

| Layer | Technology & Version | Verified Evidence |
|---|---|---|
| **Framework & Runtime** | Next.js `15.4.5` (App Router), React `19.1.0`, JavaScript / JSX | [package.json](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/package.json) |
| **Authentication** | NextAuth `4.24.11` Credentials/JWT (`bcryptjs` `2.4.3`, `tokenVersion` revocation) | [lib/authOptions.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js), [middleware.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/middleware.js) |
| **Persistence** | MongoDB + Mongoose `8.17.2` (11 models; `autoIndex: false` in production) | [lib/mongodb.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/mongodb.js), `models/*.js` |
| **UI & Typography** | Tailwind CSS v4, Radix UI (`dialog`, `dropdown-menu`, `separator`, `slot`), Lucide Icons, local Geist fonts (`next/font/local`) | [app/layout.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/layout.js), [app/globals.css](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/globals.css) |
| **Legacy Export & Upload** | Client-side `jspdf` `3.0.1` + `html2canvas` `1.4.1`; `sharp` `0.33.5`, local magic-byte avatar upload (`2MB`) | [lib/upload.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js), [app/employee/employee-result/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx) |
| **Dev Quality & E2E** | ESLint `9`, Node built-in test runner (`75/75`), `playwright-core` `1.66.0` (devDependency only) | [package.json](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/package.json), `tests/*.test.mjs` |

---

## 3. Master Requirements Domain Index

| Prefix | Domain | Count | Authoritative Companion Document |
|---|---|---|---|
| `FR-IAM`, `FR-EMP`, `FR-ORG`, `FR-ESS`, `FR-EVL`, `FR-REP`, `FR-NTF`, `FR-EVD`, `FR-ADM` | Functional Requirements (9 domains) | 60+ | [functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/functional_requirements_specification.md) |
| `NFR-SEC`, `NFR-PRF`, `NFR-SCL`, `NFR-AVL`, `NFR-DAT`, `NFR-MNT` | Non-Functional Requirements | 39 | [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) |
| `UX`, `A11Y`, `L10N` | Usability, WCAG 2.2 AA & Localization | 21 | [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) |
| `BR` | Institutional & Technical Business Rules | 22 | [business_rules_catalog.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/business_rules_catalog.md) |
| `UR` | User Actors, Auth Roles & Scoped Permissions | 6 | [user_roles_and_permissions_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/user_roles_and_permissions_matrix.md) |
| `DR` | Data Ownership, Models & Migration Gates | 12 | [database_and_data_architecture_assessment.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/database_and_data_architecture_assessment.md) |
| `SEC`, `THREAT` | Security Architecture & STRIDE Threat Model | 12 | [security_threat_model.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/security_threat_model.md) |
| `INT` | API Contracts & External Integrations | 6 | [api_and_integration_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/api_and_integration_requirements.md) |
| `REP` | Reporting, Analytics & Export Controls | 8 | [reporting_and_analytics_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/reporting_and_analytics_specification.md) |
| `OPS`, `QA` | Operational Readiness & Quality Assurance | 18 | [testing_and_quality_strategy.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/testing_and_quality_strategy.md) |
| `GOV` | Institutional Governance, Decisions & Gates | 8 | [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) |

---

## 4. Document Suite Map ([docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/))

1. [master_system_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_system_requirements.md) — Baseline index, taxonomy, and suite map.
2. [functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/functional_requirements_specification.md) — `FR-*` specifications across all 10 functional areas.
3. [non_functional_requirements_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/non_functional_requirements_specification.md) — `NFR-*`, `UX-*`, `A11Y-*`, `L10N-*`, `OPS-*` specifications.
4. [business_rules_catalog.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/business_rules_catalog.md) — `BR-*` catalog distinguishing verified engine rules vs HR policy gates.
5. [user_roles_and_permissions_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/user_roles_and_permissions_matrix.md) — `UR-*` 3-role RBAC + delegated organizational scope matrix.
6. [system_workflows_and_use_cases.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/system_workflows_and_use_cases.md) — 12-attribute operational use cases & Mermaid sequence/state diagrams.
7. [database_and_data_architecture_assessment.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/database_and_data_architecture_assessment.md) — `DR-*` schema audit, legacy isolation, and `DEC-02` migration gates.
8. [security_threat_model.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/security_threat_model.md) — `SEC-*` controls & STRIDE attack-surface analysis.
9. [api_and_integration_requirements.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/api_and_integration_requirements.md) — API conventions & `INT-*` proposed institutional interfaces.
10. [reporting_and_analytics_specification.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/reporting_and_analytics_specification.md) — `REP-*` privacy-preserving analytics, PDF/CSV, and remediation plan.
11. [testing_and_quality_strategy.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/testing_and_quality_strategy.md) — `QA-*` multi-tier automated, E2E, WCAG, load, and DR test plan.
12. [requirements_traceability_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/requirements_traceability_matrix.md) — End-to-end evidence matrix distinguishing verified vs missing/blocked items.
13. [implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) — Dependency-aware roadmap for Phase 04D/04E respecting hold gates.
14. [risks_assumptions_and_open_decisions.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/risks_assumptions_and_open_decisions.md) — `GOV-*`, risk register, assumptions, and open HR/Infra/Owner decisions.
15. [master_blueprint_review_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/master_blueprint_review_report.md) — Executive Q1–Q9 engineering report & blueprint readiness verdict.
