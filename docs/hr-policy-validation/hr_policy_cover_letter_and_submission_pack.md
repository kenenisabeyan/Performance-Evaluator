# ASTU HR Policy & Stakeholder Consultation Submission Pack (`REQ-01`–`REQ-17`)

**Document ID:** `ASTU-EPMS-HRV-08`  
**Version:** `v1.0`  
**Date:** 2026-12-16  
**Authoritative Baseline:** Master Enterprise System Engineering Blueprint `v1.1`  
**Related Validation Artifacts:**
- [hr_policy_requirements_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_requirements_register.md)
- [hr_stakeholder_identification_and_responsibility_matrix.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_stakeholder_identification_and_responsibility_matrix.md)
- [astU_hr_policy_validation_questionnaire.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/astU_hr_policy_validation_questionnaire.md)
- [hr_policy_evidence_and_document_checklist.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_evidence_and_document_checklist.md)
- [hr_policy_decision_log_template.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/hr-policy-validation/hr_policy_decision_log_template.md)

> **Governance Rule:** Nothing in this submission pack pre-fills or assumes any ASTU HR policy decision. Every `REQ-01`–`REQ-17` item remains `PENDING ASTU CONFIRMATION` until completed and signed by authorized ASTU leadership.

---

## 1. Executive Summary Brief (For ASTU Leadership & HR Directorate)

The ASTU Employee Management & Performance Evaluation System (**ASTU-EPMS**) technical platform (Phases 01 through 04E local build) has implemented configurable engines for evaluation templates, cycles, delegated unit scopes, workflow reviews, multi-step approvals, appeals, private evidence attachments, and multilingual (English and Amharic / Ge'ez-script) PDF & CSV reporting.

By strict project governance, **zero institutional evaluation rules have been hardcoded or guessed** by the engineering team. Specifically:
- Grading scales and normalization modes are engine-ready, while official qualitative grading bands remain **unconfigured (`DEC-07`)**.
- Component weightings (e.g., self, supervisor, peer, external import) enforce a strict `100%` sum validation, but official institutional percentages are **unconfigured (`REQ-03`)**.
- Approval workflow steps, appeal windows, student course evaluations (`DEC-08` disabled), statistical anonymity cutoffs (`REQ-17` withheld), and institutional letterheads (`REQ-14`) remain **disabled or withheld** pending written institutional confirmation.

To transition ASTU-EPMS from local verification to an authorized campus pilot (`ACT-04`), ASTU HR, Academic Affairs, Quality Assurance, ICT, and Legal stakeholders are requested to review the enclosed consultation package and supply authoritative policy answers for `REQ-01`–`REQ-17`.

---

## 2. Formal Transmittal / Cover Letter Template

```text
REF:   ASTU-EPMS/HRV/2026-____
DATE:  ____ / ____ / 2026

TO:    Human Resources Directorate, Academic Affairs, Quality Assurance Office,
       and ICT Directorate
       Adama Science and Technology University (ASTU), Adama, Ethiopia

FROM:  ASTU-EPMS Project Owner & Engineering Lead

SUBJECT: Request for Authoritative Institutional HR Policy Confirmation and Evidence
         Submission (REQ-01 through REQ-17) for ASTU-EPMS Launch Readiness

Dear Directors and Committee Members,

The core engineering software for the ASTU Employee Management & Performance Evaluation
System (ASTU-EPMS) has reached local functional completion across employee management,
configurable evaluation cycles, workflow reviews, audit logging, and bilingual (English /
Amharic) PDF and CSV reporting.

To preserve institutional accuracy and avoid embedding unverified rules into university
software, all policy-dependent settings have been kept intentionally unconfigured or locked
disabled. Specifically, institutional confirmation and documentary evidence are requested on
the 17 policy domains (REQ-01 through REQ-17) enclosed in the attached Validation Questionnaire
and Evidence Checklist, covering:

  1. Official staff classifications and template applicability (REQ-01, REQ-13)
  2. Appraisal cadence, calendar format, and mid-cycle transfer/leave rules (REQ-02, REQ-12)
  3. Approved evaluation components, weights, scoring scales, and grading bands (REQ-03..06)
  4. Multi-step approval hierarchy, peer/self visibility, evidence, and appeals (REQ-07..11)
  5. Official transcript branding, notifications, retention, and unit statistics (REQ-14..17)

Please review the attached questionnaire alongside existing approved ASTU HR directives,
Academic Senate guidelines, and Quality Assurance instruments, and designate focal
representatives per the Stakeholder Matrix to participate in the policy resolution workshop.

Confirmed policies will be logged in the Formal HR Decision Log (HR-DEC-01..17) with
referenced source directives prior to configuring pilot evaluation templates and launching
the campus pilot.

Respectfully submitted,

______________________________________
Project Owner — ASTU-EPMS
```

---

## 3. Stakeholder Policy Workshop Meeting Minutes Template

```markdown
# ASTU-EPMS Policy Resolution Session — Meeting Minutes

- **Session ID:** `ASTU-HR-MTG-YYYY-___`
- **Date & Time:** `[YYYY-MM-DD HH:MM UTC+3]`
- **Location / Channel:** `[Room / Online]`
- **Chair:** `[Name, Title, Office]`
- **Recorder:** `[Name, Title]`
- **Agenda Scope:** `[List exact REQ-* items reviewed, e.g., REQ-01..REQ-05]`

## Attendees & Verified Authority
| Name | Office / Directorate | Official Title | Authority Scope (`REQ-*`) | Present (Y/N) |
|---|---|---|---|---|
| `[TBD]` | `[TBD]` | `[TBD]` | `[REQ-...]` | `[Y/N]` |

## Policy Items Discussed & Resolutions
| `REQ` ID | Question Summary | Submitted Reference Document | Agreed Institutional Rule / Resolution | Open Action / Escalation | Owner & Target Date |
|---|---|---|---|---|---|
| `REQ-__` | `[Summary]` | `[Doc Ref / "Not Provided"]` | `[Verbatim approved rule OR "Remains Pending"]` | `[Action]` | `[Name / Date]` |

## Decisions Escalated to Senate / Executive Leadership
- `[List any policy conflicts or Senate-level approvals required]`

## Approval of Minutes
- Chair Signature: _______________________  Date: ____________
- HR Representative Signature: _____________  Date: ____________
```

---

## 4. Formal Policy Resolution Sign-Off Template (`ACT-04` Precondition)

Completion of this sign-off sheet alongside completed `HR-DEC-01` through `HR-DEC-17` entries satisfies Pilot/Production Gate **`G-07` (`ACT-04`)**:

```markdown
# ASTU Institutional HR Policy Configuration Sign-Off

- **Submission Package Version:** `ASTU-EPMS-HRV-08 (v1.0)`
- **Baseline Governance:** `DEC-01` through `DEC-09` Preserved

We certify that the attached HR Policy Decision Log (`HR-DEC-01`..`HR-DEC-17`) and referenced
official ASTU directives accurately represent approved university policy for:
  [ ] Pilot Cohort Only (Scoped Unit Rollout)
  [ ] Institution-Wide Production Launch

| Authority Role | Printed Name & Title | Signature | Date |
|---|---|---|---|
| Director, Human Resources Directorate | | | |
| Representative, Academic Affairs / Senate | | | |
| Representative, Quality Assurance Office | | | |
| Director / Lead, ICT Directorate | | | |
| ASTU-EPMS Project Owner | | | |
```
