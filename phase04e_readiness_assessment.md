# Phase 04E — Technical & Governance Readiness Assessment (ASTU-EPMS)

**Date:** 2026-12-16  
**Target Phase:** Phase 04E — Institutional Reporting, Analytics, Bilingual PDF/CSV Export & Release Hardening  
**Readiness Verdict:** **`CONDITIONALLY READY — PREREQUISITES REQUIRED`**

---

## 1. Current Baseline Inventory for Reporting & Hardening

Verified directly in the current codebase (`package.json`, `app/api/reports/`, `app/api/admin/reports/`, `app/fonts/`, `app/`, `components/`):

1. **Dependencies & Font Assets:**
   - [package.json](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/package.json) currently includes client-side `jspdf: ^3.0.1` and `html2canvas: ^1.4.1`, `nodemailer: ^6.10.1`, `sharp: ^0.33.5`, `next: ^15.4.5`, and `mongoose: ^8.17.2`.
   - `pdfkit` and `@fontsource/*` are **not installed**; `lib/reports/` and `assets/` **do not exist**; `app/fonts/` contains only Latin UI fonts (`geist-latin.woff2`, `geist-mono-latin.woff2`), with **zero Ethiopic / Ge'ez TTF fonts present**.
2. **Existing Report Endpoints & Stubs:**
   - [app/api/reports/generate-pdf/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/reports/generate-pdf/route.js): Safely returns `501` for `format: 'pdf'` (`COR-06`), redacts peer identities via `redactEvaluationForActor`, scopes dept/team/self JSON output, and writes `AuditLog` (`EVALUATION_REPORT_EXPORTED`) — ready to transition alongside new `/api/reports/evaluations/*` endpoints.
   - [app/api/admin/reports/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/reports/route.js): `overview`/`users`/`departments` return DB metrics, whereas `type=performance` (L151-173) remains a user-login placeholder stub.
   - Client stubs/legacy UIs awaiting Phase 04E replacement: `app/employee/employee-result/page.jsx` (uses client `html2canvas` + `jsPDF`), `app/admin/reports/page.jsx` (`alert()` download stub), `app/team-leader/peer-and-self-report/page.jsx` (`fetch('')` stub), `app/report/page.jsx`, plus legacy v1 submit UIs (`app/employee/self-evaluation-form`, `app/employee/peer-evaluation`, `app/team-leader/self-evaluationform`, `app/team-leader/peer-evaluation`).
3. **Target Phase 04E Capabilities (`ASTU-EPMS-BP-10` `REP-01`..`REP-08`):**
   - `GET /api/reports/evaluations/summary` (org-snapshot analytics, completion rates, suppression via `minGroupSizeForStats` / `minPeersForAggregate`).
   - `GET /api/reports/evaluations/employee/[id]` (`v2` released summary + read-only `v1` legacy archive parity).
   - `POST` / `GET /api/reports/evaluations/export` (server `pdfkit` binary PDF with embedded `Noto Sans` + `Noto Sans Ethiopic` TTF fonts; RFC-4180 CSV with UTF-8 BOM & formula-prefix `'=`/`'+'`/`'-'`/`'@'`/`'\t'`/`'\r'` neutralization; `AuditLog`).
   - Platform hardening (`GET /api/health`, CSP/HSTS/X-Frame-Options headers, distributed Redis rate limiting, forgot-password implementation, automated `@axe-core/playwright` audit, load/replica-set verification).

---

## 2. Evaluation of `pdfkit` + `Noto Sans Ethiopic` Approach

- **Technical Suitability:** **Appropriate (`DEC-05`).** Server-side `pdfkit` runs cleanly in Next.js Node runtime without requiring Chromium headless workers in production containers (unlike Puppeteer HTML-to-PDF), embeds standard TTF font subsets cleanly for deterministic `%PDF-` output, and enables streaming large transcripts without client DOM spoofing (`html2canvas`/`jsPDF` limitation).
- **Critical Font & Script Caveats to Design Carefully in Phase 04E:**
  - `pdfkit` consumes **TTF/OTF** fonts (`.ttf`), *not* `.woff2`. Bundled fonts (`NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`, `NotoSansEthiopic-Regular.ttf`, `NotoSansEthiopic-Bold.ttf`) must sit cleanly in repo assets (e.g., `assets/fonts/`) with explicit `fs.readFileSync`/path configuration matching Next.js `outputFileTracingIncludes` in `next.config.mjs` so production builds bundle font binaries cleanly.
  - Because `pdfkit` does not perform automatic cross-font fallback for mixed Latin + Ge'ez Unicode ranges (`U+1200–U+137F`) inside a single `.text()` call, the Phase 04E renderer must include a Unicode script-segment helper switching between `Noto Sans` (English/digits) and `Noto Sans Ethiopic` (Amharic/Ge'ez) cleanly and verified via programmatic PDF text extraction (`0` replacement glyphs).
- **Licensing & Packaging (`ACT-03`):**
  - `pdfkit` (MIT license) and Google `Noto Sans` / `Noto Sans Ethiopic` (SIL Open Font License 1.1) are permissive and commercially safe with proper license notice retention, **provided owner approval (`ACT-03`) explicitly authorizes adding them to `package.json` and repo assets**.
- **Performance & Memory Boundaries (`NFR-PRF`):**
  - Department/university bulk CSV & PDF exports should enforce query timeouts, bounded pagination (`limit <= 100` for JSON; streaming cursors or bounded batch size caps `<= 500`–`1000` rows per synchronous export request) so App Router serverless/container memory limits are never exhausted.

---

## 3. Clear Separation of Prerequisites & Authorization Boundaries

| Category | Exact Prerequisites | What It Unlocks |
|---|---|---|
| **A. Immediate Code Prerequisite (Pre-Gate 4)** | Complete Phase 04D remediation items (`F-04D-01`..`F-04D-05`) and issue formal `APPROVED — PHASE 04D CLOSED`. | Clean, race-tested execution & evidence baseline for reporting ingestion. |
| **B. Isolated Local Phase 04E Dev Prerequisites** | Separate **Owner Authorization (Phase 04E / Gate 4)** + **`ACT-03` approval** (`pdfkit`, Noto TTF assets, optional PDF parser test devDep) + local replica-set/test harness. | Isolated local implementation & automated verification of analytics endpoints, bilingual Amharic/English PDF generator, formula-safe CSV exporter, stub UI replacements, CSP/HSTS headers, `/api/health`, and `axe-core` accessibility CI checks. |
| **C. ASTU HR Institutional Policy Prerequisites** | Written ASTU HR approvals: **`REQ-14`** (official ASTU letterhead, signatory block, English/Amharic transcript layout), **`REQ-17`** (`minGroupSizeForStats` statistical anonymity cutoff), plus **`REQ-01`–`REQ-16`** for live institutional cycles. | Institutional configuration of official university transcripts, binding group anonymity cutoffs, and live campus evaluations (defaults remain unconfigured/suppressed until signed off). |
| **D. Infrastructure Prerequisites (`ACT-02` / Tier 3)** | Provisioned S3-compatible private bucket (`ObjectStorageAdapter`), real AV daemon (`runMalwareScanHook`), Redis (`NFR-SEC-06` rate limiting), ASTU SMTP (`INT-02`), TLS/DNS hosting secrets. | Staging & campus pilot readiness beyond single-node local dev. |
| **E. Production Database Prerequisites (`DEC-02` / `REQ-18` — `BLOCKED`)** | Atlas IP allowlist & connectivity recovery, read-only `evaluations`/`tasks` inspection, verified snapshot restore drill, dry-run migration check, and controlled maintenance-window `syncIndexes`. | Safe production legacy cutover (`410` retirement of `v1` endpoints only after UI cutover E2E) and Phase 04 index creation on production Atlas. |
| **F. Production Go-Live Approval (Layer 5)** | Separate explicit Owner Production Release Authorization after **A–E** pass all verification gates. | Campus launch (`NOT GRANTED`). |
