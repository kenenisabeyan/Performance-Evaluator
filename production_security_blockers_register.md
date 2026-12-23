# ASTU-EPMS Production Security & Release Blockers Register

**Document ID:** `ASTU-EPMS-PROD-BLK-01`  
**Audit Date:** 2026-12-19  
**Phase 04E Governance Status:** **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (Independent Review Verdict **`A`**, commit **`6696093`**)  
**Overall Production Deployment Verdict:** **`BLOCKED BY EXTERNAL INFRASTRUCTURE, DATABASE & POLICY GATES`**  

| Blocker ID | Severity | Domain | Exact Issue & Verified Evidence | Current Status | Remaining Closure Criteria for Staging / Production |
|---|---|---|---|---|---|
| **`BLK-01` (`SEC-04E-01`)** | ~~CRITICAL~~ | Production Dependencies (`npm audit --omit=dev`) | Baseline `13` advisories resolved via real upgrades (`next@16.5.3`, `mongoose@9.13.6`, `mongodb@7.10.1`, `next-auth@4.24.15`, `nodemailer@10.6.7`, `sharp@0.35.6`, `jsonwebtoken@9.0.3`); `npm audit --omit=dev` reports **`found 0 vulnerabilities`**. | **RESOLVED IN CODE (`VERIFIED`)** | Re-run `npm audit --omit=dev` at actual deployment build time (`G-03`). |
| **`BLK-02` (`DEF-04E-01`)** | ~~MEDIUM~~ | PDF Pagination (`lib/reports/pdfRenderer.js`) | Dynamic footer height reservation + `doc.page.margins.bottom = 0` inside `stampFootersAndPageNumbers()` verified (`1`, `3`, `4–6`, Ethiopic long-footer `1` page counts + `audit_pdf_preview_fixed.png` `1 / 3` check). | **RESOLVED IN CODE (`VERIFIED`)** | Pending formal Phase 04E Owner acceptance only (`REQ-14` letterhead separate). |
| **`BLK-03` (`DEC-02`)** | **CRITICAL** | Production MongoDB Atlas & Backup Recovery | Atlas `:27017` read-only inspection (`inspect-atlas-readonly.mjs`), replica-set topology check, explicit out-of-band index sync, and isolated backup restoration drill remain unexecuted. | **OPEN — BLOCKING (`G-04`..`G-06`)** | ASTU ICT/DBA grants network allowlist, completes read-only inspection, and passes snapshot restore verification. |
| **`BLK-04` (`ACT-02`)** | **HIGH** | External Private S3, AV Scanner, Redis, SMTP & TLS Proxy | Production object storage (`S3_*`), ClamAV/HTTP AV (`EVIDENCE_AV_MODE`), Redis REST (`REDIS_REST_*` + `REDIS_STRICT_MODE=true`), `HEALTH_CHECK_TOKEN`, SMTP (`ENABLE_EMAIL_DELIVERY`), persistent profile storage (`lib/upload.js`), and HTTPS Nginx (`TRUST_PROXY=true`, `ENABLE_HSTS=true`) are not provisioned. | **OPEN — BLOCKING (`G-08`..`G-11`)** | ASTU ICT provisions infrastructure secrets/services cleanly and passes staging `?detail=full` smoke checks. |
| **`BLK-05` (`REQ-01`..`17`)** | **HIGH** | Institutional ASTU HR Policy Confirmation | Official employee categories, appraisal schedule, weights, grading bands (`DEC-07`), approval hierarchy, `REQ-17` statistical privacy cutoffs, `DEC-08` student eval rule, and `REQ-14` letterhead assets remain `PENDING ASTU CONFIRMATION`. | **OPEN — BLOCKING (`G-07`, `G-12`)** | ASTU HR signs official policy validation package ([docs/hr-policy-validation/](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/)). |
| **`BLK-06` (`SEC-04E-02`)** | ~~MEDIUM~~ | Proxy IP Extraction & Account Throttling | Implemented `extractTrustedClientIp()` (`TRUST_PROXY`, `TRUSTED_PROXY_COUNT`) + SHA-256 normalized email rate limits across credentials login & forgot-password (`phase04e-infra-security.test.mjs` `#5`, `#6`). | **RESOLVED IN CODE (`VERIFIED`)** | Enable `TRUST_PROXY=true`, `TRUSTED_PROXY_COUNT=1`, and Nginx header forwarding during campus deployment (`G-10`). |
| **`BLK-07` (`SEC-04E-03/04/05`)** | ~~LOW~~ | Evidence Quarantine Lifecycle, `/api/health`, S3 Endpoint Validation | Implemented scan lifecycle + pre-storage quarantine rejection + stale cleanup, `/api/health` public lock + token/admin `?detail=full`, and S3 HTTPS/base-path/redirect-block validation (`#1`, `#2`, `#8`, `#9`). | **RESOLVED IN CODE (`VERIFIED`)** | Live S3 & AV smoke verification upon ICT provisioning (`G-08`, `G-09`). |

---

## Preserved Technical Caveats (Non-Blocking for Phase 04E Closure; Tracked for ICT / Staging)
1. **NextAuth / Nodemailer optional peer dependency mismatch:** `next-auth@4.24.15` declares optional peer `nodemailer@^7.0.7` against patched `nodemailer@10.6.7`.
2. **Malformed percent-escape handling in S3 endpoint paths:** `validateAndParseS3Endpoint()` calls `decodeURIComponent()` on endpoint path segments without catching malformed `%` sequences.
3. **Unverified campus S3 compatibility:** Actual third-party S3 provider compatibility remains unverified until ASTU ICT provisions target S3 storage (`G-08`).
4. **Reverse proxy forwarding headers:** Setting `TRUST_PROXY=true`, `TRUSTED_PROXY_COUNT`, and overwriting client forwarding headers in Nginx/LB remain ICT deployment responsibilities (`G-10`/`G-11`).
5. **Pre-existing non-blocking lint warning:** `react-hooks/exhaustive-deps` warning remains documented in [components/ui/select.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/ui/select.jsx#L10).

---

## Workstream 04R Consolidated Staging Execution Cross-Reference (`2026-12-23`)
To transition from Workstream 04's **`C — BLOCKED — INFRASTRUCTURE OR AUTHORIZATION NOT READY`** verdict to authorized staging verification without touching production MongoDB Atlas (`DEC-02` / `BLK-03`), all `25` actionable staging & institutional blockers (`SBR-A1` through `SBR-E5`, spanning Owner Authz, Campus ICT, Staging DBA, HR Policies, and Application Engineering caveats `WS04-003`–`007`) are mapped with unassigned office ownership, prerequisite sequence, and mandatory closure evidence in:
- [workstream_04r_staging_blocker_resolution_plan.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04r_staging_blocker_resolution_plan.md)
- [staging_institutional_execution_matrix.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/staging_institutional_execution_matrix.md)
- [workstream_04r_execution_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04r_execution_report.md)
