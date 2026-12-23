# ASTU-EPMS — Workstream 04T Controlled Execution Gate Checklist

**Document ID:** `ASTU-EPMS-WS04T-GATES`  
**Date Prepared:** 2026-12-23  
**Git Baseline:** `main` HEAD `6e3a1f8f8fd35f65b15bc91c0efb7ae0d858341a` | Frozen App Baseline: `6696093`  
**Operational Gate State:** **`BLOCKED BY AUTHORIZATION, APPOINTMENTS & EXTERNAL INFRASTRUCTURE`**

---

## Gate 0 — Workstream 04S Authorization & Appointments *(Prerequisite Before Any Engineering Change or Infra Action)*

- [ ] **GATE-00.1:** Official Project Owner (`SH-08`) Decision Sheet (`Decisions A–F`) returned and logged in [workstream_04s_submission_and_decision_log.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_submission_and_decision_log.md). `[CURRENT: NOT PROVIDED]`
- [ ] **GATE-00.2:** Owner verification passes `6/6` checks in [workstream_04s_owner_response_verification.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/workstream_04s_owner_response_verification.md). `[CURRENT: 0/6 FAIL]`
- [ ] **GATE-00.3:** Named leads for Campus ICT, DBA, SecOps, and Engineering confirmed (`UNASSIGNED` resolved). `[CURRENT: UNASSIGNED]`

---

## Gate 1 — Scoped Engineering Remediation & Doc Consistency *(Execute Only Approved Options from Decisions C, D, E)*

- [ ] **GATE-01.1 (`WS04-003` / `WS04T-008`):** Confirm Owner choice (ICT shared POSIX mount at `public/uploads/profiles` vs. authorized `S3ObjectStorageAdapter` PR + orphan cleanup on `POST /api/new-user` tx failure).
- [ ] **GATE-01.2 (`WS04-004`):** Confirm Owner choice (staging waiver vs. authorized PR switching `/register` & `/change-password` to `checkDistributedRateLimit` + account SHA-256 key on `/register` + concurrency/fail-closed tests).
- [ ] **GATE-01.3 (`WS04-005`):** Confirm Owner choice (preflight URL syntax check vs. authorized PR adding `decodeURIComponent` `try/catch` + negative `%ZZ` regression test).
- [ ] **GATE-01.4 (`WS04-006`):** Obtain documentation approval to update `DBA-11` (`L43`) in [database_dba_execution_checklist.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_dba_execution_checklist.md#L43) from `` `62` `` to `` `69` `` after confirming schema index count (`69`), then verify & update `WS04-006` / `SBR-E4`.
- [ ] **GATE-01.5 (Release Regression Gate):** If any code PR is approved above, re-run full `npm run lint`, full `npm test` (including `--replSet rs0` ACID tx suite), `npm run build`, and connected `npm audit --omit=dev` (`WS04T-009`).

---

## Gate 2 — Authorized ICT & DBA Staging Infrastructure Readiness *(Track B & Track C Staging Only)*

- [ ] **GATE-02.1 (Staging Isolation):** Verify zero production Atlas (`DEC-02` / `SBR-C5`), zero production PII, and zero institutional HR pilot data enter staging.
- [ ] **GATE-02.2 (Proxy, Secret Vault & Config):** Provision staging Node host, HTTPS Nginx/LB (`X-Forwarded-For` overwrite matching `TRUST_PROXY=true` & `TRUSTED_PROXY_COUNT`), staging `.env.staging`, `NEXTAUTH_SECRET`, and `HEALTH_CHECK_TOKEN`.
- [ ] **GATE-02.3 (External Services):** Provision private staging S3 bucket, ClamAV/webhook scanner (`EVIDENCE_AV_MODE`), Upstash-compatible Redis HTTP REST (`/pipeline`, `REDIS_STRICT_MODE=true`), staging SMTP relay, and persistent profile storage (`SBR-B5` or `SBR-E1`).
- [ ] **GATE-02.4 (Staging DB & Additive Indexes):** Provision isolated staging MongoDB `7.0/8.0+` Multi-Node Replica Set, inspect actual `coll.indexes()` vs `69` declared schema indexes (`production_database_index_inventory.md`), verify duplicate checks (`DBA-10`), deploy missing unique/partial/`PasswordResetToken` TTL indexes additively via `createIndex()` (**NEVER blind `syncIndexes()`**), and pass `IAT-03` backup/restore parity drill.

---

## Gate 3 — Staging Verification & Sign-Off (`Workstream 04 Stages B–F` Re-Run)

- [ ] **GATE-03.1 (`IAT-01`–`IAT-10`):** Execute full ICT & DBA infrastructure acceptance suite cleanly against live staging.
- [ ] **GATE-03.2 (`WS04T-009` Build Audit):** Execute connected `npm audit --omit=dev` inside staging container build (`0 vulnerabilities` archived).
- [ ] **GATE-03.3 (Health & Privacy Smoke):** Verify `GET /api/health` (public minimal), `GET /api/health?detail=full` (`x-health-token` confirming `replicaSet: true`, `rateLimiter: 'redis_rest'`, `objectStorageConfigured: true`), and synthetic end-to-end evaluation/PDF/CSV/evidence flows cleanly.
- [ ] **GATE-03.4 (Production Guardrail Preserved):** Confirm institutional pilot (`G-13`), official ASTU HR directives (`REQ-01`–`REQ-17`), `DEC-08` student evaluation, and production Atlas (`DEC-02`) remain **held separately** until independent closure gates pass.
