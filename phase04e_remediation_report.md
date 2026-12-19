# Phase 04E Remediation Report (`DEF-04E-01`, `SEC-04E-01`–`SEC-04E-05`)

**Project:** ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)  
**Date:** 2026-12-19  
**Scope:** Authorized local implementation, dependency remediation, and isolated verification (`DEF-04E-01`, `SEC-04E-01`–`SEC-04E-05`).  
**Owner Closure Status (`2026-12-19`):** **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (Independent Review Verdict **`A — APPROVED FOR PHASE 04E OWNER ACCEPTANCE`**, commit **`6696093`**; production deployment remains unauthorized pending external `DEC-02`/`REQ-01`–`17`/ICT gates).  

---

## 1. Per-Defect Remediation Register

### `DEF-04E-01` — PDF Footer Overflow & Pagination Explosion
- **Original finding:** Generating a 3-page report produced 9 pages because footer lines overflowed the bottom margin.
- **Root cause:** `stampFootersAndPageNumbers()` positioned footer text below `doc.page.height - doc.page.margins.bottom`, triggering PDFKit auto-pagination during footer stamping.
- **Changed files:** [lib/reports/pdfRenderer.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/pdfRenderer.js), [tests/phase04e-reporting-pdf-csv.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-reporting-pdf-csv.test.mjs).
- **Fix implemented:** Added `buildFooterText()`, pre-measured dynamic wrapped footer heights into `doc.options.margins.bottom` and `doc.page.margins.bottom`, and saved/zeroed/restored `doc.page.margins.bottom` around `doc.text(..., { lineBreak: false })` inside `stampFootersAndPageNumbers()`.
- **Regression tests:** Exact page assertions for 1-page (`1`), 3-page (`3`), 120-row multi-page (`4–6`), and Ethiopic long-footer (`1`) PDFs in [phase04e-reporting-pdf-csv.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-reporting-pdf-csv.test.mjs).
- **Verification result:** **PASS** (`5/5` PDF/CSV tests PASS + visual Chrome PDFium verification in [audit_pdf_preview_fixed.png](file:///C:/Users/kenenisa/.gemini/antigravity/brain/a591740a-e943-4aa0-8c79-02a0db185428/scratch/audit_pdf_preview_fixed.png) showing exact `1 / 3` layout).
- **Remaining limitation:** Official ASTU letterhead seals and institutional wording remain `pending REQ-14`.

### `SEC-04E-01` — Production Dependency Advisories (`13` -> `0`)
- **Original finding:** `npm audit --omit=dev` reported `13` advisories (`4` critical, `7` high, `2` moderate).
- **Root cause:** Older major/minor pins across `next`, `mongoose`, `mongodb`, `next-auth`, `nodemailer`, `sharp`, `jsonwebtoken` (`jws`), and transitive build/runtime dependencies.
- **Changed files:** [package.json](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/package.json), [package-lock.json](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/package-lock.json), [eslint.config.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/eslint.config.mjs), 11 Mongoose `models/*.js` files, [tests/security-auth.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/security-auth.test.mjs), [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx), [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx).
- **Fix implemented:** Upgraded to `next@16.5.3`, `eslint-config-next@16.5.3`, `mongoose@9.13.6`, `mongodb@7.10.1`, `next-auth@4.24.15`, `nodemailer@10.6.7`, `sharp@0.35.6`, `jsonwebtoken@9.0.3`, plus Promise-based Mongoose 9 `pre` hooks and webpack build configuration. See full table in [phase04e_dependency_remediation_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04e_dependency_remediation_report.md).
- **Regression tests:** Full 11-suite automated regression, `npm run build`, `npm run lint`, and isolated Chrome E2E.
- **Verification result:** **PASS** (`npm audit --omit=dev` -> `0 vulnerabilities`; `npm test` -> `97/97`; `npm run build` -> `86/86`).
- **Remaining limitation:** One non-production dev dependency (`tar`) remains outside `--omit=dev`; `next-auth@4.24.15` still notes optional `nodemailer@^7.0.7` peer against patched `10.6.7` (`--legacy-peer-deps`).

### `SEC-04E-02` — Trusted Client IP Extraction & Auth Rate Limiting
- **Original finding:** `getClientKey()` trusted client-spoofable `x-forwarded-for` headers blindly and forgot per-account throttling.
- **Root cause:** Missing `TRUST_PROXY` gate and missing normalized account keying.
- **Changed files:** [lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js), [app/api/auth/[...nextauth]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/%5B...nextauth%5D/route.js), [app/api/auth/forgot-password/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/auth/forgot-password/route.js), [docs/product-delivery/production_deployment_architecture.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_deployment_architecture.md), [tests/phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs).
- **Fix implemented:** Added `extractTrustedClientIp(request, env)` (ignores forwarding headers unless `TRUST_PROXY=true`; computes right-most untrusted hop via `TRUSTED_PROXY_COUNT`) and SHA-256 `getAccountRateLimitKey()`; enforced dual IP + normalized email throttling on credentials login and forgot-password before DB user lookup.
- **Regression tests:** Tests 5 & 6 in [phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs).
- **Verification result:** **PASS** (spoofed left hops, `TRUST_PROXY=false`, rotating-IP account exhaustion, uniform `200`/`429` anti-enumeration).
- **Remaining limitation:** Requires reverse-proxy deployment configuration (`TRUST_PROXY=true`, `TRUSTED_PROXY_COUNT`, and Redis REST under Gate `G-10`).

### `SEC-04E-03` — Quarantined & Unscanned Evidence Lifecycle
- **Original finding:** Quarantined uploads could be persisted via active `putObject` before rejection; intermediate scan states and cleanup were incomplete.
- **Root cause:** Upload handler scanned and always called active `putObject` without distinct pending/rejected/failed lifecycles or cleanup.
- **Changed files:** [models/EvaluationEvidence.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/EvaluationEvidence.js), [models/AuditLog.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/models/AuditLog.js), [lib/storage/evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js), [lib/evaluation/privacy.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js), [lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js), [app/api/evaluation-evidence/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/route.js), [app/api/evaluation-evidence/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/%5Bid%5D/route.js).
- **Fix implemented:** Expanded `scanStatus` enum (`upload_pending`, `pending`, `scan_pending`, `clean`, `quarantined`, `rejected`, `scan_failed`, `bypassed_dev`), centralized `isEvidenceScanApproved()`, wrapped webhook failures/timeouts into `503`, blocked active `putObject` on `quarantined`/`rejected`/`scan_failed` with SHA-256 `AuditLog` tracking, added `cleanupStalePendingEvidence()`, and rejected unapproved evidence across downloads and submissions.
- **Regression tests:** Tests 3, 8 & 9 in [phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs) + Phase 04D evidence suite.
- **Verification result:** **PASS**.
- **Remaining limitation:** Production S3 & live ClamAV/webhook scanner provisioning remain gated under `ACT-02` / `G-08` / `G-09`.

### `SEC-04E-04` — `/api/health` Information Disclosure
- **Original finding:** Unauthenticated `/api/health` leaked DB state/replicaSet and adapter flags (`avMode`, `emailDelivery`, `rateLimiter`, `objectStorageConfigured`).
- **Root cause:** Missing authentication separation on diagnostic fields.
- **Changed files:** [app/api/health/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/health/route.js), [tests/phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs), [phase04e_browser_e2e.mjs](file:///C:/Users/kenenisa/.gemini/antigravity/brain/a591740a-e943-4aa0-8c79-02a0db185428/scratch/phase04e_browser_e2e.mjs).
- **Fix implemented:** Public `/api/health` and `?probe=live` return only `{ status, timestamp }`; `?detail=full` requires `requireAuth({ roles: ['admin'] })` or timing-safe `x-health-token` (`HEALTH_CHECK_TOKEN`).
- **Regression tests:** Test 1 in [phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs) + Chrome E2E.
- **Verification result:** **PASS**.
- **Remaining limitation:** Internal SRE probes require configuring `HEALTH_CHECK_TOKEN` in production environment secrets.

### `SEC-04E-05` — S3 Endpoint Validation, Base-Path Signing & Redirect Blocking
- **Original finding:** `buildSignedS3Request()` assumed origin-only `S3_ENDPOINT` values without validating URLs or base paths.
- **Root cause:** Ignored `parsedEndpoint.pathname` and omitted scheme/credential/redirect validation.
- **Changed files:** [lib/storage/s3ObjectStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js), [tests/phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs).
- **Fix implemented:** Added `validateAndParseS3Endpoint()`, normalized base paths onto `canonicalUri` & request URL, set `redirect: 'error'` on fetch calls, and scrubbed secrets from thrown errors.
- **Regression tests:** Test 2 in [phase04e-infra-security.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-infra-security.test.mjs) (origin-only, base-path path-style & vhost, RFC-3986 encoded keys, deterministic SigV4 HMAC verification, invalid endpoints, `redirect: 'error'`, `401`/`403` failures).
- **Verification result:** **PASS**.
- **Remaining limitation:** Live S3 integration against an actual ASTU remote bucket awaits Gate `G-08` provisioning.
