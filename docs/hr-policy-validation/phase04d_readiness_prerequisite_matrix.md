# Phase 04D Readiness & Five-Layer Prerequisite Assessment Matrix

**Document ID:** `ASTU-EPMS-HRV-07`  
**Version:** `v1.0`  
**Date:** 2026-12-15  
**Authoritative Baseline:** Master Blueprint `v1.1` ([implementation_dependency_roadmap.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/implementation_dependency_roadmap.md) §1.1, `COR-BP-04`)  
**Governance Disclosure:** This document is a **readiness assessment framework ONLY**. It does **NOT** constitute authorization to begin Phase 04D, Phase 04E, institutional policy configuration, or production MongoDB Atlas operations. Phase 04D & Phase 04E remain strictly **`NOT AUTHORIZED — ON HOLD`**.

---

## 1. Layer Summary — Avoiding Dependency Conflation (`COR-BP-04`)

| Layer | Prerequisite Domain | Blocks Isolated Phase 04D Software Dev (Local DB)? | Blocks Live Institutional Pilot / Production Go-Live? |
|---|---|---|---|
| **Layer 1** | Isolated Local Development Prerequisites | **YES** *(Requires Gate 2 + dev storage interface)* | **YES** |
| **Layer 2** | ASTU HR Institutional Policy Confirmation (`REQ-01`–`REQ-17`) | **NO** *(Phase 04D workflow engine is policy-agnostic)* | **YES** *(Cannot run campus pilot without official HR rules)* |
| **Layer 3** | Infrastructure & External-Service Prerequisites | **PARTIAL** *(Dev uses local private mock adapter/no SMTP; Staging/Prod requires real `ACT-02`/Redis/SMTP)* | **YES** |
| **Layer 4** | Production Database Inspection & Backup/Recovery (`DEC-02` / `REQ-18`) | **NO** *(Isolated test suite runs on ephemeral local MongoDB `8.0`)* | **YES (`BLOCKED`)** |
| **Layer 5** | Formal Owner Implementation & Release Authorization | **YES** *(`Gate 2` for Phase 04D dev)* | **YES** *(`Gate 3` + `Layer 5 Go-Live Sign-Off`)* |

---

## 2. Granular Five-Layer Prerequisite Matrix

### Layer 1 — Isolated Local Development Prerequisites
*(Tests run exclusively on ephemeral local MongoDB `8.0` ports `27029`–`27032` with synthetic data; zero production DB impact.)*

| Prereq ID | Prerequisite Description | Required Completion Evidence | Current Status | Responsible Party | Blocks Isolated Phase 04D Dev? | Blocks Production Deployment? |
|---|---|---|---|---|---|---|
| `PRQ-L1-01` | Formal Owner **Gate 2 Authorization** unholding isolated Phase 04D implementation | Signed Owner authorization prompt referencing Blueprint `v1.1` baseline | **`NOT AUTHORIZED — ON HOLD`** | Project Owner (`SH-08`) | **Yes** | **Yes** |
| `PRQ-L1-02` | Approved development storage contract (`LocalPrivateStorageAdapter` storing outside `public/`) for `ACT-02` interface testing | Interface spec verified in `EvidenceStorageProvider` tests (`FR-EVD-01`, `DEC-04`) | **`OWNER REVIEW REQUIRED`** | Project Owner + Engineering (`SH-08`) | **Yes** | **Yes** *(Dev adapter disallowed in multi-node Prod)* |
| `PRQ-L1-03` | Pre-04D Tier 2A security patch scope acknowledged (`app/api/admin/audit-logs/route.js` `L32` Phase 04 `targetEntity` filter alignment — `DR-10`) | Tracked cleanly in Phase 04D kickoff plan + negative/positive filter test | `READY TO EXECUTE UPON GATE 2` | Engineering (`SH-08`) | **No** *(First task post-Gate 2)* | **Yes** |

---

### Layer 2 — ASTU HR Policy Confirmation (`REQ-01`–`REQ-17` / `ACT-04`)
*(Institutional policy rules required to populate official templates, weights, approval chains, grading bands, appeals, anonymity cutoffs, and transcripts — NOT prerequisites for policy-agnostic local workflow testing.)*

| Prereq ID | Prerequisite Description | Required Completion Evidence | Current Status | Responsible Party *(Proposed)* | Blocks Isolated Phase 04D Dev? | Blocks Institutional Pilot / Prod? |
|---|---|---|---|---|---|---|
| `PRQ-L2-01` | Staff categories, cycles & probation/transfer rules confirmed (`REQ-01`, `REQ-02`, `REQ-12`, `REQ-13`) | Verified `HR-DEC-01`, `HR-DEC-02`, `HR-DEC-12`, `HR-DEC-13` backed by `EVD-DOC-01`, `EVD-DOC-02` | **`PENDING ASTU CONFIRMATION`** | ASTU HR / Academic Affairs (`SH-01`, `SH-02`) | **No** | **Yes** |
| `PRQ-L2-02` | Components, weights (`100%`), criteria, custom-goal policy, scales & bands confirmed (`REQ-03`, `REQ-04`, `REQ-05`) | Verified `HR-DEC-03`, `HR-DEC-04`, `HR-DEC-05` backed by `EVD-DOC-03`, `EVD-DOC-04` | **`PENDING ASTU CONFIRMATION`** / `PARTIALLY CONFIRMED` | ASTU HR / QA / Senate (`SH-01`, `SH-02`, `SH-05`) | **No** | **Yes** |
| `PRQ-L2-03` | Student evaluation scope (`DEC-08` / `REQ-06`) confirmed or explicitly excluded | Signed directive `HR-DEC-06` (`EVD-DOC-05`) + Owner check if enabled | **`PARTIALLY CONFIRMED`** *(Disabled by default)* | Academic VP / QA / Registrar (`SH-02`, `SH-05`) | **No** | **Yes** *(Blocked `422` if unratified)* |
| `PRQ-L2-04` | Multi-step approval hierarchy, peer rules, visibility/release & appeal rules (`REQ-07`, `REQ-08`, `REQ-09`, `REQ-11`) | Verified `HR-DEC-07`, `HR-DEC-08`, `HR-DEC-09`, `HR-DEC-11` (`EVD-DOC-06`, `EVD-DOC-07`, `EVD-DOC-09`) | **`PARTIALLY CONFIRMED`** *(Baseline locks active)* | ASTU HR / Leadership / Legal (`SH-01`, `SH-02`, `SH-06`) | **No** | **Yes** |
| `PRQ-L2-05` | Documentary evidence criteria/quotas, transcript specimen/language, reminders, retention & KPI cutoffs (`REQ-10`, `REQ-14`, `REQ-15`, `REQ-16`, `REQ-17`) | Verified `HR-DEC-10`, `HR-DEC-14`, `HR-DEC-15`, `HR-DEC-16`, `HR-DEC-17` (`EVD-DOC-08`, `EVD-DOC-10`, `EVD-DOC-11`, `EVD-DOC-12`, `EVD-DOC-13`) | **`PENDING ASTU CONFIRMATION`** | ASTU HR / Legal / QA / ICT (`SH-01`, `SH-05`–`SH-07`) | **No** | **Yes** |

---

### Layer 3 — Infrastructure & External-Service Prerequisites

| Prereq ID | Prerequisite Description | Required Completion Evidence | Current Status | Responsible Party *(Proposed)* | Blocks Isolated Phase 04D Dev? | Blocks Staging / Prod Deployment? |
|---|---|---|---|---|---|---|
| `PRQ-L3-01` | Private `S3`-compatible object storage & malware scan (`ACT-02` / `INT-05`) for Phase 04D evidence + multi-node avatar migration (`RSK-02`, `DR-12`) | Provisioned bucket, KMS/TLS config, IAM policy, AV engine test (`FR-EVD-03`) | **`INFRASTRUCTURE DEPENDENCY`** | ASTU ICT (`SH-07`) + Owner (`ACT-02`) | **No** *(Uses dev interface mock/local folder)* | **Yes** |
| `PRQ-L3-02` | Distributed Redis store (`NFR-SEC-06`) covering NextAuth login, register, drafts, uploads | Staging multi-replica `429` rate-limit verification | **`INFRASTRUCTURE DEPENDENCY`** | ASTU ICT / DevOps (`SH-07`) | **No** | **Yes** |
| `PRQ-L3-03` | ASTU Campus SMTP TLS Relay (`INT-02` / `REQ-15`) for password recovery (`FR-IAM-04`) & email notices | Verified staging SMTP send + timeout isolation test | **`INFRASTRUCTURE DEPENDENCY`** | ASTU ICT (`SH-07`) | **No** | **Yes** *(Unless email disabled cleanly)* |
| `PRQ-L3-04` | HTTPS TLS reverse proxy, runtime secrets validation (`NFR-SEC-03`, `07`), CSP/HSTS headers (`SEC-09`) | HTTP header assertion & production env check | **`INFRASTRUCTURE DEPENDENCY`** | ASTU ICT / Hosting (`SH-07`) | **No** | **Yes** |

---

### Layer 4 — Production Database Inspection & Backup/Recovery Prerequisites (`DEC-02` / `REQ-18` / `ACT-01`)

| Prereq ID | Prerequisite Description | Required Completion Evidence | Current Status | Responsible Party | Blocks Isolated Phase 04D Dev? | Blocks Atlas Migration / Prod Release? |
|---|---|---|---|---|---|---|
| `PRQ-L4-01` | Resolve Atlas port `27017` network/firewall reachability & IP allowlist (`cluster0.8imbnbu.mongodb.net`) | Read-only connection verified without altering records (`ACT-01`) | **`BLOCKED`** (`ETIMEDOUT` `27017`) | ASTU ICT / DBA (`SH-07`) | **No** | **Yes** |
| `PRQ-L4-02` | Execute read-only inspection of production `evaluations` & `tasks` collections (`DEC-02` steps 1–4) | Anonymized counts, status breakdown, schema inspection report | **`BLOCKED`** | DBA + Owner Oversight (`SH-07`, `SH-08`) | **No** | **Yes** |
| `PRQ-L4-03` | Execute Atlas/mongodump backup & **actual restoration test into isolated staging DB** (`QA-10`) | Restored DB collection checksums & health/smoke verification log | **`BLOCKED` (`UNVERIFIED`)** | ASTU ICT / DBA (`SH-07`) | **No** | **Yes** |
| `PRQ-L4-04` | Staging MongoDB Replica-Set transaction rollback abort test (`RSK-08`) & controlled post-`DEC-02` index sync plan (`DR-07`) | Replica-set abort test (`0` partial docs) & maintenance-window index plan | **`NOT AUTHORIZED`** | Engineering + DBA (`SH-07`, `SH-08`) | **No** | **Yes** |

---

### Layer 5 — Formal Owner Implementation & Release Authorization

| Prereq ID | Gate Title | Required Inputs Prior to Sign-Off | Current Status | Responsible Party | Outcome When Signed |
|---|---|---|---|---|---|
| `PRQ-L5-01` | **Gate 2 — Phase 04D Implementation Authorization** | Closure of Blueprint `v1.1` (done) + HR Validation Package (this package) + `PRQ-L1-02` storage target approval | **`NOT AUTHORIZED — ON HOLD`** | Project Owner (`SH-08`) | Permits isolated local-DB Phase 04D development only. |
| `PRQ-L5-02` | **Gate 3 — Phase 04E Implementation Authorization** | Phase 04D E2E/security verification + `ACT-03` (`pdfkit`/Noto) approval + `HR-DEC-14` (`EVD-DOC-10` specimen) | **`NOT AUTHORIZED — ON HOLD`** | Project Owner (`SH-08`) | Permits Phase 04E analytics & multilingual PDF/CSV build. |
| `PRQ-L5-03` | **Production Deployment & Live Institutional Go-Live Sign-Off** | Layers 1–4 verified (`REQ-01`–`17` confirmed, Tier 3 security headers/Redis/shared avatars complete, `DEC-02`/`ACT-01` backup restore verified) | **`NOT AUTHORIZED — ON HOLD`** | Project Owner (`SH-08`) + ASTU Leadership (`SH-02`) | Authorizes campus production rollout & live cycles. |
