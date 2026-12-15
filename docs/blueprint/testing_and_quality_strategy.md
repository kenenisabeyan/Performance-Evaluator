# Testing and Quality Assurance Strategy (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-11`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-01`)  
**Covers:** Part 8 (`QA-01`–`QA-10`; `10` total QA disciplines) — Isolated Multi-Tier Verification Strategy (Unit through Backup Restoration & Disaster Recovery; operational deployment/DR controls cross-referenced cleanly to `NFR-AVL-01..05`, `NFR-SEC-04/06/07`, and `FR-ADM-04`).  
> **Revision History:** `v1.0` (2026-12-15) initial strategy -> `v1.1` (2026-12-15) aligned §3 taxonomy reconciliation (`QA-01`–`QA-10` = `10` active QA requirements; zero phantom `OPS-*` duplicates added).  
> **Strict Testing Rule:** All automated & browser testing MUST run exclusively against ephemeral local MongoDB `8.0` instances (ports `27029`–`27032`) using synthetic accounts only—never production MongoDB Atlas or real employee PII.

---

## 1. Current Verified Test Inventory (`VERIFIED FACT`)

| Suite / Tool | Isolation Boundary | Latest Verified Count & Status | Primary File |
|---|---|---|---|
| ESLint Static Check | Repository static code (`npm run lint`) | **PASS** (`0` warnings/errors, exit `0`) | Root config |
| Next.js Production Build | Full compilation, lint/type check & route traces (`npm run build`) | **PASS** (`75/75` static pages, exit `0`) | Build log |
| Phase 01 Security & Auth | Mocked DB/session (`tests/security-auth.test.mjs`) | **15 / 15 PASS** | [security-auth.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/security-auth.test.mjs) |
| Phase 02 Data Architecture | Ephemeral MongoDB `8.0` port `27029` + `__TEST_SESSION__` | **18 / 18 PASS** | [phase02-data-architecture.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase02-data-architecture.test.mjs) |
| Phase 03 Employee & Org | Ephemeral MongoDB `8.0` port `27030` + `__TEST_SESSION__` | **22 / 22 PASS** | [phase03-employee-org.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase03-employee-org.test.mjs) |
| Phase 04B Scoring Engine | Pure unit tests + `autoIndex: false` check | **9 / 9 PASS** | [phase04b-scoring-engine.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs) |
| Phase 04B Core & Concurrency | Ephemeral MongoDB `8.0` port `27031` + parallel races | **8 / 8 PASS** | [phase04b-evaluation-integration.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs) |
| Phase 04C UI Contracts | Ephemeral MongoDB `8.0` port `27032` + route/hygiene checks | **3 / 3 PASS** (`Total: 75/75`) | [phase04c-ui-contracts.test.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04c-ui-contracts.test.mjs) |
| Phase 04C Chrome Browser E2E | Isolated headless `chrome.exe` + `next start -p 3005` + ephemeral `mongod.exe` (`27031`) | **14 / 14 PASS** (`Desktop/Tablet/Mobile`) | Preserved artifacts (`phase04c_browser_*.png`) |

---

## 2. Target Multi-Tier Testing Requirements (`QA-01`–`QA-10`)

| ID | Test Discipline | Scope & Positive / Negative / Adversarial Cases | Status Label | Tooling & Isolation Strategy | Acceptance Criteria |
|---|---|---|---|---|---|
| `QA-01` | **Unit Testing** | Pure domain math (`roundHalfUp`, `normalizeRawRating` bounds/steps, custom-goal weights, client-weight rejection, CSV escaping, filename magic-bytes). | `VERIFIED FACT` (`9/9` Phase 04B) + `NOT IMPLEMENTED` (Phase 04D/04E helpers) | Node `--test` zero-DB pure tests | `100%` pass on edge/NaN/boundary decimals; `0` mocked tautologies. |
| `QA-02` | **API & Integration Testing** | Full App Router handlers persisted into real MongoDB `8.0`: onboarding, transfers, template publish/clone, cycle gating, goal locking, draft save, submit, approve-step, finalize, appeal. | `VERIFIED FACT` (`51/51` DB integration) + `NOT IMPLEMENTED` (Phase 04D/04E) | Isolated `mongod.exe` per suite (`syncIndexes()`) | Verified persisted DB state alongside exact HTTP status codes (`400/401/403/404/409/422`). |
| `QA-03` | **Authorization & Security Testing** | IDOR cross-department probes (`School of Humanities` vs `COEEC`), teamless `team-leader` (`403`), SoD self-approval by admin/manager/emp (`403`), evaluatee peer-evidence block (`403`), blind self-draft mask, spoofed magic-bytes upload (`422`), session invalidation (`tokenVersion`). | `VERIFIED FACT` (Phases 01–04C) + `NOT IMPLEMENTED` (Phase 04D evidence/step-approval & 04E export) | Positive + negative adversarial suites per route | Zero privilege escalation or PII leakage in negative test matrix. |
| `QA-04` | **Concurrency & Database Integrity** | Parallel `Promise.all` assignment enrollment, simultaneous draft/submit race (`E11000` -> `409`), stale `lockVersion` (`VersionError` -> `409`), rejected replacement (`superseded: true`), MongoDB replica-set transaction rollback abort test. | `VERIFIED FACT` (Standalone parallel & `VersionError`) / `TECHNICAL RECOMMENDATION` (Replica-set staging txn abort) | Parallel HTTP/API calls + staging MongoDB Replica Set | Duplicates rejected cleanly at DB index level; aborted replica-set txn writes `0` partial records. |
| `QA-05` | **Regression Testing** | All `75` Phase 01–04C tests + `AUD-03` legacy protection + `DEF-05`/`06`/`07`/`08` + silent-refresh non-unmounting assertions (`__goalInputEl` DOM stability). | `VERIFIED FACT` (`75/75` + Chrome E2E) | Mandatory pre-merge script | Zero removed/relaxed assertions; `100%` pass after final commit. |
| `QA-06` | **Browser E2E Testing** | Hydrated NextAuth login/logout, Admin/Employee/Team Leader/Delegated Manager portals, form error validation, reload persistence, console `pageerror === 0`, HTTP `5xx === 0`. | `VERIFIED FACT` (Phase 04C `14/14`) + `NOT IMPLEMENTED` (Phase 04D/04E workflows) | `playwright-core` + isolated Chrome `--user-data-dir` + `next start` | End-to-end flows succeed across all roles using compiled production build. |
| `QA-07` | **Responsive & Cross-Viewport Visual Testing** | Desktop (`1366×900`), Tablet (`768×1024`), Mobile (`390×844`): horizontal overflow (`scrollWidth <= innerWidth + 4px`), single header, drawer nav, table scroll containers. | `VERIFIED FACT` (Phase 04C pages) / `TECHNICAL RECOMMENDATION` (Legacy Phase 01–03 & 04D pages) | Playwright viewport matrix + visual screenshots | Zero clipped controls or unintentional page overflow across viewports. |
| `QA-08` | **Accessibility Testing (WCAG 2.2 AA)** | Keyboard-only `Tab` traversal, focus ring visibility, screen-reader names (`aria-label`), `<label htmlFor>`, color contrast (`>= 4.5:1`), `200%` zoom, Radix modal focus trapping. | `VERIFIED FACT` (Targeted Chrome checks) / `NOT IMPLEMENTED` (Automated `@axe-core/playwright` CI scan) | `@axe-core/playwright` (`TECHNICAL RECOMMENDATION`) + keyboard E2E | Zero Critical/Serious WCAG 2.2 AA violations in CI audit. |
| `QA-09` | **Performance, Load & Localization PDF Testing** | Peak campus launch (`500–5,000` users), concurrent `/save-draft`/`/submit` load test (`NFR-PRF-02`/`04`), Amharic Ge'ez + English PDF programmatic UTF-8 extraction (`COR-14`). | `NOT IMPLEMENTED` (Phase 04E / Staging Load) | `k6`/Artillery + `pdf-parse` UTF-8 text verification | Meets P95 targets; Amharic Ge'ez criteria extract cleanly from PDF without tofu glyphs. |
| `QA-10` | **Backup Restoration & Disaster Recovery Exercises** | Periodic mongodump/Atlas snapshot restore into isolated staging cluster (`DEC-02` gate) + app container failover/rollback drill (`NFR-AVL-04`/`05`). | `BLOCKED` (`DEC-02` unexecuted) / `INFRASTRUCTURE DEPENDENCY` | Staging MongoDB + documented restore checksum runbook | Verified collection counts match source snapshot and `/api/health` + smoke suite pass within RTO (`<= 4h`). |
