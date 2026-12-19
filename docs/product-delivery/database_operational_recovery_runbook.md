# ASTU-EPMS — Database Operational Recovery Runbook

**Document ID:** `ASTU-EPMS-WS02-RUNBOOK`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Escalation Roles (No Invented Contacts):** `Unassigned — Database Administrator (SH-07)`, `Unassigned — Infrastructure & Network Lead (SH-07)`, `Unassigned — Application Engineering Lead (SH-08)`, `Unassigned — Information Security Officer (SH-07/SH-08)`, `Unassigned — Project Owner (SH-08)`.

---

## Operational Failure & Recovery Playbooks

### 1. Database Connectivity Failure (`ETIMEDOUT` / `MongoServerSelectionError`)
- **Detection:** `GET /api/health` returns HTTP `503` (`{ status: 'degraded' }`); app logs show `MongoServerSelectionError` after `15000ms` (`lib/mongodb.js`).
- **Immediate Triage:** Verify cluster active state in Atlas Console; confirm network firewall allows outbound IPv4 TCP `:27017`; verify IP allowlist matches app egress IP; verify DNS SRV/A resolution (`_mongodb._tcp.<cluster>`). Note `lib/mongodb.js` uses `family: 4` (IPv4 only).
- **Escalation:** Infrastructure & Network Lead + DBA (`SH-07`).

### 2. Replica-Set Degradation (Loss of Redundancy / Secondary Down)
- **Detection:** Atlas monitoring alert or `rs.status()` shows `< 3` healthy voting members or replication lag rising.
- **Action:** Maintain `PRIMARY` write quorum; inspect oplog window sufficiency (`>= 24h`); avoid long-running bulk queries during recovery; restore/resync degraded secondary cleanly.
- **Escalation:** DBA (`SH-07`).

### 3. Primary Election / Transient Failover
- **Detection:** Brief (`5s–15s`) write retry or `NotWritablePrimary` error during rolling maintenance or failover.
- **Action:** MongoDB driver `7.10.1` retries single-write operations cleanly (`retryWrites=true`); verify `GET /api/health?detail=full` returns `pingOk: true, replicaSet: true` post-election; inspect mid-flight `AuditLog` / assignment state for any client-timed-out HTTP `500` requests (ACID transaction aborts prevent partial multi-doc corruption).
- **Escalation:** DBA (`SH-07`) + Application Engineering (`SH-08`).

### 4. Connection Pool Exhaustion
- **Detection:** High thread latency or driver wait queue growth under heavy concurrency (default `maxPoolSize: 100` per Node worker).
- **Action:** Check long-running queries (`db.currentOp()`), confirm missing indexes (`IXSCAN` vs `COLLSCAN` on hot collections), cap `maxPoolSize` cleanly via URI query param balanced against Atlas tier connection limits (`app_replicas * maxPoolSize < tier_max_conns`), and restart wedged workers safely.
- **Escalation:** DBA (`SH-07`) + Application Engineering (`SH-08`).

### 5. Transaction Failure (`TransientTransactionError` / Abort)
- **Detection:** Multi-document mutation (`/launch`, `/submit`, `/approve-step`, `/finalize`, `/appeal`, `/resolve-appeal`, `/new-user`, transfer) fails and aborts cleanly via `withTransaction()`.
- **Action:** Confirm replica-set status (`topologyType !== 'Single'`); check logs for validation vs write-conflict vs lock timeout errors; confirm **zero** partial writes occurred in target collections; instruct caller/UI to refresh (`lockVersion`) and retry cleanly.
- **Escalation:** Application Engineering + DBA.

### 6. Index Deployment Failure
- **Detection:** Rolling/manual `createIndex()` aborts (`IndexOptionsConflict`, `DuplicateKeyError E11000`, or resource pressure).
- **Action:** Capture exact failing collection & index spec; **do NOT retry blindly or run `syncIndexes()`**; run PII-redacted aggregation against staging/restored clone to diagnose conflicting index options or dirty duplicate rows; resolve via Owner-approved data remediation plan before retrying.
- **Escalation:** DBA + Project Owner (`SH-08`).

### 7. Duplicate-Key Incidents (`E11000` -> HTTP `409 Conflict`)
- **Detection:** Users report `409 Duplicate resource conflict` on onboarding, cycle enrollment, template creation, or submission.
- **Action:** Confirm whether legitimate concurrency race (`CAS` / partial unique index working as designed!) or pre-existing dirty data (`EmploymentAssignment` with two `isCurrent: true` rows, duplicate `User.email`/`employeeId`); never drop unique constraints to bypass errors—fix upstream duplicate state under Owner oversight.
- **Escalation:** Application Engineering + DBA + Owner (`SH-08`).

### 8. Backup Failure
- **Detection:** Missed daily snapshot alert, `mongodump` non-zero exit, or insufficient oplog retention window.
- **Action:** Freeze non-emergency schema/maintenance operations immediately (`G-05` rule); diagnose Atlas snapshot/storage quota or network interruption; trigger verified manual on-demand backup cleanly before resuming changes.
- **Escalation:** DBA (`SH-07`) + Project Owner (`SH-08`).

### 9. Backup Restoration Execution
- **Detection:** Catastrophic accidental deletion, logical corruption, or scheduled `DEC-02` verification drill.
- **Action:** Always restore into an **isolated target first** per [database_backup_and_restore_acceptance.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/database_backup_and_restore_acceptance.md); obtain explicit Owner authorization before redirecting production traffic or performing cluster cutover.
- **Escalation:** DBA (`SH-07`) + Project Owner (`SH-08`).

### 10. Post-Recovery Verification
- **Checklist Before Re-Opening Traffic:**
  1. Collection counts and orphaned-reference aggregates clean.
  2. All `62` expected schema indexes (including partial uniques & `PasswordResetToken` `expiresAt` TTL) confirmed present in `getIndexes()`.
  3. `GET /api/health?detail=full` confirms `{ pingOk: true, state: 'connected', replicaSet: true }`.
  4. Legacy isolation check (`evaluations` `{ schemaVersion: { $ne: 2 } }`) confirmed intact.
  5. SecOps & Project Owner issue formal resumption sign-off.
