# Phase 04E — Implementation Dependency Map & Execution Sequence (ASTU-EPMS)

**Date:** 2026-12-16  
**Baseline:** Master Blueprint v1.1 (`ASTU-EPMS-BP-13` §1.1 & §3) + Gate 3 Owner Audit  
**Authorization State:** Phase 04E **`NOT AUTHORIZED — ON HOLD`** (`CONDITIONALLY READY — PREREQUISITES REQUIRED`)

---

## 1. End-to-End Dependency Architecture

```mermaid
flowchart TD
    P4D_CUR["Phase 04D Stage B (CONDITIONALLY APPROVED)"] --> REM["1. Phase 04D Remediation Mini-Pass (F-04D-01..05)"]
    REM --> P4D_CLOSE["Owner Sign-Off: APPROVED — PHASE 04D CLOSED"]

    P4D_CLOSE --> G4["2. Gate 4 Owner Authorization + ACT-03 (pdfkit + Noto TTF + PDF parser devDep)"]
    G4 --> P4E_LOCAL["3. Phase 04E Isolated Local Implementation & Tests"]

    HR_REP["ASTU HR Decisions: REQ-14 (Letterhead/Amharic) + REQ-17 (minGroupSizeForStats) + REQ-01..16"] -.->|Gates Institutional Policy Defaults Only| PILOT["4. Institutional Policy Config & Campus Pilot"]
    INFRA["Infra ACT-02 / Tier 3: S3 Bucket + Real AV + Redis + SMTP + TLS"] --> STAGING["Staging Verification (Replica Set + Load + Security Headers)"]
    DEC02["DEC-02 / REQ-18 / ACT-01 (BLOCKED): Atlas Read-Only Inspection + Restore Drill + Controlled Index Sync"] --> PROD["5. Production Go-Live & Legacy v1 410 Cutover (OWNER APPROVAL REQUIRED)"]

    P4E_LOCAL --> STAGING
    STAGING --> PROD
    PILOT --> PROD
```

---

## 2. Work Package Classification by Prerequisite Layer

| Phase 04E Work Package | Isolated Local Dev (`Gate 4 + ACT-03`) | ASTU HR Policy (`REQ-*`) | Production Infra (`ACT-02`) | Prod DB (`DEC-02` `BLOCKED`) | Notes |
|---|---|---|---|---|---|
| **`lib/reports/` Analytics & Redaction (`REP-01..03, 05, 08`)** | Yes | Default `minGroupSizeForStats` stays `null`/suppressed until `REQ-17` confirmed | No | No | Aggregates strictly over `EvaluationAssignment.orgSnapshot` (`v2` released only) |
| **Cross-Cycle Comparison API (`REP-04`)** | Yes | Scale equivalence rules if ever enabled (`REQ-04`) | No | No | Never blends `schemaVersion: 1` scores into `v2` |
| **Server Bilingual PDF Renderer (`pdfkit` + Noto TTF, `REP-06`)** | Yes (after `ACT-03`) | Final official letterhead/signatory copy (`REQ-14`) | No | No | Needs `outputFileTracingIncludes` in `next.config.mjs` + Unicode script segmenter |
| **Formula-Safe CSV Export (`REP-07`)** | Yes | Export retention/classification confirmation (`REQ-16`) | No | No | Prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`; streams `AuditLog` |
| **Legacy Stub Replacements (`admin/reports`, `team-leader/peer-and-self-report`, `employee/employee-result`, `app/report`)** | Yes | Official report terminology (`REQ-14`) | No | No | Replaces `alert()`, `fetch('')`, `html2canvas`+`jsPDF`; unlocks `410` retirement step for `/api/self-evaluation/submit` & `/api/peer-evaluation/submit` **only after** legacy submit UIs are retired & E2E verified |
| **Platform Hardening (`/api/health`, CSP/HSTS, `axe-core` CI)** | Yes | No | Redis needed for distributed `NFR-SEC-06`; SMTP for `/forgot-password` (`INT-02`) | No | `NFR-SEC-04` security headers testable locally |
| **Persistent Profile & Evidence Storage Cutover** | Interface exists | `REQ-10` limits | **YES (`ACT-02` S3 + AV)** | No | Blocks production until real S3 adapter & real malware scanner pass E2E |
| **Atlas Migration / Index Sync & `v1` Disposition** | Dry-run script tests on local RS | No | No | **YES (`DEC-02` / `ACT-01`)** | Strictly prohibited until Atlas connectivity + backup restore drill pass |

---

## 3. Recommended Sequencing for Owner Decisions

1. **Immediate Action (Phase 04D Remediation):** Authorize a narrow bug-fix & test hardening pass covering `F-04D-01`..`F-04D-05` to formally close Phase 04D (`APPROVED — PHASE 04D CLOSED`).
2. **Owner Gate 4 (Phase 04E Technical Authorization):** Grant isolated Phase 04E development authorization + `ACT-03` (`pdfkit` & SIL-OFL `Noto Sans` / `Noto Sans Ethiopic` TTF assets) while parallel institutional/infra tracks continue.
3. **Parallel Institutional & Infrastructure Tracks (Non-Blocking for Isolated Phase 04E Code, Blocking for Production Pilot):**
   - Collect ASTU HR written confirmations via `docs/hr-policy-validation/` (`REQ-01`–`REQ-17`, prioritizing `REQ-14` transcript specimen & `REQ-17` group anonymity floor for Phase 04E defaults).
   - Provision `ACT-02` infrastructure (S3-compatible bucket, real antivirus engine, Redis, SMTP).
   - Unblock `DEC-02` (`ACT-01` Atlas connectivity recovery, read-only inspection, backup restoration verification drill, controlled index sync plan).
4. **Final Layer 5 Release Gate:** Execute replica-set transaction tests, load benchmarks, security scan, legacy cutover E2E, and Owner Go-Live sign-off before any production deployment.
