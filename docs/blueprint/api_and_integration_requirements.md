# API Architecture & External Integration Requirements (ASTU-EPMS)

**Document ID:** `ASTU-EPMS-BP-09`  
**Covers:** Part 3.10 Integrations (`INT-01`–`INT-06`), Existing Verified API Inventory, Phase 04D/04E Target Contracts & Interface Conventions.

---

## 1. Existing API Estate Summary (`VERIFIED FACT`)

Detailed per-route security audit is documented authoritatively in [phase04b_security_route_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04b_security_route_matrix.md) and [phase04a_api_design.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_api_design.md). Across the `41` Next.js App Router `route.js` handlers in `app/api/`:
- **Phase 01–03 Implemented & Verified (`25` routes):** `/api/auth/**`, `/api/new-user`, `/api/profile`, `/api/users/**`, `/api/admin/**`, `/api/departments`, `/api/employee/**`, `/api/team/**`, `/api/tasks`, `/api/roles/**`, `/api/uploads/profiles/[filename]`.
  - *Observed Gaps:* `app/api/admin/reports/route.js` (`performance` stub returning login count message); `app/api/admin/audit-logs/route.js` (`L32` `targetEntity` filter omits the 4 new Phase 04 entities).
- **Phase 04B Implemented & Hardened (`12` evaluation/legacy routes):**
  - `/api/evaluation-templates/**` (`GET`, `POST`, `PATCH`, `publish`, `clone`)
  - `/api/evaluation-cycles/**` (`GET`, `POST`, `PATCH`, `launch` w/ `dryRun`, `transition`)
  - `/api/evaluation-assignments/**` (`GET` all 10 enum `status` values, `POST`, `GET /[id]`, `PUT /[id]/goals`)
  - `/api/evaluations/save-draft`, `/api/evaluations/legacy`, `/api/evaluations`, `/api/evaluations/[id]/approve`, `/api/self-evaluation/submit`, `/api/peer-evaluation/submit`, `/api/reports/generate-pdf` (returns `501` for `format: 'pdf'`)
- **Phase 04D / 04E Target Routes (`NOT IMPLEMENTED` / `NOT AUTHORIZED`):**
  - Execution & Review (Phase 04D): `POST /api/evaluations/submit`, `POST /api/evaluation-assignments/[id]/approve-step`, `/override`, `/acknowledge`, `/appeal`, `/resolve-appeal`, `POST/GET/DELETE /api/evaluation-evidence/**`, `/api/notifications/**`.
  - Analytics, Exports & Health (Phase 04E / Ops): `GET /api/reports/evaluations/summary`, `/employee/[id]`, `/export` (`PDF`/`CSV`), `GET /api/health`.

---

## 2. Standard API Design & Contract Rules

| Rule ID | Standard | Status | Verification Criteria |
|---|---|---|---|
| `API-01` | Consistent Pagination Envelope: `{ items, pagination: { page, limit, total, totalPages, hasNextPage } }`, clamping `limit` strictly `[1, 100]` (`parsePaginationParams`). | `VERIFIED FACT` (Phase 04B) | Requests with `limit=500` clamp cleanly to `100`. |
| `API-02` | Standard Error Envelope: `{ error: String, details?: String[] \| Object }` returning semantic codes (`400` bad ID/JSON, `401` unauth/revoked, `403` scope/SoD, `404` missing, `409` duplicate/`lockVersion`/`VersionError`/locked, `422` domain validation, `501` unimplemented format, `500` opaque generic). | `VERIFIED FACT` | Zero stack traces or DB internals leaked in HTTP bodies. |
| `API-03` | Mutation Idempotency & Optimistic Concurrency: All state-changing mutations (`PATCH`, `publish`, `launch`, `transition`, `PUT /goals`, `save-draft`) check integer `lockVersion` & schema `optimisticConcurrency: true`. | `VERIFIED FACT` | Stale concurrent calls receive HTTP `409`. |
| `API-04` | Correlation & Audit Propagation: `getCorrelationId(request)` extracts `x-request-id` / `x-correlation-id` or generates UUID; mutations persist `AuditLog` entries inside `withTransaction`. | `VERIFIED FACT` | Every mutation produces queryable `AuditLog` with non-empty `correlationId`. |

---

## 3. Proposed External University Integrations (`INT-01`–`INT-06`)

> **Important Disclosure:** None of the institutional external systems below have verified campus endpoints, credentials, or service SLAs in this repository. All six are **strictly marked proposed (`NOT IMPLEMENTED`)** until verified with ASTU ICT Directorate and ASTU HR.

| ID | External System & Protocol | Purpose | Priority | Status Label | Dependencies & Preconditions | Verification Method | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| `INT-01` | **ASTU Institutional SSO / Identity Provider** (`OIDC` / `SAML 2.0` via NextAuth additional provider) | Enable single sign-on using official `@astu.edu.et` credentials alongside verified local Credentials fallback. | `P2` | `NOT IMPLEMENTED` / `TECHNICAL RECOMMENDATION` / `INFRASTRUCTURE DEPENDENCY` | ASTU ICT IdP metadata (`clientId`, JWKS, staff email claims matching `User.email`) | Mock IdP integration + inactive account session block test | SSO login maps strictly to existing `active` approved `User` records; disabled staff still blocked. |
| `INT-02` | **ASTU Campus SMTP Mail Relay** (`nodemailer` TLS port `587`/`465`) | Deliver password reset tokens (`FR-IAM-04`), cycle deadline alerts, and approval/revision notices (`FR-NTF-03`). | `P1` | `NOT IMPLEMENTED` / `INFRASTRUCTURE DEPENDENCY` (`REQ-15`) | ASTU ICT SMTP host, sender domain SPF/DKIM, credentials in secrets store | Mailpit/ethereal staging integration & SMTP timeout fault test | Mail send retries asynchronously; SMTP outage never blocks in-app workflow or fails DB transactions. |
| `INT-03` | **ASTU HRIS / Payroll Master Synchronization** (Signed REST Webhook or scheduled CSV/JSON Pull) | Authoritative sync of employee hires, `employeeCategory`, `academicRank`, transfers, leaves, and terminations (`REQ-01`, `REQ-12`). | `P2` | `NOT IMPLEMENTED` / `ASTU HR CONFIRMATION REQUIRED` / `INFRASTRUCTURE DEPENDENCY` | Signed ASTU HR API specification, schema mapping, reconciliation dry-run mode | Dry-run sync diff + idempotent conflict test | Sync creates immutable `EmploymentAssignment` deltas (`dryRun` supported) without touching active `EvaluationAssignment.orgSnapshot`. |
| `INT-04` | **Institutional Directory (LDAP / AD)** | Read-only verification of campus organizational hierarchy & email attributes during onboarding lookup. | `P3` | `NOT IMPLEMENTED` / `TECHNICAL RECOMMENDATION` / `INFRASTRUCTURE DEPENDENCY` | ASTU ICT LDAPS service account & schema mapping | Read-only bind staging test | Query timeout fails gracefully (`< 3s`) allowing manual admin onboarding fallback. |
| `INT-05` | **Private Object Storage (`S3`-Compatible Bucket)** | Persistent encrypted storage for `EvaluationEvidence` (`DEC-04`, `ACT-02`) and multi-instance profile images (`FR-EMP-06`). | `P0` (Before Phase 04D prod) | `NOT IMPLEMENTED` / `OWNER APPROVAL REQUIRED` (`ACT-02`) / `INFRASTRUCTURE DEPENDENCY` | Bucket credentials, KMS/AES-256 encryption at rest, IAM least-privilege policy | Put/Get/Head/Delete integration + DB rollback compensating delete test | Zero public ACL/URLs; presigned/streamed access gated strictly behind server `assertEvaluationAssignmentScope`. |
| `INT-06` | **Academic Registrar / Student Information System (`SIS`)** | Read-only import of aggregate anonymized student course feedback **only if/when ASTU formally approves student evaluations (`DEC-08` / `REQ-06`)**. | `P2` | `NOT IMPLEMENTED` / `ASTU HR CONFIRMATION REQUIRED` (`DEC-08`) / `NOT AUTHORIZED` | Joint Academic VP, Registrar, QA & ICT charter authorizing `enableStudentEvaluation` | Schema & signed import checksum test (`blocked` while disabled) | Disabled (`422`) until institutional sign-off; stores pre-aggregated values without individual student PII. |
