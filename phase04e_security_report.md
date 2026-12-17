# Phase 04E Security & Infrastructure Readiness Report

**Document ID:** `ASTU-EPMS-P04E-04`  
**Phase:** Phase 04E  
**Date:** 2026-12-17  

---

## 1. Security Controls Implemented & Verified

1. **Formula Injection & Export Safety (`THREAT-09` / `REP-07`):**
   - [lib/reports/csvExport.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/csvExport.js) neutralizes values matching `^[\s\u0000-\u001F]*[=+\-@\t\r]` with a leading single quote (`'`) prior to RFC-4180 quoting.
   - Removal of `jspdf` and `html2canvas` closed `jspdf <= 4.2.0` critical CVEs and transitive `dompurify` advisories from client bundles.
2. **HTTP Security Headers & Hardened Cookies (`next.config.mjs`, `lib/authOptions.js`):**
   - Every response emits `Content-Security-Policy` (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains` activates conditionally when `ENABLE_HSTS=true`.
   - NextAuth cookies explicitly set `httpOnly: true`, `sameSite: 'lax'`, and `secure: true` (`__Secure-` / `__Host-` prefixes) whenever `NODE_ENV=production` and `NEXTAUTH_URL` uses `https://`.
3. **Distributed Rate Limiting & Password Recovery (`lib/rateLimit.js`, `app/api/auth/*`):**
   - `POST /api/auth/callback/credentials`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password` apply `checkDistributedRateLimit` (Upstash/Redis REST HTTP pipeline when `REDIS_REST_URL` & `REDIS_REST_TOKEN` are present; in-memory fallback cleanly in dev).
   - Password reset tokens use `crypto.randomBytes(32)` stored solely as SHA-256 digests (`PasswordResetToken`), expire via MongoDB TTL after 15 minutes, are claimed atomically via `findOneAndUpdate`, enforce strong password complexity, preserve single bcrypt hashing via `user.save()`, increment `user.tokenVersion` to invalidate active JWTs, prevent account enumeration via identical `200` responses, and record `PASSWORD_RESET_REQUESTED` and `PASSWORD_RESET_COMPLETED` audit events.
4. **Private Object Storage & Malware Scan Fail-Closed Controls (`ACT-02`):**
   - [lib/storage/s3ObjectStorage.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/s3ObjectStorage.js) implements signed AWS SigV4 private object operations (`x-amz-acl: private`).
   - [lib/storage/evidenceStorage.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js), [lib/evaluation/privacy.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/privacy.js), and [app/api/evaluation-evidence/[id]/route.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-evidence/[id]/route.js) integrate ClamAV TCP (`clamav_tcp` `zINSTREAM\0`) and `http_webhook` scanners, block `pending`/`quarantined` downloads (`422`), hide unscanned items from other evaluators/managers, and fail closed in `NODE_ENV=production` whenever AV scanning or persistent object storage are unconfigured.

---

## 2. Production Security Dependency Audit (`npm audit --omit=dev`)

Following `npm uninstall jspdf html2canvas`, `npm audit --omit=dev --audit-level=moderate` reported **13 remaining advisories** (`2 moderate`, `7 high`, `4 critical`) in upstream framework packages (`next`, `mongodb`/`mongoose`, `nodemailer` `6.x`, `jws`, `nanoid`, `postcss`, `preact`, `semver`, `sharp`, `source-map-js`, `uuid`). Resolving `next` (`15.4.5`), `mongoose`, `nodemailer` (`6.10.1` -> `10.x`), and `sharp` requires controlled major/breaking upgrades scheduled under Release Gate `G-03`.

---

## 3. Infrastructure Remaining External / Blocked Before Production

- **MongoDB Atlas (`DEC-02` / `ACT-01`):** Public DNS `SRV`/`A`/`TXT` resolve cleanly, but outbound TCP `:27017` returns `ETIMEDOUT` across all three cluster shards. Production data remains untouched.
- **External Services (`ACT-02` / `INT-02`):** S3-compatible bucket, ClamAV daemon, Redis REST instance, ASTU SMTP relay, and HTTPS reverse proxy are code-ready / adapter-tested but **unprovisioned** in ASTU infrastructure.
