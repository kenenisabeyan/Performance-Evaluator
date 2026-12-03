# Phase 04A — Institutional Requirements & Gap Analysis (ASTU-EPMS)

**Phase:** Phase 04A — Audit and Architecture Design (Read-Only)  
**Purpose:** Document every institutional policy, evaluation rule, organizational distinction, and governance requirement that **cannot be inferred from source code** and must be confirmed by Adama Science and Technology University (ASTU) HR / Academic Affairs / System Owners before locking configuration defaults in Phase 04B+.

> **Architectural Rule:** Zero official ASTU HR policies are invented in Phase 04A. Every unconfirmed item below is captured as an explicit configuration point in the Target Architecture so the software remains 100% policy-driven rather than hardcoded.

---

## 1. Summary Assessment: Can Implementation Proceed?

| Category | Readiness | Summary |
|---|---|---|
| **Core Platform Foundation** (Cycles, Versioned Templates, Snapshot Engine, Draft/Submit/Review Lifecycle, Evidence Storage, Audit Logs, Reporting Engine) | **YES — Can Proceed Now** | Schema-driven configurable templates, snapshot preservation, strict RBAC/scope, and scoring engine mechanics are policy-agnostic engineering structures. |
| **ASTU Default Seed Templates, Weights, Scales, Approver Chains & Official Transcript Bands** | **NO — Blocked Pending Policy Confirmation** | Phase 04B can implement the admin template builder and cycle engine cleanly, while official ASTU HR defaults and calibration cutoffs require HR sign-off before production rollout. |

---

## 2. Detailed ASTU Policy & Requirements Gap Matrix (18 Areas)

### REQ-01 — Official Staff Classifications & Template Mapping
- **What ASTU Requirement Is Needed:** The official list of ASTU staff categories that require distinct evaluation frameworks (e.g., Academic/Teaching & Research Faculty vs. Laboratory/Technical Assistants vs. Administrative/Support Staff vs. Academic/Administrative Leadership/Deans/Directors vs. Contract/Part-Time/Probationary Staff), and whether ASTU maps them to `User.employeeCategory` (`academic`, `administrative`, `technical`, `management`, `other`) and/or `User.academicRank` / `User.employmentType`.
- **Why It Matters:** Academic staff (teaching, research, community service) and administrative/technical staff have completely different performance dimensions, criteria, evaluators, and possibly cycles.
- **Current Knowledge in Repo:** `User.js` already includes `employeeCategory` (`['academic', 'administrative', 'technical', 'management', 'other']`, explicitly commented `"Proposed employee category taxonomy pending ASTU HR confirmation"`), `employmentType`, `employmentStatus`, and `academicRank`. Current evaluation APIs ignore all of these fields.
- **What Is Missing:** Official ASTU HR staff classification taxonomy and confirmation of whether sub-classifications (e.g., Research-only vs. Teaching-focused, or Junior vs. Senior Admin) use separate templates.
- **Who Can Provide / Authoritative Source:** ASTU Human Resources Directorate & Office of Academic Affairs / University Senate Legislation.
- **Can Architecture/Implementation Proceed Without It?** **Yes** for building a generic `EvaluationTemplate` applicability rule engine (`applicableCategories`, `applicableEmploymentTypes`, `applicableUnitTypes`). **No** for seeding official production ASTU templates.
- **Risk If Guessed Incorrectly:** Creating hardcoded categories that fail to match ASTU civil-service/higher-education proclamations, forcing schema rewrites or duplicate manual templates.

---

### REQ-02 — Evaluation Cycles, Frequency, and Timing Windows
- **What ASTU Requirement Is Needed:** Official evaluation schedule per staff classification: annual, biannual (every 6 months), academic semester-based (Semester I, Semester II, Summer), quarterly, and probationary cycles; standard Ethiopian/Gregorian calendar conventions; and submission/review/grace/lock windows.
- **Why It Matters:** Controls cycle creation, deadline enforcement, grace-period behavior, and prevents mixing scores across terms.
- **Current Knowledge in Repo:** `employee-result/page.jsx` statically prints `"Evaluation Term: Half Year"`; `self-evaluation/submit` assumes full calendar year (`Jan 1–Dec 31`); `employee/evaluation-results` aggregates across all dates with no cycle concept.
- **What Is Missing:** Exact cycle cadence per staff group (academic vs. admin), whether cycles follow the Ethiopian academic calendar, late-submission policy (hard lock vs. grace period with audit note), and handling of mid-cycle transfers or newly hired staff (minimum service days to be eligible).
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Academic Calendar Committee.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — `EvaluationCycle` supports arbitrary start/end/submission/review/close dates, calendar labels, and eligibility cutoffs (`minTenureDays`).
- **Risk If Guessed Incorrectly:** Cycle windows misalign with Ethiopian civil-service fiscal year (Hamle–Sene) or academic semesters, causing missed deadlines or invalid eligibility.

---

### REQ-03 — Evaluation Components & Category Weightings
- **What ASTU Requirement Is Needed:** Exact evaluator/source components per employee classification and their official percentage weights (e.g., Direct Supervisor, Peer/Colleague, Self-Evaluation, Student Course Evaluation, Department/College Committee, Deliverable/KPI/Work-Plan vs. Behavioral Competency split).
- **Why It Matters:** Determines which `EvaluationAssignment` records are generated per employee and how component scores combine into the final composite mark.
- **Current Knowledge in Repo:** Conflicting hardcoded weights exist across the repo: `70/15/15` in `/api/employee/evaluation-results`; `70/5/15/10` on `/employee/employee-result`; `70/10/5` across team-leader task forms. None of these cite an official ASTU HR directive, and `/api/employee/evaluation-results` explicitly comments `"pending ASTU HR confirmation"`.
- **What Is Missing:** Official component breakdown and percentage weights per ASTU employee category, plus rules when a component is not applicable (e.g., no peers in a 1-person unit, no students for admin staff: re-normalize remaining weights vs. substitute supervisor score).
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Academic Quality Assurance / Senate Legislation.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — `EvaluationTemplate.components[]` stores arbitrary configurable components and `missingComponentPolicy` (`fail_completeness`, `renormalize`, `zero_fill`).
- **Risk If Guessed Incorrectly:** System calculates official personnel scores using unapproved formulas (`70/15/15` vs `70/5/15/10`), invalidating legal/HR standing of appraisals.

---

### REQ-04 — Rating Scales, Anchors, and Overall Performance Bands
- **What ASTU Requirement Is Needed:** Official scoring scale per criterion (e.g., 1–4 Likert, 1–5 Likert, 0–100 numeric, or mixed section scales), exact anchor definitions (e.g., 1=Unsatisfactory/Poor … 4/5=Very Good/Outstanding), rounding rules, and final overall rating bands/classifications (e.g., Excellent, Very Good, Good, Satisfactory, Unsatisfactory) with exact percentage thresholds.
- **Why It Matters:** Prevents the `1–4` vs `0–100` data corruption seen in AUD-03 and governs official transcript grades, bonus/promotion eligibility, and remediation triggers.
- **Current Knowledge in Repo:** Legacy forms use `1 (Poor), 2 (Fair), 3 (Good), 4 (Exc.)`, while `Evaluation.js` validates `score` as `0..100` and `team-leader/board` hardcodes `>=80 Excellent, >=60 Good, else Average`.
- **What Is Missing:** Official ASTU rating scale(s), rounding precision (nearest integer vs. 2 decimal places), normalization formula (linear `raw/max * 100` vs. shifted `(raw - min)/(max - min) * 100` — huge difference when rating=1!), and official performance band cutoffs.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Civil Service / Higher Education Performance Evaluation Guideline.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — `EvaluationTemplate.ratingScale` configures `min`, `max`, `step`, `normalizationMode`, `roundingPrecision`, and `performanceBands[]`.
- **Risk If Guessed Incorrectly:** Choosing `raw/4 * 100` (giving minimum score `25%`) vs `(raw-1)/3 * 100` (giving minimum score `0%`) dramatically alters employee averages!

---

### REQ-05 — Official Evaluation Criteria & Behavioral Dimensions per Group
- **What ASTU Requirement Is Needed:** Approved criteria/competency libraries for Academic staff (Teaching Load/Quality, Research & Publications, Community/Institutional Service, Advising, Ethics) and Administrative/Technical/Management staff (Task Execution, Quality, Timeliness, Punctuality, Teamwork, Ethics, Leadership), and whether supervisors can add cycle-specific individual KPIs/goals alongside standard behavioral criteria.
- **Why It Matters:** Determines whether templates are purely standardized university-wide forms, department-tailored templates, or hybrid (fixed behavioral weight + custom supervisor-assigned work objectives).
- **Current Knowledge in Repo:** Currently team leaders invent ad-hoc `Task.evaluationCriteria` per employee manually with no shared library or governance.
- **What Is Missing:** Official criteria catalogs, allowable custom-goal proportions (e.g., 60% individual goals + 40% fixed competencies), and criterion weight validation rules.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate, Academic VP Office, College Deans.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Template engine supports both `fixed` template criteria and `custom_goal_slot` sections with min/max weight constraints.
- **Risk If Guessed Incorrectly:** System may either be too rigid (blocking individual semester goals) or too loose (allowing team leaders to invent arbitrary criteria outside HR policy).

---

### REQ-06 — Student Evaluation Integration (Academic Staff Only)
- **What ASTU Requirement Is Needed:** Whether Phase 04 must support Student Course Evaluations for teaching academic staff directly in ASTU-EPMS, import aggregated scores from an existing Academic/Registrar/SIS system, or record verified imported scores via an Academic Quality Assurance Officer.
- **Why It Matters:** In Ethiopian universities, student evaluations are typically a major component of academic staff appraisal, and students do not have employee accounts in ASTU-EPMS.
- **Current Knowledge in Repo:** No student role, student model, or SIS integration exists (`User.role` only has `admin`, `team-leader`, `employee`).
- **What Is Missing:** Scope boundary for student evaluations (in-app import CSV/API vs. manual verified entry by Dept Head/QA vs. excluded from EPMS scope).
- **Who Can Provide / Authoritative Source:** ASTU Academic VP Office, Registrar, ICT Directorate, QA Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Component design supports `'external_import'` / `'committee_entry'` component types with evidence attachments and audit trail without requiring student user accounts.
- **Risk If Guessed Incorrectly:** Building an unrequested student survey portal or missing an essential academic scoring component.

---

### REQ-07 — Multi-Level Review, Calibration & Approval Hierarchy
- **What ASTU Requirement Is Needed:** Exact chain of review and final approval across ASTU's org tree (`Team -> Section -> Department -> College/School/Directorate -> HR / VP`), e.g.:
  - Who acts as Primary Evaluator (`Team Leader` vs. `Department Head` vs. `User.supervisor`)?
  - Who acts as Reviewing/Calibrating Authority (next-level manager: Department Head for Team Leader's team, Dean for Department Head, HR Admin for institution-wide release)?
  - Must the evaluatee acknowledge/sign off on the evaluation before or after approval?
  - Are scores calibrated/moderated at Department/College committee level before final release?
- **Why It Matters:** Dictates the workflow state machine, approval RBAC permissions, and resolves AUD-11 (self-approval bug).
- **Current Knowledge in Repo:** `Department.js` models multi-tier hierarchy (`unitType` through `university`, `parentUnit`, `ancestors`, `manager`), `User.js` has `supervisor` and `role` (`admin`, `team-leader`, `employee`), and `/api/evaluations/[id]/approve` lets any `team-leader` or `admin` immediately mark `approved`.
- **What Is Missing:** Exact approver matrix per `unitType` and `employeeCategory`, whether a `dean` / `department_head` / `hr_officer` role or scoped `Department.manager` authority is needed, and employee acknowledgment step requirements.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Organizational Governance Charter.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — State machine (`draft -> submitted -> under_review -> revision_requested -> approved -> finalized`) and configurable approval-chain resolver (`supervisor -> unit_manager -> parent_unit_manager -> hr_admin`) can accommodate 1-step or multi-step chains without structural rework.
- **Risk If Guessed Incorrectly:** Approving evaluations by the wrong authority (e.g., team leader self-approving or bypassing Department Head/Dean).

---

### REQ-08 — Peer Evaluation Eligibility, Pairing & Anonymity Rules
- **What ASTU Requirement Is Needed:**
  1. Who may evaluate whom as a peer (same team only, same department, cross-team collaborators, minimum peers required/max allowed, who assigns peer pairs — auto-all, manager-selected, or employee-nominated + manager-approved)?
  2. Anonymity rule: Are peer evaluator identities hidden from the evaluatee (mandatory anonymity with minimum respondent threshold like >= 3 peers before displaying peer average, or shown to HR/supervisor only, or completely open)?
  3. Whether Team Leaders / Department Heads also receive peer evaluations from peers vs. subordinates (360-degree upward feedback).
- **Why It Matters:** Fixes AUD-10 (privacy leak) and AUD-13 (peer self-selection / arbitrary pairing).
- **Current Knowledge in Repo:** `peer-evaluation` lets any team member evaluate any other same-team member (`User.team`) with zero pairing rules, and exposes evaluator names to the evaluatee via `GET /api/evaluations` and `POST /api/reports/generate-pdf`.
- **What Is Missing:** Peer selection rules, minimum/maximum peer count, anonymity & minimum-threshold disclosure rules, and upward-feedback policy for leaders.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — `EvaluationAssignment` abstracts explicit peer pairing (`peerPoolRules`), and `PeerVisibilityPolicy` defaults strictly to **anonymized aggregate for evaluatees** until HR specifies otherwise.
- **Risk If Guessed Incorrectly:** Exposing confidential peer identities creates workplace retaliation risk; conversely, failing to collect enough peers blocks completeness if policy requires a minimum N.

---

### REQ-09 — Visibility, Timing of Release, and Confidentiality Rules
- **What ASTU Requirement Is Needed:** At each lifecycle stage (`draft`, `submitted`, `under_review`, `approved`, `finalized`, `appealed`), what can the evaluatee, evaluator, supervisor, department head/dean, and HR admin view? Specifically:
  - Can an evaluatee see supervisor comments/scores before `finalized`/released?
  - Can a supervisor see an employee's self-evaluation *before* submitting the supervisor evaluation (or is blind evaluation required until both submit)?
  - Are narrative comments and criteria breakdowns visible to the evaluatee, or only composite marks?
- **Why It Matters:** Protects appraisal integrity and privacy across RBAC boundaries.
- **Current Knowledge in Repo:** Currently any `submitted` or `reviewed` evaluation is immediately readable by the evaluatee via `GET /api/evaluations` and included in `/api/employee/evaluation-results`.
- **What Is Missing:** Release gating rules (`blindUntilBothSubmitted`, `releaseToEvaluateeOnStatus`), peer anonymity rules, and HR-only sensitive note rules.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Policy flags on `EvaluationCycle` / `EvaluationTemplate` allow safe privacy-by-default (`evaluatee sees only finalized + anonymized peer averages`).
- **Risk If Guessed Incorrectly:** Premature score exposure before calibration/approval causes disputes; showing draft scores undermines manager review.

---

### REQ-10 — Evidence / Supporting Document Requirements
- **What ASTU Requirement Is Needed:** Which employee categories or criteria require supporting evidence uploads (e.g., research papers, teaching materials, certificates, project completion logs), permitted file types (PDF, DOCX, XLSX, PNG/JPG), max file size per upload and per evaluation, whether evidence is optional vs. mandatory for scores above a certain threshold, and document retention period.
- **Why It Matters:** Determines storage architecture, upload validation rules, and completeness gates on submission.
- **Current Knowledge in Repo:** `Evaluation.criteria[].evidence` is an unused string field; `lib/upload.js` handles 2MB JPG/PNG/WEBP images only in `public/uploads/profiles`.
- **What Is Missing:** Allowed document MIME types, size limits, mandatory vs. optional evidence triggers, and local vs. object-storage policy.
- **Who Can Provide / Authoritative Source:** ASTU HR, Academic QA, & ICT Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — `EvaluationEvidence` design supports configurable allowed MIME types (`application/pdf`, images, office docs), magic-byte validation, private non-public storage directory, and optional `requiresEvidence` boolean per criterion.
- **Risk If Guessed Incorrectly:** Storing unvalidated executable uploads creates security vulnerabilities, or making uploads mandatory when not required blocks submission.

---

### REQ-11 — Revision, Dispute, Appeal & Re-evaluation Workflow
- **What ASTU Requirement Is Needed:**
  - Can a reviewer return an evaluation to the evaluator for correction before approval (`revision_requested`), and how are prior versions tracked?
  - Does an employee have a formal right to **dispute/appeal** a finalized evaluation within an appeal window (e.g., 5 or 10 working days after release)?
  - Who adjudicates appeals (Department Committee, College Dean, HR Appeals Committee), and how are post-appeal score adjustments audited without erasing the original record?
- **Why It Matters:** Ethiopian civil-service & university performance directives typically mandate formal employee feedback/grievance channels; `Evaluation.js` currently has only a terminal `rejected` status with no revision loop or appeal process.
- **Current Knowledge in Repo:** `/api/evaluations/[id]/approve` transitions to `approved` or `rejected`, blocks re-updating `approved` (`409`), and lacks revision or appeal states.
- **What Is Missing:** Revision rules, appeal window duration, appeal adjudicators, and score-amendment governance.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Grievance/Appeals Committee.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — State machine cleanly separates `revision_requested` (pre-approval correction) from post-release `appealed` / `appeal_resolved` with immutable score snapshots + amendment records.
- **Risk If Guessed Incorrectly:** Hard-locking scores with no legal grievance mechanism, or allowing silent score edits after approval without appeal justification.

---

### REQ-12 — Handling Mid-Cycle Organizational Transfers, Leaves, Probation & Role Changes
- **What ASTU Requirement Is Needed:** If an employee transfers departments/teams, changes supervisor, changes category (e.g., staff becomes Department Head), or goes on long leave (`on_leave`, `suspended`, `terminated`, `retired`) mid-cycle:
  - Does the prior supervisor evaluate the earlier portion (pro-rata), does the new supervisor evaluate the full cycle, or is a minimum duration in current unit required?
  - Which organizational unit receives credit/reporting accountability for the evaluation?
- **Why It Matters:** Phase 02/03 explicitly introduced `EmploymentAssignment` and `User.employmentStatus` (`active`, `on_leave`, `suspended`, `terminated`, `retired`, `inactive`) for precisely this tracking, but evaluations currently ignore both!
- **Current Knowledge in Repo:** `EmploymentAssignment.js` stores historical `department`, `team`, `position`, `supervisor`, `employeeCategory`, `effectiveDate`, `endDate`, `isCurrent`. `Evaluation.js` queries current `User.team` instead.
- **What Is Missing:** Business rule for mid-cycle transfer cutoffs, multi-supervisor split vs. primary-unit assignment, and exemption rules for employees on study/maternity/sick leave.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Capturing `orgSnapshot` on `EvaluationAssignment` + supporting assignment override/exemption (`exempt`, `reason`) lets HR apply whichever rule fits.
- **Risk If Guessed Incorrectly:** Transferred employees get skipped, double-evaluated, or visible to the wrong unit's leader.

---

### REQ-13 — Probationary, Contract, and Special Evaluation Rules
- **What ASTU Requirement Is Needed:** Do probationary new hires, temporary/contract staff (`User.employmentType`: `full_time`, `part_time`, `contract`, `temporary`), or visiting lecturers follow shorter cycles (e.g., 3-month / 6-month probation milestone) or different pass/fail thresholds?
- **Why It Matters:** Contract renewal and probation confirmation decisions often depend directly on passing threshold marks.
- **Current Knowledge in Repo:** `User.js` tracks `employmentType` and `hireDate`; evaluations do not filter or branch by either.
- **What Is Missing:** Probation eligibility period, special templates, and pass/confirmation thresholds.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Template `applicableEmploymentTypes` and cycle `cycleType` (`annual`, `biannual`, `semester`, `probation`, `custom`) handle this natively.
- **Risk If Guessed Incorrectly:** Probationary employees excluded from cycles or evaluated using full-year faculty norms.

---

### REQ-14 — Official Appraisal Transcript / PDF Format & Signatures
- **What ASTU Requirement Is Needed:** Required fields, institutional header, Ethiopian/Gregorian dates, Amharic/English bilingual labels (if required), digital acknowledgment/signature stamps, grading table, and privacy redactions on official printed appraisal reports.
- **Why It Matters:** `app/employee/employee-result/page.jsx` and `app/report/page.jsx` contain hardcoded placeholder phone/fax (`0916656489`, `+234890 747`, `example@astu.edu.et`, `"Vice President for Strategic Management and International Relations"`) and outdated `70/5/15/10` boxes.
- **Current Knowledge in Repo:** Placeholder ASTU header in UI; `/api/reports/generate-pdf` does not produce a PDF file.
- **What Is Missing:** Official ASTU HR approved transcript template, sign-off block titles, and bilingual requirements.
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Records/Communications Office.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Architecture designs a structured server-side PDF & CSV export service driven by clean report DTOs; exact letterhead/signature blocks can be finalized once HR provides the specimen form.
- **Risk If Guessed Incorrectly:** Generating official-looking transcripts with fake contact details (`+234890 747`, `example@astu.edu.et`) or unapproved weight boxes.

---

### REQ-15 — Notifications, Reminders & Escalation Channels
- **What ASTU Requirement Is Needed:** Which notification channels ASTU supports (in-app notifications only vs. institutional SMTP email, `nodemailer` is in `package.json` but unconfigured for evaluations), and reminder cadence before cycle deadlines / escalation for overdue evaluations.
- **Why It Matters:** Large university cycles stall without pending-action visibility and deadline reminders.
- **Current Knowledge in Repo:** `nodemailer` is installed in `package.json`; no evaluation notification service or in-app notification model exists.
- **What Is Missing:** SMTP server availability/credentials, email opt-in policy, and overdue escalation rules.
- **Who Can Provide / Authoritative Source:** ASTU ICT Directorate & HR Directorate.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Phase 04 architecture can include an internal event/notification abstraction (in-app task/action inbox + pluggable email adapter).
- **Risk If Guessed Incorrectly:** Relying on external SMTP that fails in an air-gapped or restricted campus network.

---

### REQ-16 — Data Retention, Archiving & Historical Amendment Rules
- **What ASTU Requirement Is Needed:** Statutory retention duration for Ethiopian public university personnel evaluation records and uploaded evidence, soft-delete vs. permanent retention rules, and who may reopen or amend a closed cycle in extraordinary cases (e.g., court/senate order).
- **Why It Matters:** Personnel appraisal records are legal HR records; `AuditLog` and `EmploymentAssignment` already enforce append-only immutability.
- **Current Knowledge in Repo:** `Evaluation.js` uses `isActive: true/false` soft deletion with no archival policy or closed-cycle lock.
- **What Is Missing:** Retention timeline, closed-cycle reopening authority, and archival storage policy.
- **Who Can Provide / Authoritative Source:** ASTU HR, Legal Office, Records Management.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Locked/closed cycles default to immutable forever, with super-admin exceptional amendment logged via mandatory reason + `AuditLog`.
- **Risk If Guessed Incorrectly:** Hard-deleting records violates public-sector auditability.

---

### REQ-17 — HR Calibration, Completion SLAs & Executive Analytics Requirements
- **What ASTU Requirement Is Needed:** Which aggregate KPIs and completion dashboards HR, Deans, and Directors require (e.g., completion rate by college/department/team, rating distribution histograms, anomalous rater leniency/severity alerts, year-over-year trends), and minimum group sizes before displaying aggregated statistics to preserve anonymity.
- **Why It Matters:** Replaces the currently stubbed `/api/admin/reports?type=performance`.
- **Current Knowledge in Repo:** Only basic user/department counts exist; zero real evaluation analytics exist.
- **What Is Missing:** Official KPI definitions and anonymity thresholds for small teams (`teamSize < N`).
- **Who Can Provide / Authoritative Source:** ASTU HR Directorate & Strategic Planning/QA Office.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Aggregate completion and cycle-summary read models are straightforward and policy-configurable.
- **Risk If Guessed Incorrectly:** Displaying score averages for a 2-person unit that inadvertently reveal an individual's confidential score.

---

### REQ-18 — Legacy Data Disposition (Pre-Phase 04 Records)
- **What ASTU Requirement Is Needed:** Whether existing `Evaluation` and `Task` documents currently in MongoDB are test/prototype data (safe to tag as `legacy: true` and exclude from Phase 04 cycles) or contain real institutional appraisals requiring careful score backfill/remediation due to AUD-03.
- **Why It Matters:** Because legacy `/api/self-evaluation/submit` and `/api/peer-evaluation/submit` saved `1–4` ranks into `0–100` `score` fields and `no` into `weight`, blind migration without knowing whether data is real or synthetic could corrupt reports.
- **Current Knowledge in Repo:** MongoDB contains Phase 02/03 seeded/test data; unknown whether production evaluations exist yet.
- **What Is Missing:** Owner confirmation on existing production DB status and legacy record archival disposition.
- **Who Can Provide / Authoritative Source:** Project Owner & ASTU ICT / HR Lead.
- **Can Architecture/Implementation Proceed Without It?** **Yes** — Non-destructive migration leaves all existing `Evaluation` and `Task` documents untouched and clearly partitions legacy records (`cycle == null` / `schemaVersion: 1`) from Phase 04 cycle records (`schemaVersion: 2`).
- **Risk If Guessed Incorrectly:** Deleting valid records or merging corrupted `1–4` legacy scores into new `0–100` Phase 04 cycle averages.
