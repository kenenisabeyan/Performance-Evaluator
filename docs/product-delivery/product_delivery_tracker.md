# ASTU-EPMS Master Product Delivery & Governance Tracker

**Last Updated:** 2026-12-16  
**Baseline Governance:** Master Blueprint `v1.1` | Phase 01–04D Closed | Phase 04E Local Dev Verification Running  

---

## 1. Phase & Milestone Status Ledger

| Workstream / Phase | Governance Status | Key Evidence & Notes |
|---|---|---|
| **Phase 01 — Security & Auth Stabilization** | `APPROVED — CLOSED` | NextAuth JWT `tokenVersion`, bcrypt cost 12, rate limiting, `handleApiError` |
| **Phase 02 — Enterprise Data Architecture** | `APPROVED — CLOSED` | Department/Team hierarchy (`ancestors`), `EmploymentAssignment`, `AuditLog` immutability hooks |
| **Phase 03 — Employee & Org Management** | `APPROVED — CLOSED` | Onboarding, self-service profile, light-theme HR portals accepted; persistent avatar path flagged for prod |
| **Phase 04A — Architecture & Corrections (`v2.0`)** | `CONDITIONALLY APPROVED` | 15 blueprint & review docs under [docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/); `DEC-01`..`DEC-09` active |
| **Phase 04B — Core Evaluation Engine & Security** | `APPROVED — CLOSED` | Deterministic `scoringEngine`, schema v1/v2 isolation, `autoIndex: false`, legacy submission guard |
| **Phase 04C — Evaluation Management UI & Workspaces** | `APPROVED — CLOSED` | 75/75 static pages, 14/14 Chrome E2E, desktop/tablet/mobile responsive verified |
| **Phase 04D — Core Evaluation Execution Workflows** | **`APPROVED — PHASE 04D CLOSED`** | Formal Gate 3 closure recorded in [phase04d_final_readiness_report.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04d_final_readiness_report.md); standalone MongoDB vs replica-set limitations transparently preserved |
| **Phase 04E — Reporting, PDF/CSV & Prod Foundations** | **`LOCAL VERIFICATION PASSED — AWAITING INDEPENDENT REVIEW & OWNER ACCEPTANCE`** | PDFKit + Noto Sans/Ethiopic, formula CSV, analytics APIs & UI, replaced `501` in `generate-pdf` (`jspdf` removed), S3/ClamAV/Redis/SMTP/Reset/CSP/HSTS/Health; `0` ESLint, `95/95` tests, `87/87` build, `10/10` Chrome E2E |

---

## 2. Infrastructure, Governance & Policy Dependency Status

| Tracking ID | Domain | Current State | Exact Blocker / Next Action |
|---|---|---|---|
| **`DEC-02` / `REQ-18`** | Production MongoDB Atlas Inspection & Restore Drill | **`BLOCKED`** | Live TCP `:27017` `ETIMEDOUT` across all 3 shards ([dec02_atlas_diagnostic_and_recovery_runbook.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/dec02_atlas_diagnostic_and_recovery_runbook.md)) |
| **`REQ-01`–`REQ-17` (`ACT-04`)** | Official ASTU HR Policies & Taxonomy | **`PENDING ASTU CONFIRMATION`** | Distribute [hr_policy_cover_letter_and_submission_pack.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md) to HR/Senate/QA |
| **`ACT-02` Storage** | Private Object Storage (`S3ObjectStorageAdapter`) | `CODE READY / INFRA UNPROVISIONED` | Provision S3/MinIO private bucket & inject `S3_*` env vars |
| **`ACT-02` Malware AV** | Evidence AV Scanner (`clamav_tcp` / `http_webhook`) | `CODE READY / PROD FAILS CLOSED` | Deploy ClamAV daemon or webhook scanner (`EVIDENCE_AV_MODE`) |
| **Rate Limiting** | Distributed Redis REST (`checkDistributedRateLimit`) | `CODE READY / FALLBACK ACTIVE` | Inject `REDIS_REST_URL` & `REDIS_REST_TOKEN` (`REDIS_STRICT_MODE=true`) |
| **`INT-02` Email** | SMTP Transactional Mail (`nodemailer`) | `CODE READY / DISABLED BY DEFAULT` | Configure ASTU SMTP & set `ENABLE_EMAIL_DELIVERY=true` |
| **Security Patching** | Upstream `npm audit --omit=dev` Advisories (`13`) | `PARTIAL (jspdf/html2canvas removed)` | Plan breaking major upgrades (`next`, `mongoose`, `nodemailer`, `sharp`) prior to `G-03` |
| **Student Eval (`DEC-08`)** | Student Evaluation Module | `LOCKED DISABLED` | Remains off until ASTU Senate & Registrar (`INT-06`) formally approve |
| **Campus Pilot & Go-Live** | Production Launch Gates `G-01`–`G-13` | `ON HOLD` | Governed by [astu_pilot_and_acceptance_gates.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/product-delivery/astu_pilot_and_acceptance_gates.md) |
