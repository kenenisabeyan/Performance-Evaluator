# Implementation & Dependency Roadmap (Remaining Phases)

**Document ID:** `ASTU-EPMS-BP-13`  
**Covers:** Part 10 — Dependency-Aware Execution Roadmap Respecting Accepted `phase04a_implementation_roadmap.md` (`v2.1`) & Active Hold Gates.  
> **Authorization State:** Phases 01–04C are closed (`APPROVED`). **Phase 04D and Phase 04E are strictly `NOT AUTHORIZED — ON HOLD`**. Zero implementation may begin without explicit owner authorization.

---

## 1. Master Dependency Graph

```mermaid
flowchart TD
    DONE["Phases 01–04C (APPROVED — CLOSED)"] --> G_DEC02["DEC-02: Atlas Read-Only Inspection + Backup Restore Drill (BLOCKED)"]
    DONE --> G_HR["ASTU HR Policies: Weights, Scales, Chains, Classifications, Appeals (PENDING)"]
    DONE --> G_INFRA["ACT-02 Infra: Private Object Storage + SMTP + Secrets (INFRA DEPENDENCY)"]
    DONE --> G_OWNER_4D["Owner Explicit Authorization: Gate 2 (OWNER APPROVAL REQUIRED)"]

    G_INFRA --> P4D["Phase 04D: Execution, Evidence, Multi-Step Approvals, Notifications & Legacy 410 Cutover (NOT AUTHORIZED)"]
    G_OWNER_4D --> P4D
    G_HR -.->|Required before Institutional Cycle Launch| P4D

    P4D --> G_OWNER_4E["Gate 3: Owner Auth + ACT-03 pdfkit/Noto + REQ-14 Official Specimen (OWNER APPROVAL REQUIRED)"]
    G_DEC02 --> P4E["Phase 04E: Server Analytics, Ethiopic PDF/CSV, Verified Legacy Disposition & Release QA (NOT AUTHORIZED)"]
    G_OWNER_4E --> P4E
    P4D --> P4E
```

---

## 2. Stage 3 — Phase 04D: Evaluation Execution, Private Evidence, Multi-Step Approvals & Legacy Cutover

- **Current Status:** `NOT AUTHORIZED — ON HOLD` (`NOT IMPLEMENTED`)
- **Objectives:** Enable complete operational evaluation cycles (`submit`, supervisor scoring, `approve-step`, `finalize`), secure private evidence uploads (`DEC-04`), conditional appeals (`DEC-09`), in-app notifications, and safe decommissioning of legacy submit routes (`COR-11`).
- **Scope:**
  - Server-side `POST /api/evaluations/submit`, `POST /api/evaluation-assignments/[id]/approve-step`, `/override`, `/acknowledge`, `/appeal`, `/resolve-appeal`.
  - `EvidenceStorageProvider` (`ObjectStorageAdapter` prod, `LocalPrivateStorageAdapter` dev outside `public/`), `/api/evaluation-evidence/**` (magic-byte/MIME/SHA-256 + AV scan hook), and profile avatar migration to persistent storage.
  - Persistent `Notification` inbox (`/api/notifications/**`) + UI workspaces (`/evaluations/inbox`, `/evaluations/[id]/fill`, `/evaluations/review`).
  - *Recommended Co-located Operational Fixes (`TECHNICAL RECOMMENDATION`):* Fix `app/api/admin/audit-logs/route.js` (`L32`) Phase 04 `targetEntity` filter whitelist; resolve `app/auth/forgot-password/page.jsx` stub (`FR-IAM-04` once email/admin policy chosen).
  - 6-step legacy UI cutover & endpoint retirement (`410 Gone` on `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` ONLY after E2E confirms zero active UI callers).
- **Dependencies:** Gate 2 `OWNER APPROVAL REQUIRED`; `ACT-02` persistent storage infrastructure (`INFRASTRUCTURE DEPENDENCY`); `REQ-07`/`REQ-09`/`REQ-10`/`REQ-11` (`ASTU HR CONFIRMATION REQUIRED` prior to configuring official rules).
- **Deliverables:** Execution APIs & UI workspaces, `EvidenceStorageProvider` + adapters, `Notification` model & inbox UI, `EvaluationAppeal` model (if appeals enabled), legacy deprecation verification checklist.
- **Functional & Non-Functional Coverage:** `FR-EVL-08`–`11`, `FR-EVD-01`–`05`, `FR-NTF-01`–`04`, `FR-ESS-04`–`05`, `FR-ADM-03`, `FR-EMP-06` (persistent storage), `NFR-SEC-06`, `NFR-SCL-04`, `A11Y-04`, `UX-02` (empty states).
- **Security Controls:** `SEC-03` multi-step SoD (`approve-step` blocks evaluatee & component rater even for `admin`), `SEC-04` blind self-eval + peer anonymity, `SEC-07` peer-evidence download block (`403`), magic-byte & AV quarantine enforcement.
- **Database Impact:** Additive collections (`Notification`, conditional `EvaluationAppeal`), additive `EvaluationEvidence` scan metadata; controlled test sync only (`autoIndex: false` preserved in prod). Zero writes to `v1` records.
- **Required Tests:** `QA-01`–`QA-08` (SoD `403`, parallel double-submit `409`, MIME spoofing `422`, peer evidence IDOR `403`, Chrome E2E full lifecycle + Radix Dialog WCAG check).
- **Acceptance Criteria:** Zero `AUD-03` or `AUD-09` discarded scores; zero active legacy submit callers before `410`; all `75` existing tests + new Phase 04D suite + Chrome E2E pass.
- **Key Risks & Mitigations:** Unconfigured `ACT-02` S3 credentials (`mitigated by holding Phase 04D until provisioned`); local container restart wiping avatars (`mitigated by persistent adapter switch`); premature legacy cutover (`mitigated by COR-11 6-step verification`).
- **Approval Gate (Gate 3):** Owner reviews Phase 04D test & E2E evidence + `ACT-03` dependency request + `REQ-14` specimen before Phase 04E.

---

## 3. Stage 4 — Phase 04E: Institutional Analytics, Multilingual PDF/CSV Exports, Hardening & Production Release QA

- **Current Status:** `NOT AUTHORIZED — ON HOLD` (`NOT IMPLEMENTED`)
- **Objectives:** Deliver policy-safe cycle analytics, UTF-8 / Amharic Ethiopic server PDF transcripts (`DEC-05`), formula-safe CSV exports, HTTP/operational hardening (`/api/health`, security headers, distributed rate limits), and `DEC-02`-gated production DB verification.
- **Scope:**
  - `/api/reports/evaluations/summary`, `/employee/[id]`, `/export` (`pdfkit` + Noto Sans / Noto Sans Ethiopic TTF; RFC-4180 CSV with formula prefix escaping).
  - Replace stubbed `/api/admin/reports?type=performance`, [app/admin/reports/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/admin/reports/page.jsx) (`alert` fix), [app/team-leader/peer-and-self-report/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/team-leader/peer-and-self-report/page.jsx) (`fetch('')` fix), [app/employee/employee-result/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx), and [app/report/page.jsx](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/app/report/page.jsx).
  - *Recommended Platform Hardening (`TECHNICAL RECOMMENDATION`):* `GET /api/health`, CSP/HSTS/X-Frame-Options headers in `next.config.mjs` (`NFR-SEC-04`), Redis-backed distributed rate limiting (`NFR-SEC-06`), automated `@axe-core/playwright` CI accessibility scan (`QA-08`), k6 campus peak load benchmark (`QA-09`).
  - Controlled `scripts/migrate-phase04.mjs` (`--inspect-only`, `--dry-run`, `--apply`, `--rollback`) **executed ONLY if `DEC-02` 8-step Atlas inspection + verified backup restore + owner sign-off succeeds**.
- **Dependencies:** Phase 04D complete + Gate 3; `ACT-03` (`pdfkit` + Noto fonts); `REQ-14`, `REQ-16`, `REQ-17` (`ASTU HR CONFIRMATION REQUIRED`); `DEC-02` Atlas network & backup restore (`BLOCKED`).
- **Database Impact:** Controlled maintenance-window production index deployment script (`syncIndexes` on Phase 04 models only); optional non-destructive `schemaVersion: 1` tagging ONLY after `DEC-02` dry-run & backup restore proof.
- **Required Tests:** `QA-08` (`axe-core`), `QA-09` (Amharic Ge'ez PDF UTF-8 extraction + CSV injection + staging load benchmark + replica-set transaction abort test), `QA-10` (Atlas backup restore drill).
- **Acceptance Criteria:** Valid binary `%PDF-` with Amharic + English tables & official ASTU letterhead; cross-unit IDOR & `minGroupSizeForStats` suppression verified; load benchmark meets `NFR-PRF` targets; backup restore verified cleanly; production release checklist approved by Owner.
- **Final Approval Gate:** Formal Production Deployment & Institutional Cutover Sign-Off.

---

## 4. Recommended Improvements Without Altering Existing Decisions

Per Part 10, the following additions are recommended **alongside** the existing Phase 04D–04E baseline rather than overwriting `DEC-01`–`DEC-09` or `phase04a_implementation_roadmap.md`:
1. Add explicit **Phase 04D Pre-Flight Security & Bugfix Bundle** item (`audit-logs` `targetEntity` filter alignment + forgot-password flow) before end-user rollout.
2. Add **Production Operations Readiness Pack** (`/api/health`, CSP/HSTS headers, distributed rate limit, automated `axe-core` WCAG gate) explicitly into Stage 4 release readiness criteria.
