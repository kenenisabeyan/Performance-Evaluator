# ASTU HR Policy Decision Log Template

**Document ID:** `ASTU-EPMS-HRV-05`  
**Version:** `v1.1` (`2026-12-19` — Aligned to Workstream 01 Status Taxonomy)  
**Date:** 2026-12-19 *(Baseline `v1.0` 2026-12-15 preserved)*  
**Authoritative Baseline:** Master Blueprint `v1.1`, Commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`)  
**Usage Rule:** Every confirmed institutional policy answer **must** be recorded using the structured record below and backed by verified documentation listed in [hr_policy_evidence_and_document_checklist.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_evidence_and_document_checklist.md). Do **not** populate `Confirmed Institutional Decision` or change status to `FORMALLY CONFIRMED` without physical/documentary proof.

---

## 1. Standard Formal Decision Record Template

Copy this block for every confirmed institutional resolution (`HR-DEC-01` through `HR-DEC-17`, or sub-decisions per employee category):

```markdown
### Decision Record: `HR-DEC-YYYY-NNN`
- **Related `REQ` ID:** `REQ-XX`
- **Related Blueprint `v1.1` IDs:** `[FR-*, BR-*, DR-*, REP-*]`
- **Question Being Resolved:** `[Exact consultation question from ASTU HR Questionnaire]`
- **Current Decision Status:** `PENDING INSTITUTIONAL RESPONSE` *(Valid statuses: `PENDING INSTITUTIONAL RESPONSE`, `EVIDENCE RECEIVED — NOT YET VERIFIED`, `UNDER INSTITUTIONAL REVIEW`, `FORMALLY CONFIRMED`, `REQUIRES OWNER ACCEPTANCE`, `BLOCKED`, `NOT APPLICABLE — WITH DOCUMENTED AUTHORIZATION`)*
- **Confirmed Institutional Decision:** `[PENDING — DO NOT POPULATE WITHOUT AUTHORITATIVE EVIDENCE]`
- **Supporting Document or Evidence:** `[Document title, issuing authority, reference/version, archive link — NEVER fabricate]`
- **Responsible Confirming Authority:** `[Full Name, Official Title, Office/Committee, Verified Authority Basis]`
- **Confirmation Date:** `[YYYY-MM-DD or PENDING]`
- **Effective Date (if applicable):** `[YYYY-MM-DD or N/A]`
- **Scope and Exceptions:** `[e.g., Academic vs Administrative vs Contract/Probation, or explicit carve-outs]`
- **Dependencies:** `[DEC-01..09, ACT-01..04, Layer 1..5, Other REQ-*]`
- **Owner Acceptance Status:** `OWNER REVIEW REQUIRED` *(Verified against DEC-01..09 & system feasibility prior to config/implementation)*
```

---

## 2. Master Pre-Consultation Decision Log Index (`REQ-01`–`REQ-18`)

All institutional policy records below remain strictly **`PENDING INSTITUTIONAL RESPONSE`** (and **`REQ-18` / `DEC-02`** remains **`BLOCKED`**) as of `2026-12-19`.

| Record ID | Related `REQ` ID | Question Being Resolved | Confirmed Institutional Decision | Supporting Document / Evidence | Confirming Authority | Confirm Date / Effective Date | Scope & Exceptions | Dependencies | Status | Owner Acceptance Status |
|---|---|---|---|---|---|---|---|---|---|---|
| `HR-DEC-01` | `REQ-01` | Official ASTU employee categories & template applicability | `[PENDING]` | `EVD-DOC-01` `[PENDING]` | ASTU HR *(Proposed)* | `[PENDING]` | `[PENDING]` | Foundational for `REQ-03/05/07/13` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-02` | `REQ-02` | Appraisal cycle cadence, cutoff windows & date calendar | `[PENDING]` | `EVD-DOC-02` `[PENDING]` | ASTU HR / Academic Affairs *(Proposed)* | `[PENDING]` | `[PENDING]` | `REQ-01`, `L10N-04` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-03` | `REQ-03` | Official components, percentage weights (`100%`) & missing-component rule | `[PENDING]` | `EVD-DOC-03` `[PENDING]` | ASTU HR / Senate *(Proposed)* | `[PENDING]` | `[PENDING]` | `REQ-01`, `REQ-06`, `BR-10` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-04` | `REQ-04` | Rating scale, normalization formula, rounding & grading bands | `[PENDING]` *(Engine `DEC-06/07` ready)* | `EVD-DOC-04` `[PENDING]` | ASTU HR / QA / Senate *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-06`, `DEC-07`, `REQ-03` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-05` | `REQ-05` | Official criterion catalogs & custom-goal setting rules | `[PENDING]` | `EVD-DOC-03` `[PENDING]` | ASTU HR / Unit Leads *(Proposed)* | `[PENDING]` | `[PENDING]` | `REQ-01`, `REQ-03`, `BR-18` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-06` | `REQ-06` | Student course evaluation authorization & Registrar/SIS scope | `[PENDING]` *(Locked disabled by `DEC-08`)* | `EVD-DOC-05` `[PENDING]` | Academic VP / QA / Registrar *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-08`, `INT-06`, `BR-13` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-07` | `REQ-07` | Multi-step review & approval hierarchy per unit tier | `[PENDING]` *(3 roles locked by `DEC-01`)* | `EVD-DOC-06` `[PENDING]` | ASTU HR / Leadership *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-01`, `BR-15`, `BR-17` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-08` | `REQ-08` | Peer eligibility, rater bounds & anonymity threshold `N` | `[PENDING]` *(Anon default by `DEC-03`)* | `EVD-DOC-07` `[PENDING]` | ASTU HR / QA *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-03`, `REQ-03`, `BR-21` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-09` | `REQ-09` | Blind self-evaluation, comment visibility, release timing & ack | `[PENDING]` *(Safe blind default active)* | `EVD-DOC-07` `[PENDING]` | ASTU HR / Legal *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-03`, `REQ-08`, `FR-ESS-04` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-10` | `REQ-10` | Evidence criteria, allowed MIME formats, MB quotas & storage (`ACT-02`) | `[PENDING]` *(Private model by `DEC-04`)* | `EVD-DOC-08` `[PENDING]` | ASTU HR & ICT *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-04`, `ACT-02`, `INT-05` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-11` | `REQ-11` | Revision rounds, appeal window duration, adjudicator & amendment policy | `[PENDING]` *(Appeals locked off by `DEC-09`)* | `EVD-DOC-09` `[PENDING]` | ASTU HR / Legal / Leadership *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-09`, `BR-14`, `DR-09` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-12` | `REQ-12` | Mid-cycle unit transfer, leave (`on_leave`/`suspended`) & separation rules | `[PENDING]` | `EVD-DOC-02` `[PENDING]` | ASTU HR / Legal *(Proposed)* | `[PENDING]` | `[PENDING]` | `BR-16`, `FR-EVL-10` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-13` | `REQ-13` | Probationary, contract & temporary staff tenure eligibility | `[PENDING]` | `EVD-DOC-01` `[PENDING]` | ASTU HR / Legal *(Proposed)* | `[PENDING]` | `[PENDING]` | `REQ-01`, `REQ-02` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-14` | `REQ-14` | Official transcript format, letterhead, signatures & EN/AM/OM scope | `[PENDING]` *(Server `pdfkit` by `DEC-05`)* | `EVD-DOC-10` `[PENDING]` | ASTU HR / Leadership / Registrar *(Proposed)* | `[PENDING]` | `[PENDING]` | `DEC-05`, `ACT-03`, `L10N-01..03` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-15` | `REQ-15` | Notification events, email SMTP (`INT-02`), reminders & escalations | `[PENDING]` | `EVD-DOC-11` `[PENDING]` | ASTU HR & ICT *(Proposed)* | `[PENDING]` | `[PENDING]` | `INT-02`, `REQ-02` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-16` | `REQ-16` | Statutory retention years, archival lock & closed-cycle amendment rules | `[PENDING]` | `EVD-DOC-12` `[PENDING]` | Legal / Records / HR *(Proposed)* | `[PENDING]` | `[PENDING]` | `NFR-PRV-03`, `GOV-07` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `HR-DEC-17` | `REQ-17` | Executive KPI specs & minimum group anonymity threshold `N` | `[PENDING]` | `EVD-DOC-13` `[PENDING]` | ASTU HR / QA / Leadership *(Proposed)* | `[PENDING]` | `[PENDING]` | `REP-04`, `REP-05`, `FR-ORG-05` | `PENDING INSTITUTIONAL RESPONSE` | `REQUIRES OWNER ACCEPTANCE` |
| `DB-DEC-18` | **`REQ-18` (`DEC-02`)** | Legacy MongoDB Atlas `Evaluation`/`Task` disposition & restore drill | **`[BLOCKED — ZERO ATLAS ACCESS]`** | `EVD-DOC-14` `[BLOCKED]` | ICT / DBA + Owner | `[BLOCKED]` | Production `evaluations` & `tasks` | `DEC-02`, `ACT-01`, `DR-06` | **`BLOCKED`** | **`REQUIRES OWNER ACCEPTANCE`** |
