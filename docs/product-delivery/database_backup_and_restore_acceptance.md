# ASTU-EPMS — Database Backup & Restore Acceptance Standard

**Document ID:** `ASTU-EPMS-WS02-BACKUP`  
**Version:** `v1.0`  
**Date:** 2026-12-19  
**Baseline Status:** **`NOT VERIFIED`** | Historical diagnostic preserved in [dec02_atlas_diagnostic_and_recovery_runbook.md](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md)

---

## 1. Backup Governance, Security & Policy Matrix

| Control Area | Specified Operational Requirement | Institutional Approval Status | Current Verification |
|---|---|---|---|
| **Backup Ownership** | Unassigned — Database Administrator (`SH-07`) executes & monitors backups; Project Owner (`SH-08`) + ICT Lead audit compliance. | Governance slot defined (Personnel unassigned) | `SPECIFIED FOR DBA EXECUTION` |
| **Backup Frequency** | **Proposed:** Automated daily full snapshots + continuous oplog/PITR capture (`<= 15m` oplog window) on Atlas M10+ / managed RS, plus mandatory pre-maintenance manual snapshot before index/schema changes. | **Awaiting Owner, ASTU ICT & Legal Approval (`REQ-16`)** | `BLOCKED BY OWNER AUTHORIZATION` |
| **Retention Duration** | **Proposed:** Minimum `30` days daily PITR snapshots + archival retention aligned to institutional/statutory records directive (`REQ-16`). *(Zero hardcoded statutory timeframe claimed without Legal/HR sign-off.)* | **Awaiting Owner & ASTU HR/Legal Approval (`REQ-16`)** | `BLOCKED BY OWNER AUTHORIZATION` |
| **RPO Target (Proposed)** | **Proposed RPO:** `<= 15 minutes` (continuous PITR oplog) or `<= 24 hours` (daily snapshot fallback if PITR unprovisioned). | **Awaiting Owner + ICT Approval** | `NOT VERIFIED` |
| **RTO Target (Proposed)** | **Proposed RTO:** `<= 4 hours` (isolated restoration + parity verification + app cutover readiness). | **Awaiting Owner + ICT Approval** | `NOT VERIFIED` |
| **Encryption & Access** | AES-256 volume/snapshot encryption at rest + TLS 1.2+ in transit. Access strictly limited to `Backup & Restore Operator` (`SH-07`) with MFA; zero read/download by unprivileged app users or developers. | Mandatory Security Requirement | `SPECIFIED FOR DBA EXECUTION` |

---

## 2. Isolated Backup Restoration Verification Procedure (`IAT-03` / `G-05`)

**Non-Negotiable Rule:** A snapshot or `mongodump` archive is **`NOT VERIFIED`** merely by existing. Every restoration test MUST execute strictly against an **isolated restore target** — never overwriting production.

1. **Snapshot Selection & Integrity Check:** Record Atlas Snapshot ID (or `mongodump --oplog` archive filename + `sha256sum` hash), exact UTC capture timestamp, and source cluster identifier.
2. **Isolated Target Provisioning:** Provision an isolated restore cluster/instance (`astu_epms_restore_test`) configured as a Replica Set (`replSet`) with encrypted storage and private network isolation.
3. **Restore Execution:** Restore snapshot via Atlas Cloud Backup Restore API or `mongorestore --oplogReplay` into the isolated target; record start time, end time, and total elapsed duration vs proposed RTO.
4. **PII-Safe Internal Consistency Verification:**
   Run read-only aggregate sanity checks inside the isolated restore instance **without printing names, emails, phone numbers, or tokens**:
   - **Collection Count Parity:** Verify `countDocuments()` matches source snapshot metadata for `users`, `departments`, `teams`, `tasks`, `evaluations`, `employmentassignments`, `evaluationtemplates`, `evaluationcycles`, `evaluationassignments`, `evaluationevidences`, `evaluationappeals`, `notifications`, `passwordresettokens`, and `auditlogs`.
   - **Referential Integrity Counts (No PII):** Run aggregate checks verifying orphan counts are `0` (e.g., `EmploymentAssignment.employee` missing in `users`, `EvaluationAssignment.cycle` missing in `evaluationcycles`, `Evaluation.evaluationAssignment` missing in `evaluationassignments`), active `EmploymentAssignment` uniqueness (`isCurrent: true` count `<= 1` per employee), and legacy isolation counts (`evaluations` `{ schemaVersion: { $ne: 2 } }` vs `{ schemaVersion: 2 }`).
   - **Index Parity:** Capture `db.<coll>.getIndexes()` and confirm all required unique, partial, and `PasswordResetToken` TTL (`expireAfterSeconds: 0`) indexes exist cleanly.
5. **Application Read-Only Smoke Test:** Connect a local/staging build (with external SMTP disabled `ENABLE_EMAIL_DELIVERY=false`) to the restored target and verify `GET /api/health?detail=full` (`pingOk: true`, `replicaSet: true`), synthetic test login (`bcrypt`), and read-only dashboard queries succeed.
6. **Evidence & Acceptance Record:** Archive redacted parity table, duration vs RTO, restore operator role confirmation, and Owner sign-off before proposing Gate `G-05` / `DEC-02` closure.
