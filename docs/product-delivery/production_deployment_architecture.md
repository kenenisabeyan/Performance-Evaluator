# ASTU-EPMS Production Deployment Architecture & Environment Specification

**Document ID:** `ASTU-EPMS-INFRA-01`  
**Version:** `v1.0`  
**Date:** 2026-12-16  
**Scope:** Infrastructure deployment blueprint (`ACT-01`, `ACT-02`, `INT-01`..`INT-05`)  
**Safety Notice:** This document specifies production readiness requirements and adapter configuration. It does **not** claim production infrastructure is currently provisioned or approved for live deployment.

---

## 1. Runtime & Network Architecture

```text
  [ASTU Campus & Authenticated Users]
                 │  HTTPS (TLS 1.2+ / 1.3, HSTS enabled)
                 ▼
  [Reverse Proxy: Nginx / Caddy / Load Balancer]
   - Terminates TLS cleanly & preserves X-Forwarded-Proto / X-Forwarded-For
   - Enforces body upload ceiling (max 10 MB)
   - Monitors readiness probe: GET /api/health
                 │  HTTP internal loopback/VPC
                 ▼
  [ASTU-EPMS Next.js 15 Node.js Server (LTS Node 20/22)]
   - next start / standalone build with outputFileTracingIncludes: assets/fonts/**
   - Emits CSP, X-Frame-Options: DENY, nosniff, Referrer-Policy, conditional HSTS
   - Enforces server-side RBAC + delegated org scope + lockVersion OCC
                 │
   ┌─────────────┼─────────────┬─────────────┬──────────────┐
   ▼             ▼             ▼             ▼              ▼
[MongoDB       [Private S3   [ClamAV TCP / [Redis REST   [ASTU SMTP
 Atlas M10+     Object Buck.   AV HTTP]      Rate Limiter] Relay]
 Replica Set]   (ACT-02)      (zINSTREAM)   (429 auth RL) (INT-02)
```

---

## 2. Canonical Environment Variable Contract (`.env.example` / Production Spec)

Secrets **must** be injected via an institutional secret store or container environment — never committed to Git.

```dotenv
# --- Core Application & Auth ---
NODE_ENV=production
NEXTAUTH_URL=https://epms.astu.edu.et
NEXTAUTH_SECRET=<64-hex-cryptographically-random-secret>
ENABLE_HSTS=true

# --- Database (Atlas Replica Set; DEC-02 Gate Must Pass First) ---
MONGODB_URI=mongodb+srv://<least-priv-app-user>:<secret>@cluster0.example.mongodb.net/astu_epms?retryWrites=true&w=majority
# Note: lib/mongodb.js explicitly enforces autoIndex: false in production!

# --- Private Object Storage (ACT-02; Required in Production) ---
EVIDENCE_STORAGE_PROVIDER=object_storage
S3_ENDPOINT=https://s3.internal.astu.edu.et
S3_REGION=us-east-1
S3_BUCKET=astu-epms-evidence-private
S3_ACCESS_KEY_ID=<secret-access-key-id>
S3_SECRET_ACCESS_KEY=<secret-access-key>
S3_FORCE_PATH_STYLE=true
S3_KEY_PREFIX=evidence
# ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD must remain unset/false in production.

# --- Malware Scanning (ACT-02; Fail-Closed In Production When Unset) ---
EVIDENCE_AV_MODE=clamav_tcp
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
# Alternatively:
# EVIDENCE_AV_MODE=http_webhook
# EVIDENCE_AV_WEBHOOK_URL=https://av-scanner.internal.astu.edu.et/scan
# EVIDENCE_AV_WEBHOOK_TOKEN=<scanner-token>
# EVIDENCE_AV_ALLOW_BYPASS must remain unset/false in production.

# --- Distributed Rate Limiting & Reverse Proxy Trust ---
TRUST_PROXY=true
TRUSTED_PROXY_COUNT=1
REDIS_REST_URL=https://redis-rest.internal.astu.edu.et
REDIS_REST_TOKEN=<redis-rest-bearer-token>
REDIS_STRICT_MODE=true
AUTH_LOGIN_MAX_ATTEMPTS=20
AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS=10
AUTH_FORGOT_MAX_ATTEMPTS=10
AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS=5
AUTH_RESET_MAX_ATTEMPTS=15
# Note: Only set TRUST_PROXY=true when Nginx/LB overwrites or appends X-Forwarded-For reliably:
#   proxy_set_header X-Real-IP $remote_addr;
#   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; (or $remote_addr for single hop)

# --- Internal Health Probe Authorization ---
HEALTH_CHECK_TOKEN=<64-hex-monitoring-probe-secret>

# --- Transactional Email (Disabled Unless Provisioned) ---
ENABLE_EMAIL_DELIVERY=false
# Set to true once ASTU ICT SMTP relay is authorized (INT-02):
# SMTP_HOST=smtp.astu.edu.et
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=<smtp-user>
# SMTP_PASS=<smtp-password>
# SMTP_FROM="ASTU EPMS <no-reply@astu.edu.et>"
```

---

## 3. Infrastructure Security & Storage Controls Verified in Code

1. **Private Object Storage (`lib/storage/s3ObjectStorage.js`):**
   - Uses AWS Signature v4 (`AWS4-HMAC-SHA256`) with `x-amz-acl: private` and zero public object URLs.
   - `getEvidenceStorageProvider()` fails closed in `NODE_ENV=production` if `EVIDENCE_STORAGE_PROVIDER` falls back to `local_private` without `ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD=true`.
   - Profile image uploads under `lib/upload.js` should similarly mount persistent storage or migrate to `S3ObjectStorageAdapter` before horizontal multi-replica scaling.
2. **Malware Scanning (`lib/storage/evidenceStorage.js`):**
   - Supports `clamav_tcp` (`zINSTREAM\0` 64 KB chunks) and `http_webhook`.
   - Fails closed (`HTTP 503`) in `NODE_ENV=production` if `EVIDENCE_AV_MODE` is unconfigured (`unconfigured_dev_stub`), blocking unverified file acceptance.
3. **Security Headers & Cookies (`next.config.mjs`, `lib/authOptions.js`):**
   - Enforces `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
   - Enables `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `ENABLE_HSTS=true`.
   - Enforces `__Secure-next-auth.session-token` (`httpOnly: true`, `sameSite: 'lax'`, `secure: true`) when `NODE_ENV=production` and `NEXTAUTH_URL` uses `https://`.
4. **Distributed Auth Throttling & Password Recovery (`lib/rateLimit.js`, `app/api/auth/*`):**
   - `extractTrustedClientIp()` ignores `X-Forwarded-For` / `X-Real-IP` unless `TRUST_PROXY=true`, and uses right-most untrusted hop calculation (`TRUSTED_PROXY_COUNT`) so spoofed left-side headers cannot bypass limits.
   - `POST /api/auth/callback/credentials` enforces both IP-level and hashed normalized-account `checkDistributedRateLimit` (Redis REST pipeline or fallback).
   - `POST /api/auth/forgot-password` enforces both IP-level and hashed normalized-email throttling uniformly before DB lookup, returns uniform HTTP `200`, generates 256-bit random tokens stored strictly as SHA-256 hashes with 15-minute MongoDB TTL, dispatches via `emailAdapter` only when enabled, and never leaks tokens in HTTP JSON.
   - `POST /api/auth/reset-password` enforces password complexity, atomically claims the token, invokes `user.save()` single bcrypt hashing, increments `tokenVersion`, and records immutable `AuditLog` entries.
5. **Health Probe (`app/api/health/route.js`):**
   - Public `GET /api/health` and `GET /api/health?probe=live` return strictly `{ status, timestamp }` (`200`/`503`) without internal database topology or infrastructure adapter states.
   - Detailed diagnostics (`?detail=full`) require either an authenticated `admin` session or valid timing-safe `x-health-token` matching `HEALTH_CHECK_TOKEN`.

---

## 4. Controlled Production Database & Deployment Runbook (`DEC-02` Dependent)

1. Complete `DEC-02` Steps 1–4 in [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md).
2. Confirm Atlas M10+ Replica Set topology (`transactions + readConcern: snapshot + writeConcern: majority` supported cleanly).
3. Run explicit, DBA-approved index deployment out-of-band (since production runtime uses `autoIndex: false` in `lib/mongodb.js`).
4. Build production bundle (`npm run build`), verify `/api/health` returns `200`, confirm `npm audit --omit=dev` (`found 0 vulnerabilities` verified at `6696093`), and keep previous release artifact staged for instant rollback alongside snapshot backup.

---

## 5. Detailed Workstream 03 ICT Provisioning Handoff Package (`2026-12-19`)

For full campus ICT execution specs, exact `44`-variable configuration matrix, proxy/TLS requirements, `IAT-01`–`IAT-10` acceptance tests, and unassigned operational handoff checklists, see:
- [ict_infrastructure_provisioning_specification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_infrastructure_provisioning_specification.md)
- [production_environment_configuration_matrix.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_environment_configuration_matrix.md)
- [infrastructure_acceptance_test_procedures.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/infrastructure_acceptance_test_procedures.md)
- [production_network_and_security_requirements.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_network_and_security_requirements.md)
- [ict_provisioning_handoff_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/ict_provisioning_handoff_checklist.md)
- [workstream_03_execution_report.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_03_execution_report.md)
