# Phase 04E Dependency Remediation Report (`SEC-04E-01`)

**Document ID:** `ASTU-EPMS-P04E-DEP-REG`  
**Date:** 2026-12-19  
**Files Updated:** [package.json](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/package.json), [package-lock.json](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/package-lock.json), [eslint.config.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/eslint.config.mjs), all `models/*.js` Mongoose models, [tests/security-auth.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/security-auth.test.mjs), [app/admin/reports/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx), [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx)

---

## 1. Before vs. After Production Audit Baseline (`npm audit --omit=dev`)

| Severity | Pre-Remediation (`scratch/npm_audit_prod.json`) | Post-Remediation (`scratch/npm_audit_final_verified.json`) | Delta |
| :--- | :---: | :---: | :---: |
| **Critical** | 4 | **0** | `-4` |
| **High** | 7 | **0** | `-7` |
| **Moderate** | 2 | **0** | `-2` |
| **Low / Info** | 0 | **0** | `0` |
| **Total Production Advisories** | **13** | **0** | **`-13` (`found 0 vulnerabilities`)** |

Zero `overrides` or silent suppressions were used; every advisory was resolved through real package upgrades and lockfile resolution (`npm audit fix --legacy-peer-deps`).

---

## 2. Complete 13-Advisory Baseline & Remediation Matrix (`npm audit --omit=dev --json`)

| Package | Direct / Transitive | Severity | Baseline Vulnerable Range | Representative GHSA Advisories | Feature Used / Deployment Exposure | Patched Version Installed | Compatibility Risk & Migration |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`next`** | Direct (`^16.5.3`) | Critical | `<=16.3.0-preview.10` | `GHSA-9qr9-h5gf-34mp` (RCE React Flight), `GHSA-p293-qw3h-jr36` (Windows RCE), `GHSA-4342-x723-ch2f` (Middleware SSRF), `GHSA-492v-c6pp-mqqv` / `GHSA-267c-6grr-h53f` / `GHSA-26hh-7cqf-hhc6` (Middleware bypasses), `GHSA-mwv6-3258-q52c` / `GHSA-q4gf-8mx6-v5v3` (RSC DoS), plus image/cache advisories | App Router, Middleware auth/headers, self-hosted Windows/Linux deployment — **directly exposed**. | **`16.5.3`** | Medium: `next lint` removed (migrated to `eslint` CLI + flat config + `typescript@^5.9.3` devDep) and build uses `next build --webpack`; verified `86/86` routes & Chrome E2E. |
| **`mongoose`** | Direct (`^9.13.6`) | Critical | `5.7.6 - 9.11.4` | `GHSA-pcrw-h46h-c93h` (`sanitizeFilter` bypass), `GHSA-wpg9-53fq-2r8h`, `GHSA-664h-wqgq-64gw`, `GHSA-8332-j7wj-wjw4`, `GHSA-xfcm-rmv3-crmq`, `GHSA-5554-xpxf-j3jr`, etc. | All persistence, auth queries, schema validation — **directly exposed**. | **`9.13.6`** | Medium-High: Mongoose 9 removed `next()` callbacks in synchronous/Promise `pre` hooks; migrated all 11 model files + test helpers cleanly; verified `97/97` tests incl. replica-set TX. |
| **`mongodb`** | Direct (`^7.10.1`) | Critical | `3.3.3 - 7.9.0-dev` | `GHSA-qmhq-mh7j-xr7c` (SRV hijack), `GHSA-77w5-j825-v4qm` (timeout reply exposure), `GHSA-c5cf-gf4q-92vj` (OIDC token leak) | `mongodb+srv://` Atlas connectivity & pooled queries — **directly exposed**. | **`7.10.1`** (root); `mongoose@9.13.6` resolves `7.9.1` without advisories | Low: Replicated Mongoose tx & query suites cleanly. |
| **`next-auth`** | Direct (`^4.24.15`) | Critical | `*` (via transitive deps / auth handlers) | `GHSA-5jpx-9hw9-2fx4`, `GHSA-7rqj-j65f-68wh`, `GHSA-xmf8-cvqr-rfgj`, `GHSA-x445-f3h2-j279` | Credentials/JWT authentication (`authOptions.js`) — **directly exposed** (OAuth/Email providers disabled). | **`4.24.15`** | Low: Installed with `--legacy-peer-deps` only because NextAuth's optional email-provider peer expects `nodemailer@^7.0.7` vs patched `10.6.7`. |
| **`nodemailer`** | Direct (`^10.6.7`) | High | `<=10.1.3` | `GHSA-mm7p-fcc7-pg87`, `GHSA-c7w3-x93f-qmm8`, `GHSA-p6gq-j5cr-w38f`, `GHSA-wmmp-3585-3rmp`, `GHSA-6vj9-mwq6-2f5v`, etc. | Password reset & notification SMTP adapter (`ENABLE_EMAIL_DELIVERY=false` by default; activated under `INT-02`). | **`10.6.7`** | Low: `emailAdapter.js` API compatible; disabled-by-default & HTML-escaped send tests pass. |
| **`sharp`** | Direct (`^0.35.6`) | High | `<=0.35.5-rc.1` | `GHSA-f88m-g3jw-g9cj` (libvips), `GHSA-rgj7-g3m4-5g8c` (libheif), `GHSA-wq5f-xc86-pv6w` (librsvg CVE-2026-96889) | Next.js built-in image optimization / upload processing pipelines. | **`0.35.6`** | Low: SemVer bump handled cleanly; `next build` and Chrome E2E image rendering pass. |
| **`jws`** | Transitive (`jsonwebtoken`) | High | `<3.2.3` | `GHSA-869p-cjfg-cm3x` (HMAC signature verification) | Transitive dependency of `jsonwebtoken`. | **`4.0.1`** (`jsonwebtoken@9.0.3`) | Low: Upgraded `jsonwebtoken` to `^9.0.3`; auth & JWT tests pass. |
| **`postcss`** | Transitive (`next`) | High | `<=8.5.22` | `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | CSS compilation inside Next.js build pipeline. | **`8.5.23`** | None: Resolved automatically by Next `16.5.3` + audit fix. |
| **`preact`** | Transitive (`next-auth`) | High | `10.27.0 - 10.27.2` | `GHSA-36hm-qxxp-pg3m` (JSON VNode injection) | Transitive dependency bundled for NextAuth default UI pages. | **`10.29.8`** | None: Resolved cleanly by `next-auth@4.24.15` / lockfile update. |
| **`nanoid`** | Transitive | High | `<=3.3.17` | `GHSA-28wg-ghj8-5hjv`, `GHSA-2v37-7h3g-55p8`, `GHSA-xwg4-73v4-xw9w` | Build/runtime ID helpers inside transitive Next chain. | Resolved above `3.3.17` | None: Resolved automatically in final tree (`0` advisories). |
| **`source-map-js`** | Transitive (`postcss`) | High | `1.0.0 - 1.2.1` | `GHSA-68fv-2mgg-jv7q` (event-loop DoS on indexed source maps) | Build-time CSS source-map parsing. | Resolved / pruned | None: Zero remaining `source-map-js` advisories. |
| **`semver`** | Transitive (`jsonwebtoken` / `sharp`) | Moderate | `7.0.0 - 7.8.5` | `GHSA-rfgr-cjwv-66j6` (range parsing ReDoS) | Internal package version checks. | **`7.8.6`** | None. |
| **`uuid`** | Transitive (`next-auth`) | Moderate | `<11.1.1` | `GHSA-w5hq-g745-h8pq` (v3/v5/v6 buffer bounds) | Transitive ID generation inside `next-auth`. | **`11.1.1`** | None. |

---

## 3. Non-Vulnerable Tree Note (`npm ls --omit=dev`)

- `npm audit --omit=dev` cleanly reports **`found 0 vulnerabilities`**.
- `npm ls --omit=dev --depth=1` reports one expected peer marker (`nodemailer@10.6.7 invalid: "^7.0.7" from node_modules/next-auth`) because `next-auth@4.24.15` lists `nodemailer@^7.0.7` as an optional peer for its unused email provider, whereas `nodemailer@10.6.7` is required to remediate the high advisories while `ENABLE_EMAIL_DELIVERY=false` remains default.
- Full verification (`npm run lint`, `npm test`, `npm run build`, `phase04e_browser_e2e.mjs`) passed after all upgrades.
