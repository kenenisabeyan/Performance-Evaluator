# ASTU-EPMS — Database Production Readiness Report (`Workstream 02`)

**Document ID:** `ASTU-EPMS-WS02-DBPROD`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Code Baseline:** Branch `main` — commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Governance Reference:** `DEC-02` / `ACT-01` (`BLOCKED`) | Historical record preserved in [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md)

---

## 1. Executive Database Readiness Summary

The ASTU-EPMS application layer (`mongoose@9.13.6`, `mongodb@7.10.1`) implements replica-set-aware transactions (`withTransaction`), optimistic concurrency control (`optimisticConcurrency: true` + atomic `lockVersion` CAS), production index-safety (`autoIndex: false`), legacy v1 isolation (`schemaVersion: { $ne: 2 }`), and fail-closed startup behavior. All transaction, concurrency, and schema-index behaviors are **`VERIFIED IN LOCAL TEST ENVIRONMENT`** against isolated MongoDB `8.0` standalone and single-node replica-set (`rs0`) processes.

However, **production database readiness remains `BLOCKED BY NETWORK ACCESS` and `BLOCKED BY OWNER AUTHORIZATION`**: outbound TCP `:27017` to the configured Atlas cluster historically failed with `ETIMEDOUT`, production documents/indexes remain uninspected (`NOT VERIFIED`), explicit out-of-band production index deployment has not run, and isolated backup restoration remains **`NOT VERIFIED`**.

---

## 2. Database Engine, Driver & Connection Configuration (`lib/mongodb.js`)

| Property | Source Observation (`lib/mongodb.js` / `package.json`) | Operational Implication | Classification |
|---|---|---|---|
| **Driver / ODM** | `mongodb@7.10.1`, `mongoose@9.13.6` | Compatible with MongoDB `7.0` / `8.0`+ Atlas replica sets | `IMPLEMENTED IN APPLICATION` |
| **Target Topology** | `withTransaction()` checks `mongoose.connection.client?.topology?.description?.type === 'Single'` and catches Mongo error code `20` | Production **must** run as a **Replica Set** (`Atlas M10+` or managed RS); standalone fallback does **not** provide ACID multi-document atomicity | `IMPLEMENTED IN APPLICATION` / `SPECIFIED FOR DBA EXECUTION` |
| **Index Build Guard** | `autoIndex: isProduction ? false : process.env.MONGOOSE_AUTO_INDEX !== 'false'` | Production app never runs `createIndexes()` or `syncIndexes()`; explicit DBA index procedure mandatory | `IMPLEMENTED IN APPLICATION` |
| **IP & Timeout Config** | `family: 4`, `serverSelectionTimeoutMS: 15000`, `bufferCommands: false` (`inspect-atlas-readonly.mjs` uses `8000ms` + `secondaryPreferred`) | Requires IPv4 egress routing to all shard hosts on `:27017`; queries fail fast rather than buffering infinitely on outage | `IMPLEMENTED IN APPLICATION` |
| **Connection Pool** | Uses Mongoose/MongoDB Node driver `7.10.1` defaults (`maxPoolSize: 100`, `minPoolSize: 0`, `waitQueueTimeoutMS: 0`) | Cached global singleton (`global.mongoose.conn`) avoids per-request reconnect churn; adjust `?maxPoolSize=50` cleanly in URI per host count if scaling horizontally | `IMPLEMENTED IN APPLICATION` |

---

## 3. Connectivity Readiness & Historical Atlas Evidence (`DEC-02`)

### Historical Diagnostic Evidence (`2026-12-16` — Preserved Unchanged)
- DNS SRV (`_mongodb._tcp.cluster0.8imbnbu.mongodb.net`), TXT (`authSource=admin&replicaSet=atlas-117j5h-shard-0`), and shard A records (`159.41.64.231`, `159.41.79.117`, `159.41.79.85`) resolved.
- TCP handshake `:27017` timed out (`ETIMEDOUT`) across all 3 shard hosts; TLS and SCRAM authentication were not reached.
- **Current Atlas Status:** **`BLOCKED BY NETWORK ACCESS`** | Read-Only Inspection: **`NOT VERIFIED`** | Replica-Set Verification on Prod: **`NOT VERIFIED`**.

### DBA / ICT Connectivity Verification Sequence (`SPECIFIED FOR DBA EXECUTION`)
1. Confirm authorized audit workstation / VPC CIDR is allowlisted in Atlas Network Access and cluster `atlas-117j5h-shard-0` is active (unpaused).
2. Verify DNS SRV, TXT, and A resolution matches current cluster shards.
3. Verify outbound IPv4 TCP `:27017` handshake to every shard primary and secondary host.
4. Verify TLS 1.2+/1.3 certificate validation against Atlas CA.
5. Authenticate with a least-privilege **`read`-only** MongoDB user (`authSource=admin`).
6. Confirm replica-set topology (`hello` / `replSetGetStatus`: active `setName`, `PRIMARY` + healthy `SECONDARY` members) and database selection (`astu_epms`).
7. Execute [scripts/inspect-atlas-readonly.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/scripts/inspect-atlas-readonly.mjs) with `ATLAS_INSPECT_CONFIRMED=true` (zero writes; PII-redacted structure & counts).
8. Validate connection timeout (`serverSelectionTimeoutMS: 15000`) and driver pool behavior under staging health probe (`GET /api/health?detail=full`).

---

## 4. Production Least-Privilege Permission Matrix (`SPECIFIED FOR DBA EXECUTION`)

*Do not provision actual users until authorized. Never include passwords or connection URIs in documentation.*

| Identity Slot | Target DB / Scope | Permitted MongoDB Actions / Roles | Explicitly Prohibited | Current Status |
|---|---|---|---|---|
| **Application Runtime User** | Target app DB (`astu_epms`) | `readWrite` strictly on app DB (`find`, `insert`, `update`, `remove` — note app schemas guard physical deletes via pre-hooks) | `dbAdmin`, `dbOwner`, `userAdmin`, `clusterAdmin`, `createIndex`/`dropIndex`, access to `admin`/`local` or other DBs | `SPECIFIED FOR DBA EXECUTION` |
| **DBA / Index Deployment User** | Target app DB (`astu_epms`) | `dbAdmin` (strictly for pre-approved `createIndex` / `collMod` TTL or index inspection during approved change windows) + `read` on app DB | Permanent embedding in app `.env`; unsupervised `dropDatabase` or unapproved `syncIndexes()` | `SPECIFIED FOR DBA EXECUTION` |
| **Backup & Restore Operator** | Cluster Backup Service / Isolated Restore Target | Atlas Backup Operator / `backup` & `restore` roles on isolated restore target ONLY | Writing or restoring directly over live production `astu_epms` cluster | `BLOCKED BY OWNER AUTHORIZATION` |
| **Authorized Read-Only Reviewer (`DEC-02`)** | Target app DB (`astu_epms`) | Strictly `read` role on app DB (plus `clusterMonitor` / `ping` only if needed for replica-set `hello` verification) | Any write (`insert`, `update`, `delete`), DDL, index changes, or exporting unredacted PII | `BLOCKED BY NETWORK ACCESS` |

---

## 5. Transaction Boundaries & Verification Evidence

### Application `withTransaction()` Boundaries Inspected
- **Employee & Org Integrity:** `applyEmployeeAssignmentChange` ([lib/assignments.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/assignments.js)), `POST /api/new-user` ([app/api/new-user/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/new-user/route.js)), `PATCH /api/admin/teams/[id]` ([app/api/admin/teams/[id]/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/admin/teams/%5Bid%5D/route.js)).
- **Cycle & Goal Operations:** `POST /api/evaluation-cycles/[id]/launch` ([launch/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/launch/route.js)), `POST /api/evaluation-cycles/[id]/transition` ([transition/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-cycles/%5Bid%5D/transition/route.js)), `PUT /api/evaluation-assignments/[id]/goals` ([goals/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluation-assignments/%5Bid%5D/goals/route.js)), `POST /api/evaluations/save-draft` ([save-draft/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/save-draft/route.js)).
- **Core Evaluation Lifecycle ([lib/evaluation/workflowService.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/workflowService.js)):** `executeComponentSubmit`, `executeReviewComponent`, `executeApproveStep`, `executeFinalizeAssignment`, `executeOverrideAssignment`, `executeAcknowledgeAssignment`, `executeSubmitAppeal`, `executeResolveAppeal`.

### Observed Local Test Evidence (`2026-12-19`, Commit `6696093`)
1. **Replica-Set ACID Transaction Suite ([tests/phase04d-replicaset-tx.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-replicaset-tx.test.mjs)) — `1/1` PASS (`VERIFIED IN LOCAL TEST ENVIRONMENT`):**
   - Initiated local MongoDB `8.0` single-node replica set (`--replSet rs0`).
   - Verified mid-transaction fault injection (`Notification.prototype.save` failure during `/finalize`; `AuditLog.prototype.save` failure during `/appeal`) **aborts atomically with zero partial mutations** across `EvaluationAssignment`, `Evaluation`, `EvaluationAppeal`, `AuditLog`, and `Notification`.
   - Verified parallel `/finalize` execution returns `[200, 409]`.
2. **Concurrency, Compare-And-Swap & Standalone Compensation Suite ([tests/phase04d-concurrency-tx.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04d-concurrency-tx.test.mjs)) — `3/3` PASS (`VERIFIED IN LOCAL TEST ENVIRONMENT`):**
   - Verified atomic CAS `409` conflict handling on concurrent `/approve-step`, `/finalize`, `/override` vs `/approve-step`, `/acknowledge`, `/appeal`, `/resolve-appeal`, stale `lockVersion`, and standalone fallback rollback.
   - *Important Distinction:* Standalone compensating rollback leaves zero partial state in simulated standalone failures, **but is NOT equivalent to multi-document ACID isolation on production**. Production requires a multi-node replica set (`NOT VERIFIED` in Atlas).
