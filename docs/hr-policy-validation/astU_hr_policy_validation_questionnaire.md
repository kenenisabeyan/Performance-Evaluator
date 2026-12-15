# ASTU HR Policy & Institutional Requirements Validation Questionnaire

**Document ID:** `ASTU-EPMS-HRV-03`  
**Version:** `v1.0`  
**Date:** 2026-12-15  
**Audience:** ASTU Human Resources Directorate, University Leadership, Academic & Administrative Unit Representatives, Quality Assurance, Legal Counsel, and ICT Directorate  
**Authoritative Baseline:** Master Blueprint `v1.1` (`REQ-01`–`REQ-17`; `DEC-01`–`DEC-09`)

---

## Instructions for ASTU Respondents

Thank you for contributing to the **ASTU Employee Management & Performance Evaluation System (ASTU-EPMS)**.

The software platform is built to be **policy-configurable**—meaning it will follow ASTU's official HR regulations, forms, scoring scales, approval paths, and confidentiality rules rather than forcing fixed assumptions. Because institutional policies must come from official university authority, engineering has left all official policy weights, grading bands, timelines, and approval chains unconfigured until your offices confirm them.

**How to complete this questionnaire:**
1. Answer only the sections within your office's official mandate. Mark `"Refer to [Office]"` if another unit holds authority.
2. Please **attach supporting documents** (existing appraisal forms, HR directives, circulars, organizational charts, grading tables, and official transcript letterheads) wherever available.
3. If an official policy does not yet exist or is under revision, write **"Pending Senate/HR Approval"** rather than guessing a temporary rule.
4. *(Note on Legacy Database `REQ-18` / `DEC-02`: Inspection and backup verification of existing production database records is an ICT/DBA & Owner infrastructure gate handled separately from HR policy questions.)*

---

## Section A — Employee Groups & Evaluation Schedule (`REQ-01`, `REQ-02`, `REQ-13`)

**Q1 (`REQ-01` — Staff Categories):**  
What are the official employee classifications used for performance evaluation at ASTU (for example, Academic/Teaching, Research, Administrative/Support, Technical/Laboratory, Executive/Leadership)? Please provide the official staff classification directive or HR category table and clarify whether different groups use completely separate evaluation forms.

**Q2 (`REQ-02` — Appraisal Cycles & Calendar):**  
How many formal evaluation cycles occur per year for each staff classification (e.g., annual, semester-based, biannual)? For each cycle, what are the official opening dates, goal-setting windows, submission deadlines, review windows, and close dates?

**Q3 (`REQ-02` / `L10N-04` — Official Calendar & Deadlines):**  
Should institutional cycle dates and formal evaluation reports display Gregorian dates, Ethiopian Calendar dates (`ዓ.ም.`), or both? How should system cutoffs apply in `Africa/Addis_Ababa` (`UTC+3`)?

**Q4 (`REQ-13` — Probationary, Contract & Temporary Staff):**  
How long is the official probationary period per staff category, and do probationary, temporary, or fixed-term contract employees undergo a separate evaluation schedule, minimum length-of-service eligibility rule (in days/months), or simplified form?

---

## Section B — Evaluation Structure, Criteria, Weights & Scoring (`REQ-03`, `REQ-04`, `REQ-05`, `REQ-06`)

**Q5 (`REQ-03` — Evaluation Components & Exact Weightings):**  
For each staff category (`Q1`), which evaluation components apply (e.g., Self-Evaluation, Peer Review, Immediate Supervisor / Team Leader Evaluation, Committee Review, or External/Student Evaluation), and what is the **exact percentage weight** (must total `100%`) assigned to each? *(Please attach existing evaluation forms or directives.)*

**Q6 (`REQ-03` — Missing Component Rules):**  
If a required evaluation component cannot be completed for an eligible employee (for instance, an employee has no peers in a small unit), how should the final score be handled: (a) mark the cycle incomplete until resolved, (b) redistribute/renormalize weights across completed components, or (c) record `0` for the missing component?

**Q7 (`REQ-05` — Institutional Criteria & Custom Personal Goals):**  
Please provide the official evaluation criteria/competency checklists (with sub-weights) for every staff category. Additionally, are employees allowed or required to propose custom individual goals/KPIs at the start of a cycle—and if yes, what percentage of the total score may custom goals represent, and who must approve them before work begins?

**Q8 (`REQ-04` — Rating Scale, Normalization & Rounding Rules):**  
What official numeric rating scale (e.g., `1–4`, `1–5`, `0–100`) and descriptive labels (e.g., Poor through Outstanding) does ASTU use? When converting scores onto a `0–100` percentage scale, should a minimum score of `1` on a `1–5` scale equal `20%` (`raw / max`) or `0%` (`(raw - min) / (max - min)`), and to how many decimal places should scores be rounded?

**Q9 (`REQ-04` — Official Performance Grading Bands):**  
Does ASTU classify final scores into named performance bands (for example, Outstanding / Very Good / Good / Satisfactory / Unsatisfactory)? If yes, please attach the official table showing exact minimum/maximum score boundaries, whether boundaries are inclusive/exclusive, and whether bands differ across academic vs administrative staff.

**Q10 (`REQ-06` — Student Course Evaluation Policy — `DEC-08` Gate):**  
Are student course evaluations formally approved to count inside academic staff HR evaluations (not solely standalone teaching QA)? If yes, please confirm: (a) who holds joint approval authority (Academic VP / Senate / QA / Registrar), (b) component weight, (c) which courses/ranks participate, (d) minimum student response rate, and (e) whether verified aggregate figures come from the Academic Registrar/SIS.

---

## Section C — Approval Workflow, Peer Review, Visibility & Mid-Cycle Changes (`REQ-07`, `REQ-08`, `REQ-09`, `REQ-12`)

**Q11 (`REQ-07` — Approval Hierarchy Across Units):**  
Starting from an employee's immediate supervisor or team leader through Department Head, School/College Dean, Administrative Director, Committee, and Central HR, what is the exact step-by-step approval and calibration sequence for each staff group? Clarify whether higher-level reviewers only approve/return evaluations or are authorized to adjust scores, and how self-approval conflicts are handled when a manager/leader is evaluated.

**Q12 (`REQ-08` — Peer Evaluation Selection & Anonymity Threshold):**  
Who selects peer evaluators (immediate supervisor, department committee, HR, or employee nomination), what is the minimum and maximum number of peer evaluators per employee, is upward feedback (subordinates evaluating leaders) used, and what is the **minimum number of completed peer submissions (`N`)** required before an aggregate peer score can be displayed without revealing an individual rater?

**Q13 (`REQ-09` — Confidentiality & Score Visibility Timing):**  
Confirm ASTU's confidentiality rules across the evaluation lifecycle:
1. Should an employee's self-evaluation remain hidden from supervisors/managers until the employee submits (or until supervisor review is submitted), or remain visible early?
2. Should peer evaluator identities and timestamps remain strictly hidden from evaluated employees?
3. When should numeric component totals and written comments become visible to the evaluated employee (immediately per step, or only after final HR/leadership release), and must employees formally acknowledge receipt of finalized results?

**Q14 (`REQ-12` — Mid-Cycle Transfers, Leaves & Separations):**  
What evaluation rules apply when an employee:
- Transfers to a different department/team or receives a new supervisor partway through an active evaluation period (e.g., stays evaluated by the previous unit, switches to the new unit, or requires minimum days in the unit)?
- Is on study leave, sabbatical, maternity/medical leave, unpaid leave, or suspension?
- Retires, resigns, or separates before cycle closing?

---

## Section D — Evidence Attachments, Appeals, Notifications & Records Retention (`REQ-10`, `REQ-11`, `REQ-15`, `REQ-16`)

**Q15 (`REQ-10` — Documentary Evidence & ICT Storage Policies):**  
Which appraisal criteria require supporting documentary proof (e.g., research publications, teaching portfolios, project deliverables, training certificates)? What file formats (e.g., PDF, DOCX, JPG/PNG), per-file MB size limits, and total storage limits per employee/cycle does ASTU authorize—and for ICT Directorate, what private storage environment (`S3`-compatible server/cloud bucket or dedicated private volume) and malware scanner are approved?

**Q16 (`REQ-11` — Pre-Approval Revisions & Post-Finalization Appeals):**  
Describe both stages of disagreement resolution:
1. **Before Final Approval:** When a reviewer finds a submitted draft incomplete or disputed, how many revision cycles are permitted and within what timeframe?
2. **After Finalization:** Are employees permitted to file a formal post-finalization appeal? If yes, within how many calendar or working days after result release, on what valid grounds, who is authorized to adjudicate the appeal (person/committee excluding original evaluators), and must the original finalized score remain recorded alongside any approved amendment?

**Q17 (`REQ-15` — Notifications, Email Relay & Reminders):**  
What events require formal employee/manager notification (cycle launch, goal approval, revision request, pending deadline, final result release)? Should notifications be delivered via the system inbox only, or also sent via official `@astu.edu.et` email (`INT-02` SMTP relay)—and how many days before deadlines should reminders (or overdue escalations) trigger?

**Q18 (`REQ-16` — Retention Periods, Disposal & Closed-Cycle Corrections):**  
For legal and statutory compliance, how many years must ASTU retain completed evaluations, uploaded evidence files, employee assignment histories, appeal files, and system audit logs? Once an evaluation cycle is officially closed, under what extraordinary executive/legal authority (if any) may historical results be annotated or reopened?

---

## Section E — Printed Transcripts, Multilingual Scope & Executive Analytics (`REQ-14`, `REQ-17`)

**Q19 (`REQ-14` — Official Printed Transcript Format & Language Policy):**  
Please provide an official specimen (or layout specification) of ASTU's printed evaluation report/transcript, including:
1. Authorized university name, logo/crest, official contact details (phone/email/address/P.O. Box), and signature blocks.
2. Whether official transcripts must be printed in English, Amharic (`Ge'ez`), or bilingual Amharic/English.
3. Whether the web user interface itself (`L10N-01`) must operate in English only or also offer Amharic and/or Afaan Oromoo translations.

**Q20 (`REQ-17` — Executive Analytics KPIs & Small-Unit Anonymity Threshold):**  
What management reports and KPI summaries should HR, Deans, and Department Leaders view (e.g., completion rates, performance band distributions, year-over-year trends), and what is the **minimum number of evaluated employees (`N`)** inside a department or team required before aggregated evaluation scores may be shown (preventing individual identification in very small units)?

---

## Respondent Sign-Off Block *(Complete upon Return)*

| Field | Entry |
|---|---|
| **Respondent Name & Title** | `[To be completed by respondent]` |
| **Office / Directorate** | `[To be completed by respondent]` |
| **Date Completed** | `[YYYY-MM-DD]` |
| **Attached Supporting Documents Count** | `[0]` *(List titles inside Evidence Checklist)* |
