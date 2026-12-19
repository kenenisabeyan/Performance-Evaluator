# ASTU-EPMS Pilot Rollout Plan & Production Acceptance Gates (`G-01`–`G-13`)

**Document ID:** `ASTU-EPMS-REL-01`  
**Version:** `v1.0`  
**Date:** 2026-12-19 (Updated from 2026-12-16)  
**Governance Baseline:** Approved Phase 04A `v2.0`, Master Blueprint `v1.1`, Phases 01–04D Closed, **`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`** (`6696093`). Production Launch remains **`NOT AUTHORIZED`**.

---

## 1. Controlled Campus Pilot Plan (Post-Gate 1–9 Prerequisite Satisfaction)

A campus pilot **must not** begin until `DEC-02` (`ACT-01`), Pilot Infrastructure (`ACT-02`), and ASTU HR Pilot Cohort Policy Confirmation (`REQ-01`..`REQ-17` for selected pilot units) are signed by authorized stakeholders.

| Pilot Stage | Objective & Scope | Entry Criteria | Operational Safeguards | Observable Exit Criteria |
|---|---|---|---|---|
| **Stage P1 — Pilot Environment Bring-Up** | Provision isolated staging/pilot Atlas DB (or restored verified copy), S3 bucket, ClamAV daemon, Redis REST, and HTTPS proxy | Gates `G-01`..`G-06`, `G-08`, `G-09`, `G-10`, `G-11` passed | Strict DB isolation from live student/legacy records; `ENABLE_HSTS=true`; daily snapshot verified | `/api/health` green (`pingOk: true`, `replicaSet: true`, `object_storage`, `clamav_tcp`) |
| **Stage P2 — HR Policy Configuration Dry-Run** | Encode signed pilot unit `EvaluationTemplate` + `EvaluationCycle` + approval chain using HR-DEC records | `G-07` signed for pilot unit(s) | Mandatory template `/dry-run` simulation & Owner sign-off before opening live cycle | 100% scoring/normalization/weight dry-runs match ASTU HR manual hand calculations |
| **Stage P3 — Scoped Campus Pilot (1–2 Units)** | Execute 1 end-to-end pilot evaluation cycle across `[1 Academic + 1 Non-Academic unit TBD by ASTU]` | P1 + P2 passed; pilot user training completed | Pilot feedback channel; audit log monitoring; appeal feature enabled only if `DEC-09` approved | >=90% completion without severity-1 defects; zero cross-unit leaks; PDF/CSV transcripts verified by HR |
| **Stage P4 — Go/No-Go Expansion Decision** | Review pilot metrics, security logs, and HR usability feedback | P3 completed + retrospective report reviewed | Owner + HR + ICT final approval gate (`G-13`) | Formal Owner Go-Live Authorization |

---

## 2. Master Production Acceptance Gate Matrix (`G-01`–`G-13`)

Every gate below is strictly **Mandatory (`BLOCKING`)** for campus production go-live unless explicitly deferred by written Owner waiver.

| Gate ID | Gate Name | Required Evidence | Responsible Party | Current Status (2026-12-16) | Blocker / Dependency | Approval Authority |
|---|---|---|---|---|---|---|
| **G-01** | Core Local Software Quality (`Lint`, `Test`, `Build`) | Zero ESLint errors, 100% automated suites passing on isolated `mongod`, `next build` exit `0` | Engineering Team | **VERIFIED PASSED (`0` ESLint errors / 1 pre-existing warning, `97/97` tests across `11/11` suites, `86/86` routes, `10/10` Chrome E2E)** | None (`6696093`) | Owner / Tech Reviewer |
| **G-02** | Phase 04E Independent Security & Functional Review | Independent read-only code & test review of PDFKit (`DEF-04E-01`), CSV injection guards, analytics privacy, `SEC-04E-01`–`SEC-04E-05` | Independent Reviewer | **VERIFIED PASSED (`Verdict A` — `PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED` at `6696093`)** | Closed `2026-12-19` | Project Owner |
| **G-03** | Production Dependency Vulnerability Remediation | Upgrade/mitigate `npm audit --omit=dev` advisories (`next`, `mongoose`, `mongodb`, `next-auth`, `nodemailer`, `sharp`, `jsonwebtoken`) cleanly verified by re-test | Engineering + DevSecOps | **VERIFIED IN CODE (`found 0 vulnerabilities` at `6696093`)** | Preserved caveat: `next-auth` optional `nodemailer` peer mismatch & staging deploy re-audit required | Owner & Security Lead |
| **G-04** | Atlas Connectivity & Legacy `evaluations`/`tasks` Read-Only Inspection (`DEC-02` / `ACT-01`) | Completed [inspect-atlas-readonly.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/scripts/inspect-atlas-readonly.mjs) output + schema reconciliation report | ICT / DBA + Engineering | **`BLOCKED`** *(TCP `:27017` `ETIMEDOUT`)* | Network allowlist / active cluster state from ICT/DBA | Owner + DBA |
| **G-05** | Verified Backup & Restoration Drill (`DEC-02` Part 4.2) | Snapshot restored to isolated target + row counts + index parity + login/query smoke check | ICT / DBA | **`BLOCKED`** *(Unverified)* | `G-04` Atlas access + executed restore drill | Owner + DBA |
| **G-06** | Production Index Governance & Controlled Rollout (`autoIndex: false`) | Explicit out-of-band index build plan validated against restored backup copy; verified zero unintended index drops | DBA + Engineering | **BLOCKED BY G-04/G-05** | Restored test target & `DEC-02` reconciliation | Owner + DBA |
| **G-07** | Authoritative ASTU HR Policy Confirmation (`REQ-01`–`REQ-17` / `ACT-04`) | Signed `HR-DEC-01`..`17` decision records + official ASTU directives / Senate rules + [hr_policy_cover_letter_and_submission_pack.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_cover_letter_and_submission_pack.md) | ASTU HR, Academic Affairs, QA, Legal | **`PENDING ASTU CONFIRMATION`** | Official ASTU stakeholder consultation | ASTU Leadership & Owner |
| **G-08** | Private S3-Compatible Object Storage Provisioning (`ACT-02`) | Live private bucket + IAM credentials + `put/head/get/delete` smoke check via `S3ObjectStorageAdapter` | ASTU ICT Infrastructure | **NOT PROVISIONED** *(Adapter code ready)* | S3/MinIO server & bucket provisioning | ICT Lead & Owner |
| **G-09** | Production Malware Scanner Provisioning (`ACT-02`) | Live `clamav_tcp` daemon or `http_webhook` scanner returning `clean` & rejecting EICAR signature | ASTU ICT Security / Ops | **NOT PROVISIONED** *(Adapter code ready; prod fails closed)* | ClamAV / AV container deployment | ICT Security & Owner |
| **G-10** | Distributed Redis Rate Limiter & SMTP Provisioning (`INT-02`) | Live Redis REST endpoint enforcing multi-node 429 limits; live SMTP relay verified via test password-reset mail | ASTU ICT Infrastructure | **NOT PROVISIONED** *(Adapters code ready; disabled safely)* | Redis + authenticated SMTP credentials | ICT Lead |
| **G-11** | HTTPS Reverse Proxy, TLS Certificate, HSTS & Monitoring | Valid TLS 1.2+/1.3 cert on `epms.astu.edu.et`, `ENABLE_HSTS=true`, `NEXTAUTH_URL=https://...`, `/api/health` alerting active | ASTU ICT DevOps | **NOT PROVISIONED** *(Headers & cookie code ready)* | Domain DNS, TLS certificate, reverse proxy deploy | ICT DevOps & Owner |
| **G-12** | Bilingual Amharic/English Official Template & Letterhead Approval (`REQ-14`) | Official ASTU HR approval of PDFKit layout, Noto Sans/Ethiopic rendering, official logos/seals, and signature blocks (`ACT-03`) | ASTU HR + Leadership | **PENDING ASTU REVIEW** *(Base bilingual PDFKit layout working)* | `REQ-14` institutional sign-off | ASTU HR & Owner |
| **G-13** | Formal Pilot Execution & Owner Production Go-Live Sign-Off | Completed Pilot Stages P1–P3 + final incident/audit/performance review | All Stakeholders + Owner | **ON HOLD** | Closure of `G-01` through `G-12` | Project Owner |

---

## 3. Official 8-Stage Institutional Launch Progression (`Part 6.3`)

| # | Launch Stage | Acceptance Requirement | Current Status | Blocking Prerequisite |
|---|---|---|---|---|
| **1** | **Local development complete** | Phase 01–04E code, PDFKit/CSV, analytics, security headers, S3/AV/Redis/SMTP/Reset modules built locally | **COMPLETE** | None |
| **2** | **Technical verification complete** | Zero ESLint errors, full test suites passing (`npm test`), clean `next build`, Chrome E2E pass, and independent Gate `G-02`/`G-03` sign-off | **COMPLETE (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED` at `6696093`)** | Deploy-time re-audit + technical caveats preserved |
| **3** | **Institutional policy validation complete** | Written ASTU confirmations logged across `REQ-01`–`REQ-17` (`HR-DEC-01`..`17`) & letterhead sign-off (`REQ-14`) | **`PENDING ASTU CONFIRMATION`** | Stakeholder policy workshop & sign-off (`G-07`, `G-12`) |
| **4** | **Infrastructure ready** | Provisioned S3 private bucket, ClamAV/AV scanner, Redis REST, SMTP relay, HTTPS TLS proxy, & Atlas `:27017` + restore drill | **`BLOCKED / NOT PROVISIONED`** | ASTU ICT/DBA execution (`G-04`..`G-06`, `G-08`..`G-11`) |
| **5** | **Staging acceptance complete** | Production build validated end-to-end against Atlas staging replica-set + S3 + AV + Redis + TLS proxy | **NOT STARTED** | Stages 2, 3, and 4 |
| **6** | **ASTU pilot authorized** | Explicit written Owner & ASTU HR sign-off specifying authorized pilot unit(s) & cohort duration | **ON HOLD** | Stage 5 completion |
| **7** | **Pilot completed and evaluated** | Live pilot execution across selected ASTU unit(s), completion >=90%, zero P0/P1 findings, HR scorecard sign-off | **ON HOLD** | Stage 6 execution |
| **8** | **Production launch authorized** | Formal campus-wide Go-Live Owner authorization (`G-13`) | **NOT AUTHORIZED** | Stage 7 pilot acceptance |
