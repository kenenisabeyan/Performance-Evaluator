# Implementation & Dependency Roadmap (Remaining Phases)

**Document ID:** `ASTU-EPMS-BP-13`  
**Version:** `v1.1` (Baseline `v1.0` preserved; revised 2026-12-15 under owner authorization `COR-BP-03` / `COR-BP-04` / `COR-BP-07`)  
**Covers:** Part 10 — Dependency-Aware Execution Roadmap Respecting Accepted `phase04a_implementation_roadmap.md` (`v2.1`), 5-Layer Prerequisite Separation, 4-Tier Security Schedule & Active Hold Gates.  
> **Revision History:** `v1.0` (2026-12-15) initial roadmap -> `v1.1` (2026-12-15) added §1.1 Five-Layer Prerequisite Separation (`COR-BP-04`), updated Mermaid dependency routing so ASTU HR policies gate live institutional pilot rather than isolated technical Phase 04D dev, embedded §4 4-Tier Security Schedule cross-reference (`COR-BP-03`), and clarified `REQ-18`/`DEC-02` gating (`COR-BP-07`). Clarifying isolated prerequisites does **NOT** authorize Phase 04D implementation.  
> **Governance Execution Status (`2026-12-19` Addendum — Preserving Blueprint `v1.1` Baseline Text):** Phases 01–04D are `APPROVED — CLOSED`, and **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (Owner Decision `2026-12-19`, Verdict `A`, commit `6696093`). **Layer 2 (`REQ-01`–`REQ-17`), Layer 3 (ICT Infrastructure Provisioning), Layer 4 (`DEC-02` / `REQ-18` / `ACT-01` — `BLOCKED`), and Layer 5 (Production Go-Live & Controlled Pilot Authorization — `NOT AUTHORIZED`) remain OPEN/BLOCKED.** *(Historical stage labels inside §2–§3 below are preserved intact as the `v1.1` baseline record; live post-04E tracking lives in [astU_epms_master_execution_status.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/astU_epms_master_execution_status.md) and [product_delivery_tracker.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/product_delivery_tracker.md).)*

---

## 1. Master Dependency Graph

```mermaid
flowchart TD
    DONE["Phases 01–04C (APPROVED — CLOSED)"] --> G_OWNER_4D["Layer 1: Gate 2 Owner Auth + Dev ACT-02 Adapter Contract (OWNER APPROVAL REQUIRED)"]
    DONE --> G_HR["Layer 2: ASTU HR Policies REQ-01..REQ-17 (ASTU HR CONFIRMATION REQUIRED)"]
    DONE --> G_INFRA["Layer 3: Prod Infra ACT-02 S3 + AV + Redis + INT-02 SMTP (INFRA DEPENDENCY)"]
    DONE --> G_DEC02["Layer 4: DEC-02 / REQ-18 / ACT-01 Atlas Inspection + Restore Drill (BLOCKED)"]

    G_OWNER_4D --> P4D["Phase 04D Isolated Dev & Tests (NOT AUTHORIZED — ON HOLD)"]
    G_HR -.->|Gates Live Institutional Cycles Only| LIVE_PILOT["Institutional Policy Configuration & Campus Pilot"]
    P4D --> G_OWNER_4E["Gate 3: Owner Auth + ACT-03 pdfkit/Noto + REQ-14 Specimen (OWNER APPROVAL REQUIRED)"]
    G_INFRA --> P4E["Phase 04E Analytics, Bilingual PDF/CSV, Tier-3 Hardening & Release QA (NOT AUTHORIZED — ON HOLD)"]
    G_OWNER_4E --> P4E
    P4D --> P4E
    P4E --> GOLIVE["Layer 5: Production Go-Live Sign-Off (OWNER APPROVAL REQUIRED)"]
    G_DEC02 --> GOLIVE
    LIVE_PILOT --> GOLIVE
```

### 1.1 Five-Layer Prerequisite Separation (`COR-BP-04`)

To prevent isolated software development from blocking unnecessarily on pending HR sign-offs while ensuring zero policy assumptions or premature production changes slip through, prerequisites are partitioned into five strictly distinct layers:

| Layer | Exact Prerequisite Scope | What It Unlocks | What It Does **NOT** Grant / Require |
|---|---|---|---|
| **1. Isolated Development Prerequisites** | Explicit **Gate 2 Owner Authorization** + mock/local private `EvidenceStorageProvider` adapter contract (`ACT-02` dev interface) against ephemeral local MongoDB `8.0`. | Isolated local-DB development & testing of Phase 04D APIs/UIs (`FR-EVL-08..11`, `FR-EVD`, `FR-NTF`, `audit-logs L32`). | **Does NOT grant Phase 04D authorization automatically** (requires Gate 2); does NOT require `DEC-02` Atlas access or finalized ASTU policy weights (`REQ-01`–`REQ-17`). |
| **2. ASTU HR Institutional Policy Prerequisites** | Written ASTU HR & Academic Affairs approvals across `REQ-01`–`REQ-17` (`GOV-01`, `BR-08`, `BR-22`). | Binding institutional evaluation templates, weights, scales/bands, `approvalChainTemplate`, `appealConfig`, group anonymity thresholds, and student evaluation scope (`DEC-08`). | Isolated development prerequisites do **NOT** constitute ASTU HR policy approval. |
| **3. Infrastructure Prerequisites** | Provisioned S3-compatible private bucket + AV scan engine (`ACT-02` / `INT-05`), distributed Redis store (`NFR-SEC-06`), ASTU ICT SMTP credentials (`INT-02`), TLS & hosting secrets (`NFR-SEC-03`/`07`). | Persistent multi-instance profile/evidence storage, distributed rate limiting, and outbound email reminders in staging/production. | Does not authorize Atlas schema/index changes (`DEC-02`) or go-live deployment. |
| **4. Production Database Prerequisites (`DEC-02` / `REQ-18` / `ACT-01` — `BLOCKED`)** | Atlas IP allowlist & connectivity recovery, read-only `evaluations`/`tasks` inspection, fresh backup snapshot, **verified restore drill into an isolated test cluster**, dry-run migration verification, and controlled maintenance-window `syncIndexes`. | Production legacy v1 disposition decision and safe production Phase 04 index rollout. | Remains strictly **`BLOCKED`**; isolated dev/testing never connects to Atlas. |
| **5. Production Go-Live Authorization** | Formal Owner Production Release Approval after Layers 1–4 verify Phase 04D/04E completion, replica-set transaction abort tests, load checks, Tier 3 security headers/rate-limits, and `DEC-02` closure. | Campus production deployment and live ASTU evaluation cycle execution. | Blueprint/Phase 04D/04E sign-off alone never bypasses Layer 5 production authorization. |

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
- **Dependencies:** **Layer 1 (`Gate 2` `OWNER APPROVAL REQUIRED` + `ACT-02` dev interface)** unlocks isolated technical build (`NOT AUTHORIZED — ON HOLD`); **Layer 2 (`REQ-07`, `REQ-09`, `REQ-10`, `REQ-11`)** is required only before configuring institutional campus cycles/policies; **Layer 3 (`ACT-02` S3/AV)** is required prior to multi-instance/staging rollout. Zero `DEC-02` production Atlas access is permitted.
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
- **Dependencies:** Phase 04D complete + Gate 3 (`OWNER APPROVAL REQUIRED`); `ACT-03` (`pdfkit` + Noto fonts); **Layer 2 (`REQ-14`, `REQ-16`, `REQ-17`)** for institutional outputs; **Layer 3** infra (`S3`, Redis, SMTP) for production hardening; **Layer 4 (`DEC-02` / `REQ-18` / `ACT-01` — `BLOCKED`)** strictly required before any production index sync or Atlas disposition step.
- **Database Impact:** Controlled maintenance-window production index deployment script (`syncIndexes` on Phase 04 models only); optional non-destructive `schemaVersion: 1` tagging ONLY after `DEC-02` dry-run & backup restore proof.
- **Required Tests:** `QA-08` (`axe-core`), `QA-09` (Amharic Ge'ez PDF UTF-8 extraction + CSV injection + staging load benchmark + replica-set transaction abort test), `QA-10` (Atlas backup restore drill).
- **Acceptance Criteria:** Valid binary `%PDF-` with Amharic + English tables & official ASTU letterhead; cross-unit IDOR & `minGroupSizeForStats` suppression verified; load benchmark meets `NFR-PRF` targets; backup restore verified cleanly; production release checklist approved by Owner.
- **Final Approval Gate:** Formal Production Deployment & Institutional Cutover Sign-Off.

---

## 4. Recommended Improvements Without Altering Existing Decisions

Per Part 10, the following additions are recommended **alongside** the existing Phase 04D–04E baseline rather than overwriting `DEC-01`–`DEC-09` or `phase04a_implementation_roadmap.md`:
1. Add explicit **Phase 04D Pre-Flight Security & Bugfix Bundle** (`audit-logs` `targetEntity` filter alignment per Tier 2A `COR-BP-03` + core Phase 04D evidence/SoD security controls per Tier 2B) upon Gate 2 launch.
2. Add **Production Operations & Security Hardening Gate** (`FR-ADM-04` `/api/health`, `SEC-09` CSP/HSTS headers, `SEC-10` distributed Redis rate limits incl. login, `FR-EMP-06` shared avatar migration, `FR-IAM-04` forgot-password resolution, `REP-07` CSV neutralization, automated `axe-core` WCAG gate, and `DEC-02` closure per Tier 3 `COR-BP-03`) as a mandatory **Before Production Deployment** checklist (Layer 5).
3. Maintain **Long-Term Enhancements** (`INT-01` SSO, `INT-03` HRIS, `INT-04` LDAP, `INT-06` SIS gated by `DEC-08` per Tier 4 `COR-BP-03`) explicitly separate from Phase 04D/04E release blocking paths.
