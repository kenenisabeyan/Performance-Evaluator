# Non-Functional, Usability, Accessibility & Localization Specification (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-03`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-01` / `COR-BP-06`)  
**Covers:** Part 4 (`4.1`–`4.10`) — Security, Performance, Scalability, Availability & Operational Readiness, Data Integrity, Maintainability, Usability, WCAG 2.2 AA Accessibility, Localization & Privacy Governance (`36` `NFR-*` + `12` `UX`/`A11Y`/`L10N`).  
> **Revision History:** `v1.0` (2026-12-15) initial specification -> `v1.1` (2026-12-15) reconciled §4.4 heading cleanly (`NFR-AVL`), added realistic serverless vs dedicated Node host timeout & batch-worker clarification on `NFR-PRF-04` (`COR-BP-06`), and explicitly linked `NFR-AVL-01` to `/api/health`.

---

## 4.1 Security (`NFR-SEC`)

| ID | Requirement & Technical Baseline | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-SEC-01` | Credentials hashed using `bcryptjs` (salt rounds `>= 10`) once via `User` `pre('save')`, with direct password writes on `findOneAndUpdate`/`updateOne` blocked at schema hook layer. | `P0` | `VERIFIED FACT` | `User.js` | `security-auth.test.mjs` #7–8 | Stored DB hash matches plain password once via `bcrypt.compare`; direct update throws error. |
| `NFR-SEC-02` | Every protected API route invokes `requireAuth()` and checks resource ownership / organizational scope (`orgScope` / `orgSnapshot`) independently of Next.js middleware (`COR-04`). | `P0` | `VERIFIED FACT` | `lib/authz.js` | `phase04b` route audit & tests | Calling API routes directly with valid session for wrong unit/user returns `403`. |
| `NFR-SEC-03` | TLS 1.2+/HTTPS enforced in transit at edge/reverse proxy and MongoDB Atlas TLS encrypted storage at rest. | `P0` | `INFRASTRUCTURE DEPENDENCY` | Hosting / Atlas TLS | Deployment config review | Zero plaintext HTTP or unencrypted DB endpoints exposed in production. |
| `NFR-SEC-04` | Explicit HTTP security headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`) configured in `next.config.mjs` / `middleware.js` (`poweredByHeader: false` already active). | `P1` | `VERIFIED FACT` (`poweredByHeader: false`) / `NOT IMPLEMENTED` (Security Headers Gap) | [next.config.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs) | Automated response header assertion | HTTP responses include CSP, HSTS (prod), `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`. |
| `NFR-SEC-05` | Strict server-side input sanitization (`sanitizeString`, `escapeRegex`, `isValidObjectId`, Zod/explicit allowlists), Mongoose schema validation, and JSX auto-escaping against XSS/NoSQL injection. | `P0` | `VERIFIED FACT` | `lib/validation.js` | Integration & negative input tests | Regex injection characters escaped; malformed IDs return `400`; invalid enums return `422`. |
| `NFR-SEC-06` | Distributed rate limiting (replacing per-instance in-memory `Map` in `lib/rateLimit.js` when scaling >1 Node instance) protecting login, registration, password change, draft saves, and file uploads. | `P1` | `VERIFIED FACT` (In-memory `register`/`change-password`) / `TECHNICAL RECOMMENDATION` (Redis/distributed + `/login` & `/save-draft` coverage) | Redis / distributed store | Load / abuse rate-limit test | Exceeding configured request ceiling returns HTTP `429` + `Retry-After` uniformly across instances. |
| `NFR-SEC-07` | Secrets management: `MONGODB_URI` and `NEXTAUTH_SECRET` strictly sourced from runtime secret manager/environment variables with zero repo commits and startup validation if missing in production. | `P0` | `VERIFIED FACT` (`.env` usage) / `INFRASTRUCTURE DEPENDENCY` (Prod secret rotation) | Hosting environment | Secret scan + startup test | Zero hardcoded credentials in source; missing `NEXTAUTH_SECRET` fails startup cleanly. |
| `NFR-SEC-08` | Safe error responses via `handleApiError`: stack traces, Mongoose internals, and duplicate-key field dumps never returned to clients (`409`/`422`/`500` generic envelopes). | `P0` | `VERIFIED FACT` | `lib/authz.js` (`handleApiError`) | Unit/integration checks | Mongoose `VersionError` -> `409`, `11000` -> `409`, `ValidationError` -> `422`, internal error -> generic `500`. |
| `NFR-SEC-09` | Dependency vulnerability management via `npm audit` CI gate (`Critical`/`High` triage policy) and quarterly lockfile updates. | `P1` | `TECHNICAL RECOMMENDATION` | CI pipeline | `npm audit` log review | Zero unresolved known-exploitable critical advisories in production dependencies. |

---

## 4.2 Performance Targets (`NFR-PRF`)

> **Notice (`COR-BP-06`):** All numeric latency, throughput, and batch thresholds below are **`TECHNICAL RECOMMENDATION` engineering design targets**, **not** formally approved ASTU service-level commitments (`ASTU HR CONFIRMATION REQUIRED` / `OWNER APPROVAL REQUIRED` for peak university cohort sizing). Deployment hosting constraints (such as serverless `10s–15s` HTTP request limits vs dedicated Node.js LTS processes) govern batch execution design cleanly without changing SLA authority.

| ID | Target Metric | Proposed Target | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-PRF-01` | Initial hydration & interactive render (authenticated evaluation pages on LAN/campus broadband) | `P95 <= 2.5s` LCP, JS bundle `<= 250 kB` initial first-load per route | `VERIFIED FACT` (100–122 kB shared/route first-load JS in `npm run build`) / `TECHNICAL RECOMMENDATION` (`<= 2.5s` SLO) | Next.js build traces | Chrome Lighthouse / E2E timing | `npm run build` keeps `/evaluations/**` route first-load <= `130 kB`; P95 navigation < `2.5s`. |
| `NFR-PRF-02` | Standard JSON API CRUD (`GET /api/evaluation-assignments`, `/api/admin/employees`) | `P95 <= 300ms` (with indexed filters & pagination `<= 100`) | `TECHNICAL RECOMMENDATION` | MongoDB indexes active | API benchmark (k6/Artillery on staging) | Indexed paginated queries return in `<= 300ms` at 5,000 employee scale. |
| `NFR-PRF-03` | Database search & hierarchy lookup (`$text`/escaped regex directory search, `ancestors` index) | `P95 <= 200ms` DB execution | `TECHNICAL RECOMMENDATION` | Compound & `ancestors` indexes | MongoDB `.explain('executionStats')` | Query plans use index scans (`IXSCAN`) rather than full `COLLSCAN` on multi-thousand-doc collections. |
| `NFR-PRF-04` | Cycle Launch bulk enrollment & Cycle Analytics Summary (`500`–`5,000` staff) | Dedicated Node.js LTS host: `<= 10s` transactional bulk `insertMany` up to `5,000` staff; serverless hosts with `10s–15s` timeouts: synchronous `<= 1,000` staff or idempotent async chunked batch worker (`250–500` records/chunk) above threshold | `TECHNICAL RECOMMENDATION` | Single bulk `insertMany` + pre-loaded maps (or background job queue on serverless tier) | Integration & staging load benchmark | Launch succeeds cleanly without HTTP gateway timeout (`504`) and preserves atomic or idempotent enrollment parity across hosting tiers. |
| `NFR-PRF-05` | Server-side PDF transcript & CSV export generation (Phase 04E) | `P95 <= 2.0s` individual PDF; `<= 5.0s` unit CSV (streamed) | `TECHNICAL RECOMMENDATION` | `pdfkit` + cached TTF fonts | Benchmark test (Phase 04E) | Exports stream without OOM spike (`< 256 MB` RSS delta per concurrent batch). |
| `NFR-PRF-06` | Evidence file upload & authorized download streaming (Phase 04D) | Streaming transfer without buffering full large files excessively in memory | `TECHNICAL RECOMMENDATION` | `EvidenceStorageProvider` | Staging upload/download test | Uploads respect size ceiling cleanly and downloads stream with backpressure. |

---

## 4.3 Scalability (`NFR-SCL`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-SCL-01` | Support university employee population growth (`1,000` -> `15,000+` active/historical staff) via mandatory pagination (`limit <= 100`), projection trimming, and indexed queries. | `P1` | `VERIFIED FACT` (Pagination/projections built) / `TECHNICAL RECOMMENDATION` (15k scale test) | MongoDB indexes | Synthetic 10k-record load test | Directory/assignment queries maintain sub-500ms P95 at 10,000 employees. |
| `NFR-SCL-02` | Deep organizational hierarchy growth supported via O(1) materialized `Department.ancestors[]` array indexing instead of recursive runtime tree joins. | `P1` | `VERIFIED FACT` | `Department.js` (`ancestors` index) | `phase03` #18, `phase04b` #4 | Arbitrary tree depth queries execute via single `{ ancestors: deptId }` indexed lookup. |
| `NFR-SCL-03` | Historical evaluation multi-year retention separated by `cycle` + `schemaVersion` partial indexes so active cycles remain fast as multi-year archives accumulate. | `P1` | `VERIFIED FACT` | `Evaluation.js`, `EvaluationAssignment.js` | Index inspect | Active unique constraints scope to `{ schemaVersion: 2, isActive: true, superseded: false }`. |
| `NFR-SCL-04` | Horizontal multi-instance stateless web tier compatibility: migrate profile images & evaluation evidence to shared object storage (`DEC-04`), migrate rate limiter to Redis/external store (`NFR-SEC-06`). | `P0` | `INFRASTRUCTURE DEPENDENCY` (Local avatar storage + in-memory rateLimit currently single-node) | `INT-05`, Redis | Multi-replica staging smoke test | Two Node replicas share auth sessions, rate-limit counters, uploaded avatars, and evidence files cleanly. |

---

## 4.4 Availability, Reliability & Operational Readiness (`NFR-AVL`)

> *(Operational controls previously cross-referenced as `OPS` are consolidated without duplication across `NFR-AVL-01..05`, `NFR-SEC-04/06/07`, `FR-ADM-04`, and `QA-10` per `COR-BP-01`.)*

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-AVL-01` | Production uptime & maintenance window target (e.g., `99.5%` recommended target monitored via `/api/health` readiness probes outside scheduled maintenance windows). | `P1` | `TECHNICAL RECOMMENDATION` / `OWNER APPROVAL REQUIRED` | Hosting infrastructure + `FR-ADM-04` (`/api/health`) | `/api/health` uptime probe & SLA logs | Agreed operational uptime target & maintenance calendar signed by ASTU ICT & Owner. |
| `NFR-AVL-02` | Failure isolation: SMTP failures, preview errors, or storage deletions must not leave partially committed DB states (`withTransaction` / compensating storage cleanup). | `P0` | `VERIFIED FACT` (`withTransaction` for transfers/launch/drafts) / `TECHNICAL RECOMMENDATION` (Compensating blob cleanup Phase 04D) | MongoDB Replica Set | Integration fault-injection test | Simulated step failures roll back partial DB updates cleanly. |
| `NFR-AVL-03` | Production deployment readiness: `autoIndex: false` under `NODE_ENV=production`, controlled maintenance index script, and `/api/health` readiness endpoint. | `P0` | `VERIFIED FACT` (`autoIndex: false`) / `NOT IMPLEMENTED` (`/api/health` & deploy index CLI) | `lib/mongodb.js` | Unit test (`Test 9`) + `/api/health` smoke | `NODE_ENV=production` disables `autoIndex`; explicit index sync executes only via ops CLI. |
| `NFR-AVL-04` | Backup & tested Disaster Recovery (`RPO <= 24h`, `RTO <= 4h` recommendation): MongoDB Atlas snapshots + **documented periodic restore drill evidence**. | `P0` | `BLOCKED` (`DEC-02` / backup restoration unverified) / `INFRASTRUCTURE DEPENDENCY` | MongoDB Atlas backups | Quarterly restore drill into isolated DB | Restored staging instance passes record count checksums & application smoke checks. |
| `NFR-AVL-05` | Rollback readiness: Phase 04C–04E releases deploy behind additive `{ schemaVersion: 2 }` isolation and reversible UI cutover before any legacy `410` retirement. | `P0` | `VERIFIED FACT` (v1/v2 isolation active) / `TECHNICAL RECOMMENDATION` (Flagged cutover Phase 04D) | Git release tagging | Rollback dry-run | Rolling back deployment restores legacy behavior with zero loss of `v1` records. |

---

## 4.5 Data Integrity (`NFR-DAT`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-DAT-01` | Schema-level & server-side scoring validation rejecting malformed ratings, tampered weights, and incomplete submissions cleanly (`422`). | `P0` | `VERIFIED FACT` | `scoringEngine.js`, `legacySubmission.js` | `phase04b` unit & integration tests | Invalid payloads rejected prior to DB persistence; client `overallScore` ignored/rejected. |
| `NFR-DAT-02` | Optimistic concurrency (`lockVersion` + `optimisticConcurrency: true` + `VersionError` -> HTTP `409`) across `EvaluationTemplate`, `EvaluationCycle`, `EvaluationAssignment`, and `Evaluation`. | `P0` | `VERIFIED FACT` | Phase 04B schemas + `lib/authz.js` | Real parallel MongoDB `Promise.all` tests (`phase04b` #7) | Concurrent stale writer always receives `409`; first writer's update stays intact. |
| `NFR-DAT-03` | Database-level duplicate prevention via unique partial indexes (`evaluationassignments` `{ cycle, evaluatee }`, `evaluations` `{ cycle, evaluationAssignment, evaluator, componentKey }` where `{ schemaVersion: 2, isActive: true, superseded: false }`). | `P0` | `VERIFIED FACT` | Phase 04B indexes (`schemaVersion: 1` normalized) | Parallel DB uniqueness test (`phase04b` #7) | Simultaneous racing inserts commit once and reject duplicates with `409` (`E11000`). |
| `NFR-DAT-04` | Immutability guarantees: published/retired `EvaluationTemplate`, closed/archived `EvaluationCycle`, approved/finalized `Evaluation`, historical `EmploymentAssignment`, and all `AuditLog` documents cannot be silently modified or deleted. | `P0` | `VERIFIED FACT` | Schema pre-hooks across models | Unit/integration immutability tests | Direct updates/deletes fail at schema hook & API boundary (`409` / error). |
| `NFR-DAT-05` | Legacy production data protection (`DEC-02`): strict `{ schemaVersion: { $ne: 2 } }` query partition; zero backfills/migrations until 8-step Atlas inspection & restore verification succeeds. | `P0` | `BLOCKED` (Atlas gate) / `VERIFIED FACT` (Code isolation) | `DEC-02`, `COR-05` | `phase04b` #1 & #8, `phase04c` #3 | Zero Phase 04 APIs modify legacy `v1` documents; legacy archive strictly read-only. |

---

## 4.6 Maintainability (`NFR-MNT`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-MNT-01` | Clean modular separation (`models/` persistence, `lib/authz.js` scoping, `lib/evaluation/` scoring & privacy, `components/evaluations/` reusable UI, `app/evaluations/**` workspaces). | `P1` | `VERIFIED FACT` | Repo structure | Code review + `npm run lint` | `scoringEngine.js` serves as single source of truth; zero competing scoring formulas in Phase 04. |
| `NFR-MNT-02` | Automated regression gate: `npm run lint` (`0` errors), `npm test` (real local MongoDB 8.0 suites), and `npm run build` required cleanly prior to any merge or release sign-off. | `P0` | `VERIFIED FACT` | `package.json`, `tests/` | CI / local gate execution (`75/75`, `exit 0`) | Zero skipped or weakened assertions in automated suite. |
| `NFR-MNT-03` | Consistent API pagination (`{ items, pagination }` in Phase 04 endpoints) and error envelope (`{ error, details? }`). | `P1` | `VERIFIED FACT` | `lib/evaluation/privacy.js`, `lib/authz.js` | `phase04c-ui-contracts.test.mjs` | Phase 04 endpoints return consistent envelope shapes and standard HTTP codes (`400/401/403/404/409/422`). |
| `NFR-MNT-04` | Legacy technical debt retirement path: decommission broken legacy routes (`app/team-leader/peer-and-self-report`, `app/report`, legacy submit endpoints -> `410`) strictly following Phase 04D cutover criteria (`COR-11`). | `P1` | `TECHNICAL RECOMMENDATION` | Phase 04D owner sign-off | Code grep (`0` UI callers) + E2E | Legacy submit endpoints return `410 Gone` only after 100% UI replacement & E2E pass. |

---

## 4.7 Usability (`UX`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `UX-01` | Consistent ASTU light-theme visual design (`#3b41c5` / `#8D92EB`, single `EvaluationsShell` header + collapsible sidebar, zero duplicate navbars across `/evaluations/**`). | `P0` | `VERIFIED FACT` | `EvaluationsShell.jsx`, `app/layout.js` | Chrome E2E (`headers=1` verified across viewports) | All `/evaluations/**` pages render exactly 1 `<header>` and consistent ASTU styling. |
| `UX-02` | Explicit loading, empty, error, validation, and unconfigured-policy UI states (`PolicyUnconfiguredBanner`) — fixing legacy infinite loading spinners (`app/employee/self-evaluation-form/page.jsx`). | `P0` | `VERIFIED FACT` (Phase 04C pages) / `NOT IMPLEMENTED` (Legacy form empty-state fix until Phase 04D cutover) | `PolicyUnconfiguredBanner.jsx` | Chrome E2E visual check | Empty template/cycle/goal lists show explicit empty guidance rather than perpetual spinners. |
| `UX-03` | Flicker-free confirmation feedback: mutations preserve mounted form controls (`silent: true` refreshes + optimistic merges) so success/validation banners remain readable. | `P0` | `VERIFIED FACT` | `CustomGoalsManager.jsx`, `assignments/[id]/page.jsx` | Chrome E2E DOM identity & banner persistence checks | Saving goals/drafts keeps input DOM node & confirmation alert visible cleanly. |
| `UX-04` | Responsive multi-device usability across Desktop (`1366×900`), Tablet (`768×1024`), and Mobile (`390×844`) with horizontal table scroll wrappers & drawer menu. | `P1` | `VERIFIED FACT` (Phase 04C workspaces) / `TECHNICAL RECOMMENDATION` (Legacy pages audit) | Tailwind responsive grid & `EvaluationsShell` | Chrome E2E viewport overflow tests (`overflow=0px`) | Document `scrollWidth - innerWidth <= 4px` across all tested desktop, tablet, and mobile viewports. |

---

## 4.8 Accessibility — WCAG 2.2 AA (`A11Y`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `A11Y-01` | Keyboard navigation & visible focus indicators across links, drawer triggers, buttons, selects, and forms (`Tab` order, zero keyboard traps). | `P1` | `VERIFIED FACT` (Cycle/Overview/Dossier key controls tested) / `TECHNICAL RECOMMENDATION` (Full WCAG 2.2 AA audit across all pages) | Semantic `<button>`, `<Link>`, Radix UI | Chrome keyboard `Tab` / `.focus()` checks + axe-core audit | Interactive elements reachable via `Tab` and exhibit clear visible focus outlines. |
| `A11Y-02` | Explicit accessible names (`aria-label`, `<label htmlFor="...">`) for all inputs and icon-only buttons across viewports (`aria-label="Sign Out"`, drawer toggle, criterion & goal inputs). | `P0` | `VERIFIED FACT` (`Sign Out`, goal/draft inputs verified in Chrome) / `TECHNICAL RECOMMENDATION` (Template component sub-inputs explicit `htmlFor`) | `EvaluationsShell.jsx`, `CustomGoalsManager.jsx` | Chrome E2E DOM label checks + WCAG audit | Every interactive control exposes non-empty programmatic accessible name at 390px and 1366px. |
| `A11Y-03` | Semantic landmarks (`<header>`, `<nav>`, `<main>`, ordered `<h1>`–`<h3>`), status indicators not relying solely on color (badges pair border + label text), and readable text contrast (`>= 4.5:1` normal text) + `200%` browser zoom compatibility. | `P1` | `VERIFIED FACT` (`EvaluationStatusBadge` text+color; light theme verified) / `TECHNICAL RECOMMENDATION` (200% zoom & formal axe-core contrast sweep) | `EvaluationStatusBadge.jsx`, `globals.css` | Automated axe-core + manual 200% zoom check | Zero critical WCAG 2.2 Level A/AA violations in axe-core CI scan; `200%` zoom causes no clipped controls. |
| `A11Y-04` | Accessible modal/dialog focus trapping & escape handling via Radix UI Dialog (`role="dialog"`, `aria-modal="true"`, return focus on close). | `P1` | `VERIFIED FACT` (`@radix-ui/react-dialog` installed) / `TECHNICAL RECOMMENDATION` (Future Phase 04D modals) | `@radix-ui/react-dialog` | Browser keyboard Escape/Tab trap test | Custom modals in Phase 04D use Radix Dialog exclusively. |

---

## 4.9 Localization & Internationalization (`L10N`)

| ID | Assessment Area & Requirement | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `L10N-01` | **Language & Script Assessment (English, Amharic Ge'ez `U+1200–U+137F`, Afaan Oromoo Latin script + `Q`/`X`/`CH`/`DH`/`NY`/`PH`/`SH` digraphs):** Currently `<html lang="en">` hardcoded in `app/layout.js`; only Geist Latin local fonts bundled; zero i18n framework (`next-intl`/dictionaries) exists. | `P2` | `VERIFIED FACT` (English-only currently) / `NOT IMPLEMENTED` (Amharic/Afaan Oromoo UI) / `ASTU HR CONFIRMATION REQUIRED` (Official UI language scope) | Official ASTU communications directive (`REQ-14`) | Code inspection (`app/layout.js`, `app/fonts/`) | Confirm with ASTU which portals require bilingual/trilingual UI dictionaries before selecting lightweight JSON i18n dictionary architecture. |
| `L10N-02` | **Unicode Database Handling:** MongoDB BSON UTF-8 and Mongoose string fields natively store UTF-8 Amharic & Afaan Oromoo text cleanly; regex search uses `escapeRegex` without breaking Unicode codepoints. | `P1` | `VERIFIED FACT` (UTF-8 runtime) / `NOT IMPLEMENTED` (Collation & Amharic/Oromo search test cases) | `User`, `EvaluationTemplate` | Integration test with Ge'ez + Afaan Oromoo strings | Saving & searching Amharic (`አበበ`) and Oromo (`Tolasaa`) names/criteria preserves exact characters without garbling. |
| `L10N-03` | **Server PDF Font Rendering (`DEC-05` / `COR-14`):** Legacy client `jsPDF` default Helvetica fonts cannot render Ge'ez script (produces `□` tofu boxes). Phase 04E server PDF requires `pdfkit` + embedded `Noto Sans` & `Noto Sans Ethiopic` TTF fonts. | `P1` | `NOT IMPLEMENTED` (`DEC-05` approved architecture for Phase 04E) / `OWNER APPROVAL REQUIRED` (`ACT-03` dependency) | `pdfkit` + Noto TTF fonts (`Phase 04E`) | Automated PDF text-extraction test with Ge'ez fixtures | Extracted PDF text preserves Amharic & English criteria tables cleanly with zero missing-glyph boxes. |
| `L10N-04` | **Dates, Numbers & Timezone (`Africa/Addis_Ababa`, `UTC+3`):** Current UI uses browser `.toLocaleDateString()` (`en-US` default browser locale); Gregorian calendar used in MongoDB `Date` + HTML `<input type="date">`; Ethiopian Calendar (`ዓ.ም` / 13-month offset) not implemented unless ASTU directs dual calendar display. | `P2` | `VERIFIED FACT` (Gregorian `Date` storage) / `ASTU HR CONFIRMATION REQUIRED` (`REQ-02`) | Official ASTU calendar rule | Integration + E2E date formatting checks | Server stores UTC `Date` consistently; cycle deadline comparisons evaluate cleanly against canonical institutional timezone (`Africa/Addis_Ababa`). |

---

## 4.10 Privacy & Institutional Governance (`GOV` / `NFR-PRV`)

| ID | Requirement Description | Priority | Status Label | Dependencies | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|
| `NFR-PRV-01` | **Data Minimization & Role Scoping:** Bulk listings omit `emergencyContact`, `administrativeMetadata`, `password`, and `tokenVersion`; unit managers receive only unit-relevant HR/evaluation summaries; `AuditLog` strips sensitive fields via `pre('save')`. | `P0` | `VERIFIED FACT` | `AuditLog.js`, `privacy.js`, `admin/employees/route.js` | `phase02` #11, `phase03` #9, `phase04b` #5 | Sensitive PII & secrets absent from bulk API responses and audit change logs. |
| `NFR-PRV-02` | **Evaluation Confidentiality & Peer Anonymity (`DEC-03`):** Peer evaluator IDs, timestamps, and peer evidence metadata stripped for evaluatees; unreleased scores (`draft`/`submitted`/`under_review`) hidden; statistical threshold suppression configurable (`minPeersForAggregate`, `minGroupSizeForStats`). | `P0` | `VERIFIED FACT` (`privacy.js` API projections) / `ASTU HR CONFIRMATION REQUIRED` (Numeric thresholds) | `EvaluationCycle.visibilityPolicy` | `phase04b` #5–6, Chrome E2E | Blind self-evaluation & redacted peer identity verified at API & DOM layers. |
| `NFR-PRV-03` | **Compliance Boundary Honesty:** No claims of legal/statutory compliance (e.g., Ethiopian Personal Data Protection Proclamation or HR Civil Service regulations) are asserted without institutional legal & HR review (`ASTU HR CONFIRMATION REQUIRED`). | `P0` | `ASTU HR CONFIRMATION REQUIRED` | ASTU Legal / HR review | Governance review checklist | All policy thresholds & statutory retention periods (`REQ-16`) require written institutional directive. |
