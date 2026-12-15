# ASTU Requirements Validation & Policy Gap Analysis Report (Framework)

**Document ID:** `ASTU-EPMS-HRV-06`  
**Version:** `v1.0` *(Pre-Consultation Baseline — Zero Fabricated Validation Findings)*  
**Date:** 2026-12-15  
**Authoritative Baseline:** Master Blueprint `v1.1` ([docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/))  
**Purpose:** Structured reconciliation framework used after ASTU stakeholder consultation to compare official institutional responses (`HR-DEC-01`–`HR-DEC-17`) against Master Blueprint `v1.1` without fabricating results prior to submission of verified evidence.

---

## 1. Current Baseline Summary (Pre-Consultation State)

| Validation Category | Current Count | Baseline Truth |
|---|---|---|
| **`CONFIRMED BY ASTU`** | **0** (`REQ-01`–`REQ-17`) | No signed ASTU HR policy evidence has been submitted yet; zero rules assumed. |
| **`PARTIALLY CONFIRMED`** | **8** (`REQ-04`, `06`, `07`, `08`, `09`, `10`, `11`, `14`) | Owner architectural guardrails (`DEC-01`, `DEC-03`–`DEC-09`) are implemented/enforced (`VERIFIED FACT`), while institutional policy parameters remain `PENDING ASTU CONFIRMATION`. |
| **`PENDING ASTU CONFIRMATION`** | **9** (`REQ-01`, `REQ-02`, `REQ-03`, `REQ-05`, `REQ-12`, `REQ-13`, `REQ-15`, `REQ-16`, `REQ-17`) | Fully awaiting ASTU HR, Academic Affairs, Legal, QA, and ICT directives + documentary evidence (`EVIDENCE REQUESTED`). |
| **`CONFLICTING EVIDENCE`** | **0** *(Framework Ready)* | Used during reconciliation if legacy appraisal practice, unit rules, and HR directives contradict each other. |
| **`BLOCKED` (`DEC-02` / `ACT-01`)** | **1** (`REQ-18`) | Production Atlas inspection and backup restoration verification remain blocked (`ETIMEDOUT` `27017` / unverified restore). |

---

## 2. Confirmed Requirements *(Populated Only After Verification)*

| Decision ID | Related `REQ` ID | Confirmed Summary | Verified Evidence Ref | Blueprint `v1.1` Alignment Status |
|---|---|---|---|---|
| *None yet* | — | *Awaiting physical/signed evidence from ASTU HR consultation.* | `hr_policy_evidence_and_document_checklist.md` | *Zero unverified assumptions permitted.* |

---

## 3. Partially Confirmed Requirements (Owner Baselines Active vs HR Input Pending)

| `REQ` ID | Owner Baseline Already Confirmed (`DEC-*` — `VERIFIED FACT`) | Missing Institutional Policy Component (`PENDING ASTU CONFIRMATION`) | Blueprint `v1.1` Impact |
|---|---|---|---|
| `REQ-04` | Configurable `normalizationMode` (`DEC-06`) & empty `performanceBands: []` (`DEC-07`) implemented in `scoringEngine.js`. | Official rating scale labels, normalization selection, rounding precision, and `[0, 100]` band boundaries. | `FR-EVL-02`, `BR-12`, `BR-19`. |
| `REQ-06` | `enableStudentEvaluation: false` & `external_import` locked `422` (`DEC-08`). | Written Senate/Academic VP/QA/Registrar approval (or permanent exclusion) and Registrar/SIS integration contract. | `FR-EVL-03`, `BR-13`, `INT-06`. |
| `REQ-07` | 3-role cap (`admin`, `team-leader`, `employee`) & server-side delegated unit scope locked (`DEC-01`). | Exact `approvalChainTemplate` per staff track and unit tier (`Department`, `College`, `Directorate`). | `FR-IAM-05`, `FR-EVL-09`, `BR-15`. |
| `REQ-08` | Strictly anonymous peer evaluation default & `minPeersForAggregate` gate implemented (`DEC-03`). | Official peer pairing eligibility, min/max raters, upward feedback decision, and cutoff `N`. | `FR-REP-04`, `BR-21`, `REP-05`. |
| `REQ-09` | Blind self-evaluation masking (`true`) & pre-release score withholding active (`DEC-03`). | Final comment vs score disclosure timing and mandatory employee acknowledgment rule (`FR-ESS-04`). | `FR-ESS-04`, `FR-EVL-08`, `SEC-04`. |
| `REQ-10` | Non-public private `EvaluationEvidence` storage architecture specified (`DEC-04`). | Official criterion evidence requirements, MIME allowlist, MB quotas, and ICT private storage target (`ACT-02`). | `FR-EVD-01..05`, `DR-11`, `INT-05`. |
| `REQ-11` | `appealConfig` locked disabled (`{ enabled: false, windowDays: null }`) (`DEC-09`). | Authorization of appeals, exact day window, adjudicating authority, and amendment policy. | `FR-EVL-11`, `BR-14`, `DR-09`. |
| `REQ-14` | Phase 04E `pdfkit` + Noto Sans Ethiopic server rendering architecture accepted (`DEC-05`). | Official printed transcript specimen, letterhead/contact metadata, signatures, and EN/AM/OM language scope (`ACT-03`). | `FR-REP-05`, `REP-06`, `L10N-01..03`. |

---

## 4. Conflicting Institutional Policies Reconciliation Protocol (`CONFLICTING EVIDENCE`)

When stakeholder submissions conflict (for example, between a College form and Central HR circular, or between historic legacy `70/15/15` habits and new directives), record the discrepancy here instead of resolving informally:

| Conflict ID | `REQ` ID(s) | Conflicting Sources | Nature of Policy Conflict | Proposed Ruling Body *(Pending ASTU)* | Owner Escalation Needed? | Resolution Status |
|---|---|---|---|---|---|---|
| `[TEMPLATE]` | `REQ-XX` | `[Source A vs Source B]` | `[Describe exact contradiction without guessing winner]` | `[University Leadership / Legal / HR]` | `[Yes/No]` | `CONFLICTING EVIDENCE` |

---

## 5. Missing Evidence & Unresolved Decisions Summary

All **13 HR/ICT evidence bundles** (`EVD-DOC-01` through `EVD-DOC-13`) in [hr_policy_evidence_and_document_checklist.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_evidence_and_document_checklist.md) remain **`EVIDENCE REQUESTED`**, leaving all **17 institutional requirements (`REQ-01`–`REQ-17`)** unresolved (`PENDING ASTU CONFIRMATION` or `PARTIALLY CONFIRMED`), while **`EVD-DOC-14` / `REQ-18` (`DEC-02`)** remains **`BLOCKED`**.

---

## 6. Technical Implications Against Blueprint `v1.1` (`VERIFIED FACT`)

1. **No Policy Assumptions in Existing Code:** Because Phases 04B/04C enforce `performanceBands: []`, `approvalChainTemplate: []`, `appealConfig.enabled: false`, `enableStudentEvaluation: false`, and `minPeersForAggregate: null`, cycles requiring those policies safely fail validation (`422`) until configured from ratified HR records.
2. **Isolated Technical Development vs Institutional Launch (`COR-BP-04`):** Policy-agnostic Phase 04D workflow infrastructure (`/submit`, `/approve-step`, `/override`, `EvidenceStorageProvider`, `Notification` inbox) *can* be verified cleanly in isolated test environments once Gate 2 Owner Authorization is granted, **without** waiting for all 17 ASTU policy numbers—whereas configuring live ASTU cycles strictly waits on `REQ-01`–`REQ-17`.
3. **Pre-Production Legacy Cleanups:** Legacy placeholder stationery (`AUD-15` fake phone/email in `employee-result`) and broken stubs (`admin/reports`, `peer-and-self-report`, `forgot-password`) remain flagged for Phase 04D/04E remediation alongside official `REQ-14` assets (`ACT-03`).

---

## 7. Triggers Requiring Formal Owner Review (`OWNER REVIEW REQUIRED`)

Any institutional consultation outcome below automatically escalates to **`OWNER REVIEW REQUIRED`** before technical design updates or configuration changes occur:
1. Any request by ASTU to introduce a **4th authentication role** (violates `DEC-01` unless formally amended by Owner).
2. Formal authorization to **enable student course evaluations** (`REQ-06` / `DEC-08` -> requires reviewing `INT-06` security boundaries).
3. Request to serve evaluation evidence via unauthenticated or public URLs (conflicts with `DEC-04`).
4. Any appeal or executive override rule allowing retroactive mutation of original finalized scores instead of append-only amendment records (`BR-20`, `DR-09`, `DEC-09`).
5. ICT selection of storage infrastructure (`ACT-02`), bilingual PDF library dependencies (`ACT-03`), or completion of MongoDB Atlas `DEC-02` / `REQ-18` (`ACT-01`).
