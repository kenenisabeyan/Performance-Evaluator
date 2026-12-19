# ASTU-EPMS — Production Network, TLS, Reverse Proxy & Security Requirements

**Document ID:** `ASTU-EPMS-WS03-NETSEC`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Reference Baseline:** Branch `main` — commit `6696093`  
**Classification:** **`IMPLEMENTED IN APPLICATION`** (app headers/checks) | **`SPECIFIED BUT NOT PROVISIONED`** (edge proxy/network/firewall controls)

---

## 1. Network Segmentation & Zero Direct Backend Exposure

```text
[Campus & Public Users]
        │ HTTPS (TCP 443, TLS 1.2 / 1.3 only; HTTP 80 -> 301/308 HTTPS)
        ▼
[Reverse Proxy / Load Balancer (Nginx / Caddy / Enterprise LB)]
  • Only edge node exposed to public/campus ingress (443/80)
  • Overwrites untrusted X-Real-IP & X-Forwarded-For headers
  • Enforces upload ceiling (10 MB) & upstream timeouts (>= 60s)
        │ Private App Subnet HTTP (Port 3000) — blocked from direct external access
        ▼
[ASTU-EPMS Node.js Runtime (`next start` — Commit 6696093)]
        ├──► MongoDB Atlas / Replica Set (IPv4 TCP 27017, TLS)       [BLOCKED: DEC-02]
        ├──► Private S3 Storage Endpoint (HTTPS 443, redirect:error) [UNPROVISIONED]
        ├──► ClamAV Daemon (TCP 3310) or HTTPS AV Webhook            [UNPROVISIONED]
        ├──► Upstash-Compatible Redis HTTP REST (HTTPS 443)          [UNPROVISIONED]
        └──► Institutional SMTP Relay (TCP 587 STARTTLS / 465 SMTPS) [UNPROVISIONED]
```

**Firewall / Subnet Isolation Rules (`SPECIFIED BUT NOT PROVISIONED`):**
1. Deny direct public access to Next.js port (`3000`), ClamAV (`3310`), Redis, and MongoDB (`27017`).
2. Restrict S3 bucket IAM and network policy strictly to application server egress IP(s) and authorized backup/audit automation; zero anonymous `s3:GetObject` or `s3:ListBucket`.
3. Restrict MongoDB Atlas / DB egress purely to authorized application runtime subnets and DBA audit runners (`DEC-02` `27017` rule).

---

## 2. Reverse Proxy Forwarding-Header & Throttling Requirements (`SEC-04E-02`)

1. **Client IP Overwrite Requirement:** Because [lib/rateLimit.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/rateLimit.js) trusts forwarding headers **only** when `TRUST_PROXY=true`, and reads `hops[Math.max(0, hops.length - TRUSTED_PROXY_COUNT)]`, the edge proxy **must strip or overwrite** attacker-supplied `X-Forwarded-For` / `X-Real-IP`:
   ```nginx
   # Example for 1 trusted edge Nginx tier (match TRUST_PROXY=true & TRUSTED_PROXY_COUNT=1):
   proxy_set_header X-Real-IP $remote_addr;
   proxy_set_header X-Forwarded-For $remote_addr;
   proxy_set_header X-Forwarded-Proto $scheme;
   proxy_set_header Host $http_host;
   ```
   - *Multi-hop proxy chain:* If an upstream institutional CDN/WAF legitimately precedes Nginx, set Nginx `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` **after** `real_ip_header` / `set_real_ip_from` strips untrusted upstream hops, and configure `TRUSTED_PROXY_COUNT` to the exact count of trusted internal proxies (`1`, `2`, etc.).
2. **Upload & Latency Ceilings:**
   - Evidence uploads support up to `5 MB` binary payloads ([evidenceStorage.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/storage/evidenceStorage.js)), and profile avatars support `2 MB` ([upload.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/upload.js)). Configure proxy `client_max_body_size 10m;` and `proxy_read_timeout 60s;` (covers `15s` AV scan + S3 upload + server PDF generation).

---

## 3. TLS, Cookies & Security Headers (`NFR-SEC-04`)

- **TLS Policy (`SPECIFIED BUT NOT PROVISIONED`):** TLS 1.2 & TLS 1.3 only (disable TLS 1.0/1.1, SSLv3, RC4, 3DES), automated ACME/CA cert renewal, redirect HTTP `:80` -> HTTPS `:443`.
- **Cookie & Session Hardening (`IMPLEMENTED IN APPLICATION` — [authOptions.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/authOptions.js)):** Setting `NODE_ENV=production` + `NEXTAUTH_URL=https://...` enforces `__Secure-next-auth.session-token` (`HttpOnly`, `SameSite=Lax`, `Secure`), `__Secure-next-auth.callback-url`, and `__Host-next-auth.csrf-token` (`HttpOnly`, `SameSite=Lax`, `Secure`, `Path=/`).
- **HTTP Security Headers (`IMPLEMENTED IN APPLICATION` — [next.config.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs)):**
  - `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains` (activated when `ENABLE_HSTS=true`).
- *Reverse-Proxy Header Caution:* Ensure Nginx/LB passes through application security headers (`proxy_hide_header` must NOT strip `CSP` or `HSTS`) and does not append conflicting relaxed headers.

---

## 4. Operational Diagnostics, Logging & Secret Management

- **Secret Governance:** Keep `MONGODB_URI`, `NEXTAUTH_SECRET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `REDIS_REST_TOKEN`, `SMTP_PASS`, `EVIDENCE_AV_WEBHOOK_TOKEN`, and `HEALTH_CHECK_TOKEN` strictly in platform secret injection / OS vault (file mode `0600` if env file on host), zero commits to Git, zero plain-text echo in logs.
- **Health Endpoint Exposure ([app/api/health/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/health/route.js)):**
  - Public probes (`GET /api/health`, `GET /api/health?probe=live`) return strictly `{ status, timestamp }` (`200`/`503`).
  - Detailed diagnostics (`GET /api/health?detail=full`) require either valid timing-safe `x-health-token` header matching `HEALTH_CHECK_TOKEN` or active `admin` session; restrict `?detail=full` scraping to internal monitoring subnets.
- **Fail-Closed Defaults in Production (`NODE_ENV=production`):**
  - Unconfigured `EVIDENCE_STORAGE_PROVIDER` -> `LocalPrivateStorageAdapter` throws hard startup/request error.
  - Unconfigured `EVIDENCE_AV_MODE` -> uploads fail closed (`HTTP 503`).
  - Unconfigured/down Redis with `REDIS_STRICT_MODE=true` -> auth throttling fails closed (`HTTP 429`).
  - Non-HTTPS `S3_ENDPOINT` -> rejected by `validateAndParseS3Endpoint()`.
