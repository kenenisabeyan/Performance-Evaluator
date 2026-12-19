# Risks, Assumptions & Open Decisions Register (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-14`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-04` / `COR-BP-07`)  
**Covers:** `GOV-01`–`GOV-08`, Technical/Security/Operational Risks (`RSK-01`–`RSK-08`), Architectural Assumptions & Preserved Open Decisions (`DEC-02`, `ACT-01`–`04`, `REQ-01`–`18`).  
> **Revision History:** `v1.0` (2026-12-15) initial register -> `v1.1` (2026-12-15) explicitly maps `REQ-18` with `DEC-02` / `ACT-01` (`BLOCKED`) in §4 and aligns open decisions cleanly with the 5-layer prerequisite model ([implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) §1.1, `COR-BP-04`).

---

## 1. Governance & Compliance Requirements (`GOV`)

| ID | Governance Control | Status Label | Source & Owner |
|---|---|---|---|
| `GOV-01` | Strictly preserve 3 auth session roles (`admin`, `team-leader`, `employee`) with server-side delegated unit authorization (`DEC-01`). | `VERIFIED FACT` | Owner Decision (`DEC-01`) |
| `GOV-02` | Enforce `DEC-02` 8-step production data safety gate (`inspect -> count -> status -> redacted sample -> backup -> restore drill -> dry-run -> owner approval`) prior to any backfill. | `BLOCKED` | Owner Decision (`DEC-02`) |
| `GOV-03` | Zero invented ASTU HR policies (`weights`, `bands`, `chains`, `appeals`, `classifications`, `student_eval`); unconfirmed toggles stay locked (`422`). | `VERIFIED FACT` (Enforcement) / `ASTU HR CONFIRMATION REQUIRED` (Policy Inputs) | `DEC-07`, `DEC-08`, `DEC-09` |
| `GOV-04` | Strict phase-gate discipline: Phases 01–04D are `APPROVED — CLOSED`, and **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (`2026-12-19`, Verdict `A`, commit `6696093`). Production deployment remains `NOT AUTHORIZED`. | `VERIFIED FACT` | Owner Decisions (`2026-12-15`–`2026-12-19`) |
| `GOV-05` | Production database integrity: `autoIndex: false` in runtime; controlled maintenance index script required post-`DEC-02`. | `VERIFIED FACT` (`autoIndex: false`) / `NOT AUTHORIZED` (Sync) | `F-02`, `lib/mongodb.js` |
| `GOV-06` | Evidence privacy & storage compliance (`DEC-04`): zero public URLs for evaluation attachments; private object storage required prior to multi-instance deployment. | `OWNER APPROVAL REQUIRED` (`ACT-02`) / `INFRASTRUCTURE DEPENDENCY` | `DEC-04`, Phase 03D Condition |
| `GOV-07` | Record retention, statutory archiving (`REQ-16`), and official transcript/legal review (`REQ-14`) require institutional HR/Legal directive before claiming compliance. | `ASTU HR CONFIRMATION REQUIRED` | `REQ-14`, `REQ-16` |
| `GOV-08` | Legacy coexistence discipline: zero premature retirement of legacy forms until Phase 04D E2E confirms zero UI callers (`COR-11`). | `VERIFIED FACT` | `COR-11` |

---

## 2. System Risk Register

| Risk ID | Risk Description | Category | Severity | Current Status / Trigger | Mitigation & Owner |
|---|---|---|---|---|---|
| `RSK-01` | **Production MongoDB Atlas Uninspected (`DEC-02`) & Backup Restoration Unverified (`ACT-01`):** Unknown legacy `evaluations`/`tasks` schema anomalies or duplicate v1 keys could block deployment or migration if uninspected. | Data Integrity / Availability | **Critical** | `BLOCKED` (`27017` `ETIMEDOUT`) | Complete Atlas allowlisting, run read-only inspection (`inspect-only`), execute verified restore drill into staging before Phase 04E or index sync. **Owner:** Ops / DBA + Owner. |
| `RSK-02` | **Ephemeral Local Disk Uploads on Container Restart (`FR-EMP-06`, `DEC-04`):** `lib/upload.js` writes avatars to `public/uploads/profiles`; horizontal scaling or container redeploys wipe local disk files. | Infrastructure / Reliability | **High** | `INFRASTRUCTURE DEPENDENCY` (`VERIFIED FACT` in Phase 03D) | Provision private S3-compatible bucket (`ACT-02`), wire `ObjectStorageAdapter` for both Phase 04D evidence & existing avatars. **Owner:** ASTU ICT / DevOps. |
| `RSK-03` | **Pending ASTU HR Institutional Policy Inputs (`REQ-01`–`REQ-17`):** System cannot enforce ASTU's official templates, bands, approval tiers, or appeal rules until HR delivers signed policy specifications. | Institutional / Business | **High** | `ASTU HR CONFIRMATION REQUIRED` | Present configurable template/cycle workspace to ASTU HR committee to ratify weights, scales, bands, approval tiers, and calendar. **Owner:** ASTU HR & Academic Affairs. |
| `RSK-04` | **Workflow Incomplete Without Phase 04D (`FR-EVL-08`–`11`, `FR-EVD`):** Employees and supervisors can draft goals/evaluations cleanly, but cannot formally submit, upload evidence, approve steps, or finalize v2 cycles yet. | Functional Completeness | **High** | `NOT AUTHORIZED — ON HOLD` | Complete `ACT-02`, grant formal Gate 2 approval for Phase 04D implementation. **Owner:** Project Owner. |
| `RSK-05` | **Legacy Broken Reports & Audit Filter Gap (`app/admin/reports`, `peer-and-self-report`, `audit-logs L32`):** Legacy report placeholders (`alert`, `fetch('')`) remain reachable in pre-04E navigation and `audit-logs` `GET` whitelist blocks Phase 04 entity filtering (`400`). | Usability / Observability | **Medium** | `VERIFIED FACT` | Patch `audit-logs` whitelist in Phase 04D; replace/retire broken report routes cleanly in Phase 04E. **Owner:** Engineering (scoped Phase 04D/04E). |
| `RSK-06` | **Unverified Multi-Instance Rate Limiting, Login Brute-Force & HTTP Security Headers:** In-memory `rateLimit.js` resets per process; `/auth/[...nextauth]` login lacks rate limiting; `next.config.mjs` lacks CSP/HSTS/X-Frame-Options. | Security | **Medium** | `TECHNICAL RECOMMENDATION` | Deploy Redis-backed rate limiter (covering login) + security headers before public campus exposure. **Owner:** Security / Engineering. |
| `RSK-07` | **Amharic/Ethiopic PDF & Localization Readiness (`DEC-05`, `COR-14`):** Legacy client `jsPDF` corrupts Ge'ez glyphs; `<html lang="en">` only; forgot-password is a non-functional stub (`app/auth/forgot-password`). | Localization / UX | **Medium** | `NOT IMPLEMENTED` | Implement `pdfkit` + Noto Sans Ethiopic in Phase 04E (`ACT-03`); confirm multilingual UI & password reset strategy (`INT-02`). **Owner:** HR / ICT / Engineering. |
| `RSK-08` | **MongoDB Transaction Behavior Tested Only on Standalone Local `mongod.exe`:** Local tests verify `withTransaction` fallback (`topologyType: 'Single'`), not multi-node Atlas replica-set abort rollback under network failure. | Data Integrity | **Medium** | `TECHNICAL RECOMMENDATION` | Execute replica-set transaction rollback abort test on a staging MongoDB replica set prior to production go-live. **Owner:** QA / DevOps. |

---

## 3. Explicit System Assumptions (`TECHNICAL RECOMMENDATION` / Pending Validation)

1. Production MongoDB Atlas deploys as a **Replica Set** supporting multi-document ACID transactions (`withTransaction`).
2. ASTU production hosting runs **Node.js LTS (`>= 20`)** over HTTPS behind a TLS-terminating reverse proxy/WAF.
3. Peak campus evaluation usage will be scoped alongside ASTU ICT once active faculty/administrative headcounts are confirmed (`NFR-PRF-04`).
4. Authoritative decisions `DEC-01`–`DEC-09` and `REQ-01`–`REQ-18` in [phase04a_owner_decision_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_owner_decision_register.md) remain **unchanged and binding** until formally amended by Owner / ASTU HR.

---

## 4. Consolidated Open Decisions Summary (Aligned With 5-Layer Model)

- **Layer 4 Blocked Production DB Gate (`1`):** `DEC-02` / `REQ-18` / `ACT-01` — Production MongoDB Atlas read-only inspection (`evaluations`, `tasks`), legacy record disposition, verified backup restoration drill into an isolated cluster, and production database/index authorization remain strictly **`BLOCKED` & `NOT AUTHORIZED`**.
- **Layer 1 & 5 Owner Approval Gates (`2`):** **Gate 2** (Isolated `Phase 04D` dev authorization + `ACT-02` storage contract choice) and **Gate 3 / Layer 5** (`Phase 04E` + `ACT-03` `pdfkit`/Noto dependencies + Production Go-Live sign-off). *Note: Clarifying isolated dev readiness never authorizes Phase 04D or weakens `NOT AUTHORIZED — ON HOLD` status.*
- **Layer 2 ASTU HR / ICT Policy Sign-Offs Pending (`17`):** `REQ-01` through `REQ-17` (taxonomy, calendar, weights, rubric/bands, criteria, student eval `DEC-08`, approval chain, peer min threshold, release timing, evidence MIME/quotas, appeals `DEC-09`, transfer/leave cutoff, probation rules, official PDF specimen, SMTP/reminders `INT-02`, data retention, group stats cutoff `REQ-17`).
- **Layer 3 Infrastructure Prerequisites (`ACT-02`, `NFR-SEC-06`, `INT-02`):** Private object storage + AV scanner, Redis distributed rate-limiting store, and ASTU ICT SMTP credentials prior to multi-instance/production deployment.
