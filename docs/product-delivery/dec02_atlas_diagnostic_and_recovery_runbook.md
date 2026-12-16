# DEC-02 / REQ-18 — MongoDB Atlas Read-Only Diagnostic & Recovery Runbook (ASTU-EPMS)

**Date:** 2026-12-16  
**Decision Status:** **`BLOCKED — READ-ONLY DATABASE INSPECTION NOT PERFORMED`**  
**Execution Guardrail:** Zero writes, zero migrations, zero index syncs, zero secrets logged.

---

## 1. Live Read-Only Connectivity Diagnostic (`2026-12-16`)

Executed a strictly non-destructive DNS (`SRV`, `A`, `TXT`) and raw TCP socket probe against the configured Atlas target host (credentials verified present in `.env.local` without printing values or connection strings):

| Probe Layer | Target | Observed Result | Interpretation |
|---|---|---|---|
| **URI & Driver Format** | `mongodb+srv` (`cluster0.8imbnbu.mongodb.net`) | Present (`credentialsPresent: true`, Mongoose `8.17.2` / `mongodb` `6.18.0`) | Config format valid |
| **DNS SRV Resolution** | `_mongodb._tcp.cluster0.8imbnbu.mongodb.net` | **PASS** — Resolved 3 shard hosts on port `27017`: `ac-actrmiu-shard-00-00.8imbnbu.mongodb.net`, `ac-actrmiu-shard-00-01.8imbnbu.mongodb.net`, `ac-actrmiu-shard-00-02.8imbnbu.mongodb.net` | Public DNS healthy |
| **DNS A Resolution** | All 3 shard hostnames | **PASS** — Resolved to `159.41.64.231`, `159.41.79.117`, `159.41.79.85` | Host IPs reachable via DNS |
| **DNS TXT Resolution** | `cluster0.8imbnbu.mongodb.net` | **PASS** — `authSource=admin&replicaSet=atlas-117j5h-shard-0` | Replica-set options valid |
| **TCP Handshake (`:27017`)** | All 3 shard IPs (`4000ms` timeout) | **FAIL (`ETIMEDOUT`)** across all 3 shard hosts | Outbound TCP `27017` blocked by host/campus firewall, Atlas IP Access List, or paused cluster state |
| **TLS & Authentication** | TLS `servername` + SCRAM auth | **NOT REACHED** (blocked behind TCP timeout) | Cannot test until TCP `27017` succeeds |

---

## 2. Exact Action Required From Authorized ASTU ICT / DBA Team (`ACT-01`)

To unblock `DEC-02` without guessing or modifying production data:
1. **Network / Firewall:** Permit outbound TCP/TLS traffic on port `27017` from the authorized audit workstation / VPC to `*.8imbnbu.mongodb.net` (`159.41.64.231`, `159.41.79.117`, `159.41.79.85`).
2. **Atlas Cluster & IP Allowlist:** Confirm Atlas cluster `cluster0` (`atlas-117j5h-shard-0`) is **Active** (not paused) and add the authorized audit egress IP cleanly in Atlas Network Access.
3. **Read-Only Audit Role:** Confirm a least-privilege MongoDB user with strictly `read` role on the target database is available for initial inspection.
4. **Authorized Inspection Execution:** Once (1)–(3) are confirmed, run the read-only probe:
   ```bash
   ATLAS_INSPECT_CONFIRMED=true node --import ./tests/register-alias.mjs scripts/inspect-atlas-readonly.mjs
   ```

---

## 3. Verified Backup & Restoration Readiness Procedure (`Part 4.2`)

A backup snapshot is **NOT** considered verified until an isolated restoration drill passes every step below:

1. **Record Backup Metadata:** Record Atlas automated snapshot ID / `mongodump` archive checksum (`sha256`), exact timestamp (UTC), and source cluster name.
2. **Provision Isolated Restore Target:** Create a separate temporary restore target (isolated Atlas staging cluster or dedicated local/staging MongoDB replica-set instance) — **never restore onto live production**.
3. **Execute Restoration:** Restore the snapshot via Atlas Restore API or `mongorestore --nsInclude="<db>.*"`.
4. **Count & Collection Parity Check:** Compare collection names and exact `countDocuments()` across `users`, `departments`, `teams`, `tasks`, `evaluations`, `employmentassignments`, and `auditlogs` between source metadata and restored instance.
5. **Index Verification:** Verify existing unique and query indexes (`db.<collection>.getIndexes()`) exist cleanly on the restored instance.
6. **Application-Level Integrity Check:** Point a read-only local verification instance to the restored target and verify login (`bcrypt` / `tokenVersion`), directory queries, and legacy `{ schemaVersion: { $ne: 2 } }` queries work without errors.
7. **Evidence & Sign-Off:** Attach restored counts, checksum/snapshot ID, restore duration, DBA name, and Owner sign-off before proposing `DEC-02` closure.

---

## 4. Production Read-Only Inspection & Migration Gate Rules

- During read-only inspection (`scripts/inspect-atlas-readonly.mjs`), **zero** updates, backfills, `schemaVersion` edits, or `syncIndexes()` calls are permitted.
- Production `schemaVersion` backfill or Phase 04 `syncIndexes()` deployment requires: (a) completed Section 1–3 steps above, (b) written schema reconciliation against actual `evaluations` and `tasks` distributions, (c) dry-run + rollback script verification on the restored snapshot, and (d) explicit Owner authorization (`DEC-02` Closure Gate).
