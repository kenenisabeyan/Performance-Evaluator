# ASTU-EPMS — Owner Authorization Package for Isolated Staging Execution

**Document ID:** `ASTU-EPMS-WS04S-OWNER-AUTH`  
**Date Prepared:** 2026-12-23  
**Authorization Status:** **`PREPARED — NOT YET SUBMITTED / NOT AUTHORIZED`**  
**Application Baseline:** Branch `main` — Code Commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`) | Docs `HEAD` `31bda37`  
**Related Blockers Covered:** `SBR-A1`, `SBR-A2` (unblocks prerequisite authorization for `SBR-B1`–`SBR-B9`, `SBR-C1`–`SBR-C4`, and Track E `SBR-E1`–`SBR-E5` triage)

---

## 1. Purpose of Authorization Request

Workstream 04 concluded `C — BLOCKED — INFRASTRUCTURE OR AUTHORIZATION NOT READY` because no isolated staging infrastructure exists and no written Owner authorization permits staging provisioning or deployment. Workstream 04R organized all `25` blockers into Tracks A–E (`SBR-A1`–`SBR-E5`).

This document requests formal written **Project Owner (`SH-08`) decision** on whether to:
1. Authorize **isolated staging infrastructure provisioning and deployment verification** (Workstream 04 Stages B–F) using **synthetic-only data**; and
2. Confirm named institutional leads for Campus ICT (`Track B`), DBA (`Track C`), Application Engineering (`Track E`), and Security Operations before execution begins.

*(No official ASTU letterhead, signature, or date is assumed or fabricated below.)*

---

## 2. Explicit Scope, Exclusions & Boundaries of Requested Authorization

### A. Explicitly Requested Permissions
1. **Isolated Staging Environment Provisioning (`SBR-A1`, `SBR-B1`–`SBR-B9`):** Permit Campus ICT (`SH-07`) to provision a dedicated, network-isolated staging Node.js `>=20` runtime host, HTTPS/TLS reverse proxy (`X-Forwarded-For` overwrite matching `TRUST_PROXY=true`), private staging S3-compatible bucket, persistent profile-photo storage (shared POSIX mount or approved `SBR-E1` disposition), ClamAV/HTTP AV scanner, Upstash-compatible Redis HTTP REST (`REDIS_STRICT_MODE=true`), staging SMTP relay, `HEALTH_CHECK_TOKEN` monitoring, and staging-only secrets vault (`.env.staging`).
2. **Isolated Staging Database Operations (`SBR-C1`–`SBR-C4`):** Permit DBA (`SH-07`) to provision a dedicated non-production MongoDB `7.0/8.0+` Multi-Node Replica Set with least-privilege runtime (`readWrite`) and DBA accounts, verify replica-set topology, inspect existing staging `coll.indexes()` against the `69` schema-declared indexes, deploy missing unique/partial/TTL indexes additively (**prohibiting blind `syncIndexes()`**), and verify backup/restore (`IAT-03`).
3. **Synthetic-Only Test Data (`SBR-A1`, `SBR-A2`):** Restrict staging strictly to synthetic non-PII users, synthetic organizational units, synthetic evidence attachments, and test email recipients cleanly separated from production identities.
4. **Authorized Workstream 04 Execution (Stages B–F):** Upon verification of Track B, Track C, and Track E prerequisites, permit re-running staging deployment, `IAT-01`–`IAT-10`, end-to-end integration tests, security verification, and operational monitoring checks on staging.
5. **Engineering Triage Authorization (`SBR-E1`–`SBR-E5`):** Request Owner disposition on `WS04-003` (`lib/upload.js` shared mount vs. scoped S3 PR), `WS04-004` (`/register` and `/change-password` in-memory rate limit acceptance vs. scoped Redis PR), and `WS04-005` (`validateAndParseS3Endpoint` `%` guard).

### B. Non-Negotiable Exclusions & Prohibitions
- **NO Production MongoDB Atlas Access (`DEC-02` / `SBR-C5`):** Production Atlas remains `BLOCKED` and untouched. Zero staging workloads, migrations, backfills, index changes, or test scripts may connect to production Atlas.
- **NO Production Employee Records or Real PII:** Real staff records, credentials, or production backups/exports MUST NOT be loaded into staging.
- **NO Production Deployment:** This authorization grants zero permission for production DNS cutover, production secrets, or Campus go-live.
- **NO Institutional Pilot Authorization (`G-13`):** Student evaluation (`DEC-08`) remains `LOCKED DISABLED`; real ASTU HR appraisals remain prohibited (`REQ-01`–`REQ-17` remain `PENDING INSTITUTIONAL RESPONSE`). Any synthetic cycle in staging must be explicitly labeled synthetic.
- **NO Modification of Closed Phase 04D/04E Scope Without Explicit PR Approval:** Closed application baseline `6696093` remains frozen unless a separate maintenance change is approved under Track E.

---

## 3. Ownership, Security, Escalation & Rollback Responsibilities

| Responsibility Area | Designated Office | Confirmed Named Individual | Accountability & Operational Boundary |
|---|---|---|---|
| **Staging Authorization & Scope Control** | Project Owner (`SH-08`) | `UNASSIGNED` | Approves/rejects staging scope, synthetic data boundaries, Track E PR changes, and staging exit review. |
| **Staging Host, Proxy, Storage, AV, Redis, SMTP & Secrets** | Campus ICT / SecOps (`SH-07`) | `UNASSIGNED` | Owns isolated VPC/host, TLS/headers, `.env.staging`, S3 ACLs, AV daemon, Redis REST fail-closed mode, and synthetic-only SMTP routing. |
| **Staging Replica Set, Indexes & Backup/Restore** | Database Administration (`SH-07`) | `UNASSIGNED` | Owns staging RS provisioning, least-privilege roles, additive index deployment, and restore parity (`IAT-03`); strictly barred from prod Atlas unless separate `DEC-02` authorization issues. |
| **Application Baseline & Defect Triage** | Application Engineering (`SH-08`) | `UNASSIGNED` | Supports staging preflight, build/audit verification, integration retesting, and Owner-approved remediation for `WS04-003`–`WS04-007`. |
| **Incident Escalation & Staging Rollback** | ICT Ops + Project Owner (`SH-07` / `SH-08`) | `UNASSIGNED` | On credential leak, unexpected egress toward prod Atlas, AV failure, or uncontained staging error: immediately halt staging Node runtime, revoke staging secrets, preserve audit/server logs without leaking PII, and escalate to Project Owner (`SH-08`) and ICT Lead (`SH-07`). |

---

## 4. Formal Project Owner Decision Form (`DO NOT PRE-FILL`)

**Decision State:** `[ ] PENDING OWNER REVIEW` *(Current State)*

**Select One Decision:**
- `[ ] APPROVED` — Authorize isolated staging infrastructure provisioning and synthetic-only staging execution under Section 2 & 3 boundaries, subject to confirmed named leads below.
- `[ ] APPROVED WITH AMENDMENTS` — Authorize subject strictly to the written amendments recorded below.
- `[ ] REJECTED / DEFERRED` — Hold staging infrastructure provisioning and execution.

**Written Owner Amendments / Conditions (if any):**
> *(Leave blank until completed by Project Owner)*

**Track E Triage Directives (Required if Approving Staging):**
- `WS04-003` (`SBR-E1` — Profile Image Persistence): `[ ] ICT Shared POSIX Mount` / `[ ] Authorize Scoped S3 Code PR` / `[ ] Deferred`
- `WS04-004` (`SBR-E2` — `/register` & `/change-password` Rate Limit): `[ ] Accept In-Memory for Staging` / `[ ] Authorize Scoped Redis PR`
- `WS04-005` (`SBR-E3` — S3 Endpoint `%` Catch): `[ ] Validate in Preflight Only` / `[ ] Include in Scoped Maintenance PR`

**Confirmed Named Leads (Populate Only After Actual Written Confirmation; Keep `UNASSIGNED` Otherwise):**
- Project Owner (`SH-08`): `UNASSIGNED` | Target Date: `NOT AGREED`
- Campus ICT Lead (`SH-07`): `UNASSIGNED` | Target Date: `NOT AGREED`
- Database Administrator (`SH-07`): `UNASSIGNED` | Target Date: `NOT AGREED`
- Information Security / SecOps Lead (`SH-07` / `SH-08`): `UNASSIGNED` | Target Date: `NOT AGREED`
- Application Engineering Lead (`SH-08`): `UNASSIGNED` | Target Date: `NOT AGREED`

**Owner Sign-Off Record:**
- Project Owner Name & Office: `UNASSIGNED`
- Decision Status: `NOT SUBMITTED / NOT SIGNED`
- Formal Approval Date: `NOT AGREED`
- Owner Signature / Verification Reference: `UNASSIGNED`
