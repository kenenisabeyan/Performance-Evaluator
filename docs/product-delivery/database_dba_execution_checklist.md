# ASTU-EPMS — DBA Execution Checklist (`DEC-02` / `ACT-01`)

**Document ID:** `ASTU-EPMS-WS02-DBACHK`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Current Execution State:** **`BLOCKED BY NETWORK ACCESS` & `BLOCKED BY OWNER AUTHORIZATION`**  
**Guardrail:** Follow step order strictly. **Do not skip pre-flight backups or run writes/index builds against production Atlas without signed gate approvals.**

---

## Phase 1 — Network, Access & Read-Only Atlas Inspection (`DEC-02` Gate)

*Preconditions: Written Owner/ICT authorization for read-only audit; zero production writes permitted.*

- [ ] **DBA-01 (Network Egress):** Verify outbound IPv4 TCP/TLS `:27017` reachability from authorized DBA/audit host to every shard host resolved via `_mongodb._tcp.<cluster>` (resolving prior `ETIMEDOUT` `2026-12-16` block). `[STATUS: BLOCKED BY NETWORK ACCESS]`
- [ ] **DBA-02 (Cluster State):** Confirm Atlas cluster (`atlas-117j5h-shard-0` or target cluster) is active (unpaused), running MongoDB `7.0`/`8.0`+ as a **Multi-Node Replica Set**, and audit IP allowlist is set cleanly. `[STATUS: BLOCKED BY NETWORK ACCESS]`
- [ ] **DBA-03 (Read-Only Credential):** Provision strictly `read`-role MongoDB user scoped solely to target application database (`astu_epms`). `[STATUS: SPECIFIED FOR DBA EXECUTION]`
- [ ] **DBA-04 (Topology Verification):** Run `db.adminCommand({ hello: 1 })` / `rs.status()` cleanly and record `setName`, replica members, `PRIMARY`/`SECONDARY` health, and server version. `[STATUS: NOT VERIFIED]`
- [ ] **DBA-05 (Read-Only Collection Inspection):** Execute read-only probe:
  ```bash
  ATLAS_INSPECT_CONFIRMED=true node --import ./tests/register-alias.mjs scripts/inspect-atlas-readonly.mjs
  ```
  Retain PII-redacted JSON output showing `evaluations`, `tasks`, `users`, `departments`, `teams`, `auditlogs` counts, status/schemaVersion distributions, and existing `indexNames`. `[STATUS: NOT VERIFIED]`

---

## Phase 2 — Backup Integrity & Isolated Restoration Drill (`ACT-01` Gate)

*Preconditions: Phase 1 complete; separate isolated staging/restore target available (never production).*

- [ ] **DBA-06 (Backup Capture Verification):** Record active Atlas automated backup schedule or `mongodump --oplog` archive ID, SHA-256 checksum, UTC timestamp, and encryption-at-rest confirmation. *(Obtain Owner/ICT sign-off on official RPO/RTO.)* `[STATUS: NOT VERIFIED]`
- [ ] **DBA-07 (Isolated Restore Execution):** Restore snapshot/dump strictly to an isolated non-production restore target (`astu_epms_restore_test`). Record restore elapsed time against target RTO. `[STATUS: NOT VERIFIED]`
- [ ] **DBA-08 (Parity & Index Verification):** Verify restored collection `countDocuments()` matches snapshot metadata 100%, capture `db.<coll>.getIndexes()` on every collection, and verify `{ schemaVersion: { $ne: 2 } }` queries & test logins work without exposing unredacted PII in logs. `[STATUS: NOT VERIFIED]`
- [ ] **DBA-09 (Owner `DEC-02` Sign-Off):** Submit Phase 1 + Phase 2 evidence package to Project Owner for written `DEC-02` unblocking approval. `[STATUS: BLOCKED BY OWNER AUTHORIZATION]`

---

## Phase 3 — Duplicate Pre-Checks & Explicit Index Deployment (`autoIndex: false`)

*Preconditions: Owner `DEC-02` sign-off complete; all testing executed on isolated restored copy BEFORE touching production.*

- [ ] **DBA-10 (Duplicate-Key Dry-Run on Restored Target):** Execute read-only aggregation scans across unique/partial-unique targets in [production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md), paying special attention to `users.employeeId` (`null` vs missing), `users.email`, `departments`, `teams`, and `employmentassignments` (`isCurrent: true`). `[STATUS: SPECIFIED FOR DBA EXECUTION]`
- [ ] **DBA-11 (Additive Index Staging Verification):** Compare existing Atlas indexes against the `75` schema-declared indexes verified across all `15` models ([production_database_index_inventory.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/production_database_index_inventory.md), updated from `69` to include `MediaAsset` (`5`) and `User.profileImage` (`1`) under `WS04-003`); deploy missing indexes additively on the isolated restored target using `createIndex(...)` (preserving exact `partialFilterExpression`, `unique`, `sparse`, and `PasswordResetToken.expiresAt` `expireAfterSeconds: 0` TTL), and verify `db.<coll>.getIndexes()` parity and `.explain('executionStats')` `IXSCAN`. **Do not drop unknown legacy indexes without Owner approval, and never run `syncIndexes()`.** `[STATUS: SPECIFIED FOR DBA EXECUTION]`
- [ ] **DBA-12 (Production Maintenance-Window Index Execution):** Obtain explicit Owner + DBA change-window sign-off, create pre-change snapshot backup, deploy verified additive indexes via rolling Atlas index build, and confirm zero failed builds or lock regressions. `[STATUS: BLOCKED BY OWNER AUTHORIZATION]`

---

## Phase 4 — Runtime Least-Privilege Credentials & Handover

- [ ] **DBA-13 (Runtime App User):** Provision least-privilege `readWrite` MongoDB account strictly for `astu_epms` (zero `dbAdmin`/`clusterAdmin`) and inject `MONGODB_URI` cleanly into staging/prod secret manager (never Git). `[STATUS: SPECIFIED FOR DBA EXECUTION]`
- [ ] **DBA-14 (Staging Integration Sign-Off):** Verify staging app boots with `NODE_ENV=production` (`autoIndex: false`), `/api/health?detail=full` reports `{ pingOk: true, state: 'connected', replicaSet: true }`, and staging replica-set transaction abort/concurrency smoke passes. `[STATUS: NOT VERIFIED]`

