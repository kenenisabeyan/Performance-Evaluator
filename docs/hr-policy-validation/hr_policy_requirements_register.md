# ASTU HR Policy Requirements Register (`REQ-01`–`REQ-18`)

**Document ID:** `ASTU-EPMS-HRV-01`  
**Version:** `v1.1` (Workstream 01 Validation Matrix Added `2026-12-19`)  
**Date:** 2026-12-19 *(Baseline `v1.0` 2026-12-15 preserved)*  
**Authoritative Baseline:** Master Enterprise System Engineering Blueprint `v1.1` ([docs/blueprint/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/docs/blueprint/)), [phase04a_owner_decision_register.md](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/phase04a_owner_decision_register.md), Commit `6696093` (`PHASE 04E — APPROVED, OWNER ACCEPTED, AND CLOSED`; Workstreams 02 & 03 Execution-Ready)  
**Authorization Scope:** Institutional Policy Validation & Consultation Preparation ONLY — **zero policies fabricated; pilot & production launch remain `NOT AUTHORIZED`**.

> **Workstream 01 Status Classification Taxonomy (Strictly Enforced):**  
> `PENDING INSTITUTIONAL RESPONSE` | `EVIDENCE RECEIVED — NOT YET VERIFIED` | `UNDER INSTITUTIONAL REVIEW` | `FORMALLY CONFIRMED` | `REQUIRES OWNER ACCEPTANCE` | `BLOCKED` | `NOT APPLICABLE — WITH DOCUMENTED AUTHORIZATION`  
> *(Legacy tags `PENDING ASTU CONFIRMATION` / `PARTIALLY CONFIRMED` in §1 detail prose indicate historical baseline framing; authoritative status sits in §3 below.)*  
> *Note:* Zero ASTU institutional rules, weights, classifications, approval hierarchies, or policy document titles are fabricated in this register. Proposed consultation offices are explicitly marked `Proposed — Pending ASTU Confirmation`.

---

## 1. Master Institutional HR Policy Requirements (`REQ-01`–`REQ-17`)

### `REQ-01` — Official ASTU Employee Classifications & Applicability Mapping
- **Description:** Official institutional staff categories (such as academic, administrative/support, technical, and leadership/management tracks), sub-tracks, academic ranks, and how evaluation templates map to each group.
- **Why Institutional Clarification Is Necessary:** Currently [User.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/models/User.js) and `EvaluationTemplate.applicability` support technical category fields without imposing fixed HR taxonomies (`BR-08`). Engineering cannot guess how ASTU groups academic vs non-academic staff or whether faculty ranks follow distinct templates.
- **Specific Information ASTU Must Provide:** Official employee classification table, category eligibility rules for appraisal, job-family mappings, and whether rank/track differences require separate templates.
- **Suggested Official Evidence:** Approved ASTU HR classification charter, Civil Service / Higher Education HR staff directive, or organizational position catalog.
- **Stakeholder to Consult:** ASTU HR Directorate; Academic & Non-Academic Unit Representatives *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** Foundational input for `REQ-03`, `REQ-05`, `REQ-07`, `REQ-13`.
- **Impact If Unresolved:** Official institutional evaluation templates cannot be confidently structured for live campus rollout (`ACT-04`).
- **Blueprint `v1.1` References:** `FR-EMP-01`, `FR-EMP-05`, `FR-EVL-01`, `BR-08`, `BR-22`, `INT-03`.

### `REQ-02` — Evaluation Cycles, Cadence, Institutional Calendar & Timezone/Date Rules
- **Description:** Official appraisal cycle frequencies (annual, biannual, semester-based, probationary), start/end cutoff dates, open windows for goal setting, submission, review, and whether reporting/deadlines use Gregorian or dual Ethiopian/Gregorian dates (`Africa/Addis_Ababa`, `UTC+3`).
- **Why Institutional Clarification Is Necessary:** `EvaluationCycle` (`FR-EVL-03`) supports arbitrary dates and cycle types, while current UI dates rely on browser Gregorian formatting (`L10N-04`). Fixed evaluation dates cannot be assumed.
- **Specific Information ASTU Must Provide:** Number of cycles per year per employee group, phase window durations (goals, self, peer, supervisor, review), academic vs administrative calendar differences, and official deadline cutoff calendar format.
- **Suggested Official Evidence:** Annual ASTU HR / Academic Calendar circular and approved performance appraisal schedule directive.
- **Stakeholder to Consult:** ASTU HR Directorate; University Leadership / Academic Affairs *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-01`, `REQ-13`.
- **Impact If Unresolved:** No binding institutional cycle schedules can be opened for live campus operation (`ACT-04`); Ethiopian Calendar UI rules (`L10N-04`) remain deferred.
- **Blueprint `v1.1` References:** `FR-EVL-03`, `FR-EVL-04`, `BR-22`, `L10N-04`.

### `REQ-03` — Evaluation Components & Official Weightings
- **Description:** Approved evaluation components (`self`, `peer`, `supervisor`, `committee`, conditional `external_import`), percentage weight per component, and policy for missing/excused components (`missingComponentPolicy`).
- **Why Institutional Clarification Is Necessary:** Legacy code previously contained inconsistent hardcoded ratios (`70/15/15` vs `70/5/15/10` vs `70/10/5` — `AUD-04`). Phase 04B removed all hardcoded defaults and enforces configurable weights summing strictly to `100%` (`BR-10`).
- **Specific Information ASTU Must Provide:** Component participation rules per staff category (`REQ-01`), exact component percentages summing to `100%`, minimum required rater rule if a component is unavailable, and whether missing scores zero-fill, renormalize, or block finalization.
- **Suggested Official Evidence:** Approved ASTU Performance Evaluation Guideline / Weighting Matrix and official existing appraisal forms.
- **Stakeholder to Consult:** ASTU HR Directorate; Academic & Non-Academic Unit Representatives *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-01`, `REQ-06` (if any student component is requested under `DEC-08`).
- **Impact If Unresolved:** Live institutional templates cannot be published with authoritative ASTU weights (`ACT-04`).
- **Blueprint `v1.1` References:** `FR-EVL-01`, `FR-EVL-05`, `BR-10`, `BR-19`, `BR-22`.

### `REQ-04` — Rating Scales, Anchors, Normalization, Rounding & Grading Bands
- **Description:** Official scoring scale (`1–4`, `1–5`, `0–100`, etc.), descriptive anchors, normalization method (`DEC-06`: `raw/max`, `(raw-min)/(max-min)`, or `percentage`), decimal precision, and qualitative performance bands/cutoffs (`DEC-07`).
- **Why Institutional Clarification Is Necessary:** `scoringEngine.js` enforces deterministic math and supports all 3 normalization modes, while `performanceBands` intentionally defaults to `[]` (`performanceBand: null` — `DEC-07`). ASTU's official cutoffs and rounding policy cannot be guessed.
- **Specific Information ASTU Must Provide:** Exact numeric scale bounds and step increments, behavioral rating labels, approved score normalization rule, decimal rounding precision, and official band names with exact inclusive/exclusive score intervals (`0–100`).
- **Suggested Official Evidence:** Official ASTU Performance Evaluation Scoring & Rating Guide, rubric handbook, or Senate/HR grading resolution.
- **Stakeholder to Consult:** ASTU HR Directorate; Quality Assurance Office; Academic Affairs *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Technical capability confirmed via `DEC-06`/`DEC-07`; ASTU HR rules remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-06`, `DEC-07`, `REQ-03`.
- **Impact If Unresolved:** Templates may compute numeric scores (`performanceBand: null`), but cycles requiring `requirePerformanceBands: true` are blocked from launch (`422` — `BR-12`).
- **Blueprint `v1.1` References:** `FR-EVL-01`, `FR-EVL-02`, `FR-EVL-03`, `BR-12`, `BR-19`, `BR-22`, `NFR-DAT-01`.

### `REQ-05` — Official Criteria Catalogs & Custom Goal-Setting Policies
- **Description:** Standardized institutional criteria/competencies (and criteria weights) per employee classification, plus rules governing employee-proposed custom goals/KPIs (`allowCustomGoals`, weight cap, approval timing).
- **Why Institutional Clarification Is Necessary:** Templates support fixed sections plus optional `customGoals[]` capped by `maxCustomGoalWeight` (`BR-18`). Whether ASTU mandates standardized competencies, department KPIs, or employee-submitted annual goals requires official documentation.
- **Specific Information ASTU Must Provide:** Official criterion catalogs per staff category, fixed vs variable weighting split, whether employees draft personal KPIs, and goal submission/approval rules.
- **Suggested Official Evidence:** Existing ASTU paper/spreadsheet evaluation forms for academic and administrative staff, strategic KPI catalogs, or goal-setting SOPs.
- **Stakeholder to Consult:** ASTU HR Directorate; Academic & Administrative Unit Representatives; Department Heads *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-01`, `REQ-03`, `REQ-04`.
- **Impact If Unresolved:** Official institutional criterion templates cannot be authored (`ACT-04`).
- **Blueprint `v1.1` References:** `FR-ESS-03`, `FR-EVL-01`, `FR-EVL-07`, `BR-10`, `BR-18`, `BR-22`.

### `REQ-06` — Student Course Evaluation Inclusion (`DEC-08`)
- **Description:** Determination of whether student course evaluations form a weighted part of academic staff appraisal, governance of Registrar/SIS source data, and privacy/anonymity rules.
- **Why Institutional Clarification Is Necessary:** `DEC-08` explicitly locks `enableStudentEvaluation: false` and blocks `external_import` (`422` — `BR-13`) until authorized institutional stakeholders confirm scope and source authority.
- **Specific Information ASTU Must Provide:** Yes/no policy authorization, eligible academic staff scope, component percentage (`REQ-03`), authoritative Registrar/SIS data handoff method (`INT-06`), minimum student response threshold, and dispute handling.
- **Suggested Official Evidence:** Signed Senate / Academic Vice President / Quality Assurance & Registrar policy directive authorizing student evaluation inclusion.
- **Stakeholder to Consult:** Academic Vice President / Senate Leadership; Quality Assurance Directorate; Academic Registrar; ICT Directorate *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Technical disable-lock verified via `DEC-08`; institutional inclusion remains `PENDING ASTU CONFIRMATION` / `OWNER REVIEW REQUIRED`)*
- **Dependencies:** `DEC-08`, `REQ-01`, `REQ-03`, `INT-06`.
- **Impact If Unresolved:** Student evaluations remain disabled (`422`); cycles cannot incorporate student course scores (`ACT-04`).
- **Blueprint `v1.1` References:** `FR-EVL-03`, `FR-EVL-05`, `BR-13`, `INT-06`, `THREAT-12`.

### `REQ-07` — Multi-Level Review, Calibration & Approval Hierarchy (`DEC-01`)
- **Description:** Exact sequential approval chain per unit tier and staff category (e.g., Immediate Supervisor / Team Leader -> Department Head -> College Dean / Directorate -> HR) within the three fixed system auth roles (`admin`, `team-leader`, `employee` + delegated org managers — `DEC-01`).
- **Why Institutional Clarification Is Necessary:** `approvalChainTemplate` currently defaults to `[]` (`BR-15`), and cycles with `requireMultiStepApproval: true` are blocked (`422`) until configured. Moreover, any institutional expectation beyond `DEC-01`'s 3 login roles triggers `OWNER REVIEW REQUIRED`.
- **Specific Information ASTU Must Provide:** Approval step sequence per organizational `unitType` (`Department`, `College`, `Directorate`, `Team`), step reviewer selection rule (line supervisor vs unit manager vs committee vs HR), sign-off scope (calibration/score adjustment vs workflow concurrence), and escalation if a step manager is vacant or on leave.
- **Suggested Official Evidence:** ASTU Organizational Chart, Governance Statutes, and signed HR Approval Authority Matrix.
- **Stakeholder to Consult:** ASTU HR Directorate; University Leadership; College Deans & Administrative Directors; Department/Team Leaders *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(3-role delegation architecture locked by `DEC-01`; official approval sequence remains `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-01`, `REQ-01`, `REQ-12`; Phase 04D (`/approve-step`, `/finalize`).
- **Impact If Unresolved:** Multi-step institutional approval workflows cannot be configured or piloted (`ACT-04`, Phase 04D institutional rollout).
- **Blueprint `v1.1` References:** `FR-IAM-05`, `FR-IAM-06`, `FR-EVL-03`, `FR-EVL-09`, `UR-01..06`, `BR-15`, `BR-17`, `BR-22`, `GOV-01`.

### `REQ-08` — Peer Evaluation Eligibility, Pairing Rules & Anonymity Threshold
- **Description:** Who qualifies as a peer evaluator, minimum/maximum peer raters per evaluatee, assignment authority (supervisor/committee/HR vs employee nomination), upward evaluation rules (if any), and minimum completed peer count (`minPeersForAggregate`) before peer scores release.
- **Why Institutional Clarification Is Necessary:** System defaults strictly to anonymous peer evaluation (`DEC-03`) and leaves `minPeersForAggregate: null` (`BR-21`, `REP-05`) until ASTU specifies institutional thresholds.
- **Specific Information ASTU Must Provide:** Peer selection criteria, minimum/maximum rater counts, whether peer review applies to all categories, anonymity level (`anonymous` vs `supervisor_visible` vs `open`), and exact numeric `minPeersForAggregate` cutoff.
- **Suggested Official Evidence:** ASTU HR Peer Appraisal Guideline or Committee Evaluation Operating Procedure.
- **Stakeholder to Consult:** ASTU HR Directorate; Quality Assurance; Academic & Non-Academic Representatives *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Default anonymous redaction verified via `DEC-03`; rules & numeric cutoff remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-03`, `REQ-01`, `REQ-03`, `REQ-09`.
- **Impact If Unresolved:** Peer threshold remains unconfigured (`null`), blocking small-cohort statistical suppression confirmation (`FR-REP-04`, `REP-05`).
- **Blueprint `v1.1` References:** `FR-EVL-05`, `FR-REP-04`, `UR-05`, `BR-21`, `REP-05`, `NFR-PRV-02`.

### `REQ-09` — Visibility, Disclosure Timing & Blind Self-Evaluation Rules (`DEC-03`)
- **Description:** Exact rules governing when draft/submitted component scores, written comments, and composite summaries become visible to supervisors, unit reviewers, HR, and the evaluatee (`blindSupervisorUntilSelfSubmitted`, `releaseDetailsToEvaluateeOn`).
- **Why Institutional Clarification Is Necessary:** Phase 04B defaults `blindSupervisorUntilSelfSubmitted: true` and withholds pre-finalization results (`finalScoreSummary: null`), but ASTU HR must ratify whether comments, individual component totals, and interim review steps are hidden or shared and when employees receive final scores.
- **Specific Information ASTU Must Provide:** Blind-rating timing rules, visibility of qualitative comments vs numeric sub-scores, post-finalization acknowledgment requirement (`FR-ESS-04`), and conditions under which unit managers see peer comments.
- **Suggested Official Evidence:** ASTU HR Performance Confidentiality & Records Disclosure Policy.
- **Stakeholder to Consult:** ASTU HR Directorate; Legal / Policy Office; Department & Team Leaders *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Safe redaction defaults verified via `DEC-03`; exact disclosure timing rules remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-03`, `REQ-08`, `REQ-11`.
- **Impact If Unresolved:** Phase 04D visibility/release rules and acknowledgment prompts (`FR-ESS-04`, `FR-EVL-08`) rely solely on strict default privacy locks.
- **Blueprint `v1.1` References:** `FR-ESS-04`, `FR-EVL-08`, `FR-REP-01`, `BR-21`, `SEC-04`, `NFR-PRV-02`.

### `REQ-10` — Supporting Evidence Rules, Accepted File Types, Size Quotas & Private Storage (`DEC-04`)
- **Description:** Criteria requiring mandatory documentary attachments (`requiresEvidence`), permitted MIME types/extensions, per-file and per-assignment size quotas, who may upload/view evidence, and organizational retention of uploaded files (`ACT-02`).
- **Why Institutional Clarification Is Necessary:** `DEC-04` mandates private non-public storage (`EvaluationEvidence`), yet specific MIME allowlists (e.g., PDF, DOCX, JPG/PNG), megabyte ceilings, and whether evidence is optional or mandatory per rank require HR + ICT confirmation (`ACT-02`).
- **Specific Information ASTU Must Provide:** Categories requiring mandatory evidence (e.g., research/publication proof, training certificates), allowed document formats, max file size & count caps, and ICT confirmation of private storage infrastructure (`INT-05` / `ACT-02`).
- **Suggested Official Evidence:** ASTU HR Documentation & Portfolio Standards; ASTU ICT Storage & Security Policy.
- **Stakeholder to Consult:** ASTU HR Directorate; ASTU ICT Directorate *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Private streaming architecture confirmed via `DEC-04`; quotas, MIME lists, and storage target `ACT-02` remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-04`, `ACT-02`, `REQ-16`.
- **Impact If Unresolved:** **Blocks Phase 04D production/staging evidence configuration** (`ACT-02` / `FR-EVD-01..02`); dev interface tests cannot settle campus storage limits.
- **Blueprint `v1.1` References:** `FR-EVD-01..05`, `DR-11`, `SEC-07`, `THREAT-08`, `INT-05`, `GOV-06`.

### `REQ-11` — Pre-Approval Revisions & Post-Finalization Appeals (`DEC-09`)
- **Description:** Rules for pre-approval revision requests (`revision_requested`), eligibility to file a formal post-finalization appeal (`appealConfig`), strict submission window duration, authorized adjudicating person/committee, allowed score/band amendment scope, and re-appeal limits.
- **Why Institutional Clarification Is Necessary:** `appealConfig` intentionally remains disabled/unconfigured (`{ enabled: false, windowDays: null, adjudicatorRule: null }` — `DEC-09`, `BR-14`) with zero invented appeal deadlines.
- **Specific Information ASTU Must Provide:** Whether formal post-finalization appeals are permitted, exact calendar/working-day window after release, permissible grounds for appeal, composition/authority of adjudicators (and prohibition on original rater self-adjudication), and whether original finalized scores stay archived alongside any amendment.
- **Suggested Official Evidence:** ASTU HR Grievance, Appeals & Disciplinary Procedures / Academic Staff Appeal Charter.
- **Stakeholder to Consult:** ASTU HR Directorate; Legal / Policy Office; University Leadership *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Technical disable-lock verified via `DEC-09`; appeal window & authority rules remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-09`, `REQ-07`, `REQ-16`; Phase 04D (`/appeal`, `/resolve-appeal`, `DR-09`).
- **Impact If Unresolved:** Formal appeal workflows remain disabled (`422` if enabled without rules — `BR-14`) across Phase 04D institutional deployments.
- **Blueprint `v1.1` References:** `FR-EVL-09`, `FR-EVL-11`, `BR-14`, `BR-20`, `DR-09`.

### `REQ-12` — Mid-Cycle Transfers, Leaves (`on_leave`, `suspended`), Separations & Minimum Eligibility
- **Description:** Appraisal rules when an employee transfers departments/supervisors mid-cycle, goes on study/sabbatical/medical/maternity leave, is suspended, or separates prior to cycle closing.
- **Why Institutional Clarification Is Necessary:** Currently `EvaluationAssignment` freezes `orgSnapshot` at launch (`BR-16`), preventing mid-cycle transfers from altering historical assignments automatically. Whether ASTU requires evaluating in the previous unit, transferring rater duties via `/override`, or granting an `exempt` status based on months worked requires HR confirmation.
- **Specific Information ASTU Must Provide:** Minimum active days/months in a cycle/unit required for appraisal, treatment of staff on academic study leave / unpaid leave / suspension, supervisor handover rule on transfer (`old supervisor` vs `new supervisor` vs joint), and impact on merit/promotion.
- **Suggested Official Evidence:** ASTU HR Leave, Secondment, Transfer & Staff Appraisal Regulations.
- **Stakeholder to Consult:** ASTU HR Directorate; Legal Office; Academic & Administrative Unit Leaders *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-01`, `REQ-02`, `REQ-13`; Phase 04D (`/override`).
- **Impact If Unresolved:** Admin cycle exemption and mid-cycle reassignment criteria (`FR-EVL-10`) lack standardized HR criteria.
- **Blueprint `v1.1` References:** `FR-EMP-04`, `FR-ORG-04`, `FR-EVL-04`, `FR-EVL-10`, `BR-03`, `BR-07`, `BR-16`, `DR-01`, `DR-05`.

### `REQ-13` — Probationary, Contract & Temporary Employee Appraisal Rules
- **Description:** Distinct rules for probationary new hires, fixed-term/visiting contract academics, and temporary staff (`cycleType: 'probation'`, minimum tenure cutoff `minTenureDays`, pass/confirm thresholds).
- **Why Institutional Clarification Is Necessary:** `User.employmentType` and `EvaluationCycle` accommodate probation filtering technically, but ASTU's minimum service days and probation cadence (e.g., 3-month / 6-month / annual) cannot be guessed (`minTenureDays: null`).
- **Specific Information ASTU Must Provide:** Probation period duration by employee category, whether probation appraisals use separate templates/cadence from regular cycles, and eligibility of short-term contract staff.
- **Suggested Official Evidence:** ASTU Recruitment, Probation & Contract Employment Policy / Ethiopian Civil Service & Higher Education Directives.
- **Stakeholder to Consult:** ASTU HR Directorate; Legal / Policy Office *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-01`, `REQ-02`, `REQ-12`.
- **Impact If Unresolved:** Probation cycle filtering (`minTenureDays`) and contract cohort enrollment remain unconfigured (`ACT-04`).
- **Blueprint `v1.1` References:** `FR-EMP-01`, `FR-EVL-03`, `BR-08`, `BR-22`.

### `REQ-14` — Official Printed PDF Transcript Format, Letterhead, Languages & Signatures (`DEC-05`)
- **Description:** Official university crest/letterhead, verified institutional contact details (replacing existing legacy mock strings such as `+234890 747`), bilingual/trilingual UI & report language policy (English, Amharic Ge'ez, Afaan Oromoo), signature blocks, and transcript layout (`ACT-03`).
- **Why Institutional Clarification Is Necessary:** `app/employee/employee-result/page.jsx` currently displays unverified placeholder metadata (`AUD-15`) and legacy client `jsPDF` fails on Ge'ez glyphs (`DEC-05`, `L10N-03`). Official stationery, authorized text, and language mandates cannot be invented.
- **Specific Information ASTU Must Provide:** Approved English/Amharic transcript specimen, exact official institutional contact block & crest artwork, which signatory roles appear on printed transcripts, and whether the web UI (`L10N-01`) must support Amharic and/or Afaan Oromoo alongside English.
- **Suggested Official Evidence:** Official ASTU HR / Registrar printed evaluation form specimen, institutional branding/letterhead guide, and language policy directive.
- **Stakeholder to Consult:** ASTU HR Directorate; University Leadership / Communications; Legal / Records Office; ICT Directorate *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PARTIALLY CONFIRMED` *(Server `pdfkit` + Noto architecture accepted under `DEC-05`; specimen, language scope, and `ACT-03` install remain `PENDING ASTU CONFIRMATION`)*
- **Dependencies:** `DEC-05`, `ACT-03`, `REQ-04`, `REQ-09`.
- **Impact If Unresolved:** **Blocks Phase 04E (`ACT-03`) official PDF transcript design** and leaves `<html lang="en">` English-only UI unresolved (`L10N-01`, `REP-06`).
- **Blueprint `v1.1` References:** `FR-REP-05`, `REP-06`, `L10N-01..03`, `UX-01`, `RSK-07`.

### `REQ-15` — Notification Channels, Reminder Schedules & Overdue Escalation Rules
- **Description:** Required delivery channels (in-app inbox vs university email via `INT-02`), cadence of deadline reminders before cycle cutoffs, whether overdue evaluators trigger automated escalation to unit managers/HR, and user notification preferences.
- **Why Institutional Clarification Is Necessary:** `nodemailer` exists unused in dependencies while campus SMTP (`INT-02`) is unverified; reminder frequency and escalation rules depend on both HR workflow expectations and ICT mail relay readiness.
- **Specific Information ASTU Must Provide:** Mandatory notification events, email vs in-app policy, days-before-deadline reminder rules, overdue escalation path (if any), and ASTU ICT SMTP availability/sender identity (`INT-02`).
- **Suggested Official Evidence:** ASTU HR Appraisal SOP timeline + ASTU ICT Email Relay Specification.
- **Stakeholder to Consult:** ASTU HR Directorate; ASTU ICT Directorate *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-02`, `INT-02`.
- **Impact If Unresolved:** Phase 04D in-app inbox runs independently when built, but external email delivery and automated reminder cadence (`FR-NTF-03..04`) remain deferred.
- **Blueprint `v1.1` References:** `FR-NTF-01..04`, `FR-ESS-05`, `DR-08`, `INT-02`.

### `REQ-16` — Data Retention Duration, Archival Governance & Closed-Cycle Amendment Controls
- **Description:** Statutory/institutional retention duration for evaluations, evidence files, employment assignments, and audit logs; post-retention archival/anonymization policy; and exceptional legal/executive procedure (if any) to reopen or annotate a closed cycle record.
- **Why Institutional Clarification Is Necessary:** Code enforces non-destructive archival and immutable `AuditLog` (`DR-01`, `DR-04`, `NFR-PRV-03`), explicitly prohibiting statutory compliance claims without written HR/Legal retention policy.
- **Specific Information ASTU Must Provide:** Minimum retention years for personnel appraisals, appeals, evidence attachments, and audit trails; legal disposal/archival approval process; and whether closed cycles can ever be amended by Rector/HR directive.
- **Suggested Official Evidence:** Ethiopian Civil Service / University Records Retention Schedule, Legal Compliance Charter, or Data Protection Policy.
- **Stakeholder to Consult:** Legal & Policy Office; ASTU HR / Records Management Directorate; University Leadership *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-10`, `REQ-11`.
- **Impact If Unresolved:** Automated archival TTL/purge policies (`FR-EVD-05`, `DR-08`) remain strictly disabled (`retentionLockUntil` unpopulated); system cannot claim statutory retention compliance (`NFR-PRV-03`).
- **Blueprint `v1.1` References:** `FR-EMP-07`, `FR-EVD-05`, `DR-01`, `DR-04`, `DR-11`, `NFR-PRV-03`, `GOV-07`.

### `REQ-17` — Executive Analytics KPIs & Small-Unit Statistical Anonymity Cutoffs
- **Description:** Authorized KPI metrics for Executive/HR/Dean dashboards (completion rates, band distributions, cross-cycle comparisons) and minimum unit size (`minGroupSizeForStats`) required before displaying aggregated scores so small teams cannot be reverse-engineered.
- **Why Institutional Clarification Is Necessary:** `minGroupSizeForStats` defaults to `null` (`COR-03`, `REP-05`) and legacy `admin/reports` has placeholder metrics (`RSK-05`). Engineering must not invent an arbitrary cutoff (such as 5 employees) or release small-team averages without approval.
- **Specific Information ASTU Must Provide:** Approved KPI list per governance level (Admin/HR vs Dean vs Team Leader), minimum sample size `N` (`minGroupSizeForStats`) for publishing unit score statistics, and cross-cycle comparison equivalence rules (`REP-04`).
- **Suggested Official Evidence:** ASTU Quality Assurance & HR Reporting Charter / Institutional Analytics Governance Policy.
- **Stakeholder to Consult:** ASTU HR Directorate; Quality Assurance Directorate; University Leadership; Deans/Directors *(Proposed — Pending ASTU Confirmation)*.
- **Current Status:** `PENDING ASTU CONFIRMATION` (`EVIDENCE REQUESTED`)
- **Dependencies:** `REQ-04`, `REQ-08`, `REQ-09`.
- **Impact If Unresolved:** Phase 04E analytical breakdowns must suppress unit-level score disaggregation or wait for formal numeric thresholds (`REP-05`).
- **Blueprint `v1.1` References:** `FR-ORG-05`, `FR-REP-02..04`, `REP-02..05`, `BR-21`, `BR-22`, `NFR-PRV-02`.

---

## 2. Production Database Gate Preserved (`REQ-18` / `DEC-02`)

| Requirement / Gate | Authoritative Topic | Current Status | Explicit Governance Association & Constraint |
|---|---|---|---|
| **`REQ-18` (`DEC-02` / `ACT-01`)** | **Legacy `Evaluation` & `Task` Data Disposition in Production MongoDB Atlas** | **`BLOCKED`** *(Not an HR policy questionnaire item — ICT/DBA & Owner Gate)* | DNS SRV/A resolved `cluster0.8imbnbu.mongodb.net`, whereas TCP/TLS port `27017` timed out (`ETIMEDOUT` across shards); authentication, read-only `evaluations`/`tasks` inspection, and Atlas **backup restoration verification remain UNVERIFIED**. Zero production Atlas access, `schemaVersion` backfill, record cleanup, or index synchronization (`autoIndex: false`) is permitted until Layer 4 (`DEC-02` 8-step inspection + verified backup restore drill + Owner sign-off) completes cleanly (`DR-06`, `GOV-02`, `RSK-01`, `QA-10`). |

---

## 3. Workstream 01 Consolidated `REQ-01`–`REQ-17` Validation Matrix

| `REQ` ID | Institutional Decision Required | Why Decision Matters | Proposed ASTU Office (`SH-*`) | Evidence Required | Questions to Answer | Decision Record Format | Tracking Owner Slot | Workstream 01 Status | Downstream Application Impact |
|---|---|---|---|---|---|---|---|---|---|
| **`REQ-01`** | Official staff categories, sub-tracks, academic ranks & template applicability | Prevents guessing how academic vs admin/technical staff map to distinct templates | `SH-01` (HR), `SH-03` (Units) | `EVD-DOC-01` | `Q1` | `HR-DEC-01` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationTemplate.applicableCategories`, `User.employeeCategory`, `lib/validation.js` enum verification |
| **`REQ-02`** | Cycle cadence (annual/semester/probation), open/close windows & Gregorian/Ethiopian calendar rule | Prevents assuming cycle dates or `Africa/Addis_Ababa` calendar cutoffs | `SH-01` (HR), `SH-02` (Leadership/Academic) | `EVD-DOC-02` | `Q2`, `Q3` | `HR-DEC-02` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationCycle` (`cycleType`, `periodStart`/`End`, component windows, `L10N-04` date UI adapter) |
| **`REQ-03`** | Participating components (`self`, `peer`, `supervisor`, `committee`, external), weights (`100%`) & missing-component rule | Replaces legacy retired ratios; templates require exact weights summing to `100%` | `SH-01` (HR), `SH-02`, `SH-03` | `EVD-DOC-03` | `Q5`, `Q6` | `HR-DEC-03` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationTemplate.components[]`, `missingComponentPolicy` (`fail_completeness`/`renormalize`/`zero_fill`) |
| **`REQ-04`** | Rating scale (`1–4`/`1–5`/`0–100`), normalization (`DEC-06`), rounding & grading bands (`DEC-07`) | Ensures computed percentages and qualitative bands reflect official Senate/HR rules | `SH-01` (HR), `SH-05` (QA), `SH-02` | `EVD-DOC-04` | `Q8`, `Q9` | `HR-DEC-04` | `Unassigned — ASTU HR & QA Lead` | **`PENDING INSTITUTIONAL RESPONSE`** *(Engine ready; `REQUIRES OWNER ACCEPTANCE` if custom math needed)* | `ratingScale`, `normalizationMode`, `performanceBands[]`, `EvaluationCycle.requirePerformanceBands` |
| **`REQ-05`** | Institutional criteria catalogs & custom goal-setting rules (`allowCustomGoals`, weight cap) | Determines fixed competency lists vs employee-proposed KPIs | `SH-01` (HR), `SH-03`, `SH-04` | `EVD-DOC-03` | `Q7` | `HR-DEC-05` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `components[].sections[].criteria[]`, `allowCustomGoals`, `maxCustomGoalWeight` |
| **`REQ-06`** | Student course evaluation authorization & Registrar/SIS governance (`DEC-08`) | `DEC-08` blocks student evaluation (`422`) until Academic VP/Senate/Registrar ratify | `SH-02` (Acad VP), `SH-05` (QA/Registrar), `SH-07` | `EVD-DOC-05` | `Q10` | `HR-DEC-06` | `Unassigned — Academic Affairs / QA Lead` | **`PENDING INSTITUTIONAL RESPONSE`** *(Locked off; **`REQUIRES OWNER ACCEPTANCE`** if enabled)* | `EvaluationCycle.enableStudentEvaluation`, `external_import` (`INT-06` authz & feed design) |
| **`REQ-07`** | Multi-step review, calibration & approval hierarchy per unit tier (`DEC-01`) | Multi-step approval stays blocked (`[]`) until official step sequence per unit is confirmed | `SH-01`, `SH-02`, `SH-03`, `SH-04` | `EVD-DOC-06` | `Q11` | `HR-DEC-07` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** *(Locked to 3 roles; **`REQUIRES OWNER ACCEPTANCE`** if role change asked)* | `EvaluationTemplate.approvalChainTemplate[]`, `EvaluationCycle.requireMultiStepApproval`, `approve-step` |
| **`REQ-08`** | Peer eligibility, rater min/max counts, upward feedback & `minPeersForAggregate` (`DEC-03`) | Protects peer anonymity while defining legitimate rater assignment rules | `SH-01` (HR), `SH-05` (QA), `SH-03` | `EVD-DOC-07` | `Q12` | `HR-DEC-08` | `Unassigned — ASTU HR & QA Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `component.minRaters`/`maxRaters`, `visibilityPolicy.peerAnonymity`, `minPeersForAggregate` |
| **`REQ-09`** | Blind self-evaluation timing, comment visibility, release timing & acknowledgment (`DEC-03`) | Prevents premature disclosure of drafts/comments prior to authorized finalization | `SH-01` (HR), `SH-06` (Legal), `SH-04` | `EVD-DOC-07` | `Q13` | `HR-DEC-09` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `visibilityPolicy.blindSupervisorUntilSelfSubmitted`, `releaseDetailsToEvaluateeOn`, `/acknowledge` |
| **`REQ-10`** | Mandatory evidence criteria, allowed file formats, MB quotas & storage retention (`DEC-04`) | Aligns HR portfolio standards with ICT private S3 & AV controls (`ACT-02`) | `SH-01` (HR), `SH-07` (ICT) | `EVD-DOC-08` | `Q15` | `HR-DEC-10` | `Unassigned — ASTU HR & ICT Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `criterion.requiresEvidence`, `ALLOWED_EVIDENCE_MIME_MAP`, `MAX_EVIDENCE_BYTES` (`5MB` code ceiling) |
| **`REQ-11`** | Pre-approval revision policy & post-finalization appeals (`windowDays`, adjudicator — `DEC-09`) | Appeals stay disabled (`422`) until HR/Legal ratify eligibility & adjudication authority | `SH-01` (HR), `SH-06` (Legal), `SH-02` | `EVD-DOC-09` | `Q16` | `HR-DEC-11` | `Unassigned — ASTU HR & Legal Lead` | **`PENDING INSTITUTIONAL RESPONSE`** *(Locked off; **`REQUIRES OWNER ACCEPTANCE`** if custom adjudicator needed)* | `EvaluationCycle.appealConfig`, `/review`, `/appeal`, `/resolve-appeal` |
| **`REQ-12`** | Mid-cycle transfers, leaves (`on_leave`/`suspended`), separations & min active days | Determines `orgSnapshot` supervisor reassignments vs `exempt` status criteria | `SH-01` (HR), `SH-06` (Legal), `SH-03` | `EVD-DOC-02` | `Q14` | `HR-DEC-12` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationAssignment.orgSnapshot`, `/override` (`exempt`, `reassign_supervisor`), `excludeStatuses` |
| **`REQ-13`** | Probationary, contract & temporary staff eligibility & tenure cutoffs | Sets `minTenureDays` and probation template applicability | `SH-01` (HR), `SH-06` (Legal) | `EVD-DOC-01` | `Q4` | `HR-DEC-13` | `Unassigned — ASTU HR Policy Coordinator` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationCycle.eligibilityRules.minTenureDays`, `applicableEmploymentTypes`, `cycleType: 'probation'` |
| **`REQ-14`** | Official printed PDF transcript letterhead, contact block, signatures & EN/AM/OM scope (`DEC-05`) | Replaces dev placeholder banner (`Pending REQ-14`) on official PDF exports | `SH-01` (HR), `SH-02`, `SH-07` | `EVD-DOC-10` | `REQ-14` | `HR-DEC-14` | `Unassigned — ASTU HR & Leadership Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `lib/reports/pdfRenderer.js` headers/logos/signatories, `app/layout.js` `L10N-01` language scope |
| **`REQ-15`** | Notification channels (`INT-02` SMTP vs inbox), deadline reminders & overdue escalation | Controls email dispatch activation and automated reminder requirements | `SH-01` (HR), `SH-07` (ICT), `SH-04` | `EVD-DOC-11` | `Q17` | `HR-DEC-15` | `Unassigned — ASTU HR & ICT Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `Notification`, `emailAdapter.js` (`ENABLE_EMAIL_DELIVERY`), reminder scheduler (code addition if cron needed) |
| **`REQ-16`** | Statutory retention years, quarantine retention & extraordinary closed-cycle amendment rules | Legal compliance cannot be claimed without signed statutory retention policy (`GOV-07`) | `SH-06` (Legal), `SH-01` (HR), `SH-02` | `EVD-DOC-12` | `Q18` | `HR-DEC-16` | `Unassigned — ASTU Legal & Records Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `AuditLog`, `EvaluationEvidence.retentionLockUntil`, `EVIDENCE_QUARANTINE_RETENTION`, DB backup retention |
| **`REQ-17`** | Executive analytics KPIs & `minGroupSizeForStats` small-unit disclosure cutoff | Prevents re-identifying individuals inside small unit aggregate stats (`REP-05`) | `SH-01` (HR), `SH-05` (QA), `SH-02` | `EVD-DOC-13` | Analytics SOP | `HR-DEC-17` | `Unassigned — ASTU HR & QA Lead` | **`PENDING INSTITUTIONAL RESPONSE`** | `EvaluationCycle.visibilityPolicy.minGroupSizeForStats`, `analyticsService.js`, `/api/reports/evaluations/summary` |
