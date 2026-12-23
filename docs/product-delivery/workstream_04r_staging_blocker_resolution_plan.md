# Workstream 04R — Staging Blocker Resolution & Execution Plan

**Document ID:** `ASTU-EPMS-WS04R-PLAN`  
**Date:** 2026-12-23  
**Verified Repository `HEAD`:** `31bda37f87b06bdad5af1822c5a1136e86ed807e` (`main`)  
**Approved Application Baseline:** Commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Preceding Verdicts Preserved:** Workstream 01 (`A`), Workstream 02 (`A`), Workstream 03 (`A`), Workstream 04 (`C — BLOCKED — INFRASTRUCTURE OR AUTHORIZATION NOT READY`)

---

## 1. Objective & Scope Guardrails

This plan coordinates real institutional execution across five parallel/sequenced tracks (`Track A`–`Track E`) to resolve every blocker identified in Workstream 04 before re-running Stage B–F staging verification.
- **Boundary Separation:** Production Atlas (`DEC-02`) remains isolated and separate from staging DB provisioning. Zero cloud provisioning, production DB access, ASTU policy assumptions, pilot approvals, or unverified Phase 04D/04E modifications are executed here.

---

## 2. Dependency-Aware Execution Sequence & Parallelism

```text
[PARALLEL INITIATION]
 ├── Track A: SBR-A1, SBR-A2 (Written Staging Authz, Data Rules, Named Track Owners)
 ├── Track D: SBR-D1..D4 (ASTU HR REQ-01..17 Validation — Non-Blocking for Synthetic Staging Bring-Up; Blocking for Institutional Pilot Config)
 └── Track E Scoping: SBR-E1..E5 (Assess Profile-Photo Shared Vol vs S3 PR, Rate-Limit Scope, S3 URI Catch, Doc/Build Caveats)
         │
         ▼  (Requires SBR-A1 + SBR-A2 Written Owner Authorization)
[PARALLEL INFRASTRUCTURE & DB SETUP]
 ├── Track B (ICT): Host/Runtime (SBR-B1) ─► Proxy/TLS/TRUST_PROXY (SBR-B2)
 │                   & External Staging Services (SBR-B4 S3, SBR-B5 Avatars, SBR-B6 AV, SBR-B7 Redis REST, SBR-B8 SMTP)
 └── Track C (DBA): Isolated Staging Replica Set & Roles (SBR-C1) ─► Topology Hello/RS (SBR-C2)
                     ─► Inspect Actual Indexes vs 69 Declared (SBR-C3) ─► Approved Additive Indexes + TTL ─► Staging Restore Drill (SBR-C4)
         │
         ▼  (Requires Tracks B & C Verified Ready)
[SECRETS & PRE-DEPLOY VALIDATION GATE]
 ├── Vault Secrets Injection (.env.staging, HEALTH_CHECK_TOKEN, NEXTAUTH_SECRET) (SBR-B3) + Monitoring/Alerts (SBR-B9)
 └── Pre-Deployment 7-Condition Verification Gate (§3)
         │
         ▼
[RE-RUN WORKSTREAM 04: Authorized Stages B, C, D, E, F, G Against Live Staging]
```

*(Production Atlas Gate `DEC-02` / `SBR-C5` runs on its separate DBA/Owner track and **must** close independently before any production go-live gate, without blocking isolated synthetic staging bring-up.)*

---

## 3. Seven Mandatory Gates Before Any Staging Deployment May Start

Staging deployment (`Workstream 04 Stage B`) is strictly **prohibited** until all `7` gates below carry physical, verifiable closure evidence:
1. **Written Staging Authorization:** Signed Owner authorization (`SBR-A1`, `SBR-A2`) defining staging boundaries, synthetic-only data rules, named technical leads (`UNASSIGNED` resolved), and explicit exclusion of production Atlas & `DEC-08`.
2. **Isolated Staging Infrastructure Provisioned:** Dedicated staging compute/runtime host (`SBR-B1`, Node `>=20`), reverse proxy with HTTPS/TLS 1.2+, `10m`/`60s` upload rules, and `X-Forwarded-For` overwrite matching `TRUST_PROXY=true` / `TRUSTED_PROXY_COUNT` (`SBR-B2`).
3. **Staging Database Access & Topology Verified:** Isolated staging MongoDB cluster reachable on `:27017`, `readWrite` runtime user provisioned, and `hello`/`rs.status()` confirming active Multi-Node Replica Set (`SBR-C1`, `SBR-C2`).
4. **Required Indexes Reviewed & Deployed Cleanly:** Existing staging `coll.indexes()` inspected and compared against the `69` schema-declared indexes in [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md); required unique, partial-unique, and `PasswordResetToken.expiresAt` (`expireAfterSeconds: 0`) TTL indexes deployed additively via DBA checklist (`SBR-C3`) without blind `syncIndexes()`, and isolated staging restore verified (`SBR-C4`).
5. **Required External Services Provisioned:** Private staging S3 bucket (`SBR-B4`), persistent profile storage (`SBR-B5` or authorized `SBR-E1`), ClamAV/HTTPS AV (`SBR-B6`), Upstash-compatible Redis HTTP REST + `REDIS_STRICT_MODE=true` (`SBR-B7`), staging SMTP relay + test inbox (`SBR-B8`), and health monitoring/alerting (`SBR-B9`).
6. **Staging Secrets Securely Injected:** `.env.staging` / secret vault populated with staging-only `NEXTAUTH_SECRET`, `HEALTH_CHECK_TOKEN`, and service credentials (`SBR-B3`; zero shared production values).
7. **Application Preflight & Track E Disposition Validated:** Env completeness check (`44` vars), build audit (`npm audit --omit=dev` -> `0`), and explicit Owner disposition recorded for Track E items (`SBR-E1`–`SBR-E5`).

---

## 4. Evidence-Controlled Closure Standard

No blocker transitions to **CLOSED** based on verbal claims, design specs, or proposed configs. Required closure evidence per category:
- **Authorization (`Track A`):** Signed Owner authorization memo + approved synthetic-test boundary & named lead roster.
- **ICT (`Track B`):** Provisioning confirmation + sanitized `.env.staging` key audit + `openssl`/`curl` proxy & TLS proof + live `IAT-04`–`IAT-10` logs.
- **DBA (`Track C`):** `rs.status()` log + `coll.indexes()` pre/post JSON diff + `createIndex()` output + `IAT-03` restore parity checksums & counts.
- **HR Policy (`Track D`):** Physically submitted official ASTU documents (`EVD-DOC-01`–`13`) logged in the Formal Evidence Register & signed `HR-DEC-01`–`17` records.
- **Engineering (`Track E`):** Approved scope decision (infra mount vs authorized maintenance PR) + passing regression tests, `npm run lint`, `npm run build`, and `npm audit --omit=dev`.
