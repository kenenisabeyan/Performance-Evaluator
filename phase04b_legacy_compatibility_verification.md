# Phase 04B — Legacy Evaluation Compatibility & Submission Safety Verification (ASTU-EPMS)

**Date:** 2026-12-04  
**Phase:** Phase 04B — Owner Review Corrections & Final Verification  
**Scope:** Legacy endpoints `/api/self-evaluation/submit`, `/api/peer-evaluation/submit`, `/api/evaluations`, `/api/evaluations/legacy`, `/api/employee/evaluation-results`, `/api/reports/generate-pdf`, and their UI consumers.

---

## 1. Original Defect Audit (`AUD-03`) — Before vs. After

### Inspected Legacy UI Consumers
1. [app/employee/self-evaluation-form/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/self-evaluation-form/page.jsx) — Fetches `/api/employee/tasks`, presents `1–4` Likert radio buttons (`rank`), and posts `{ userId, tasks: [{ id, name, weight, rank, evaluationCriteria }], total, totalRank }` to `/api/self-evaluation/submit`.
2. [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx) — Fetches `/api/tasks?assignedTo=...&category=peer_evaluation`, flattens `evaluationCriteria` into `{ id: "${taskId}-${idx}", name, weight, rank }` with `1–4` Likert buttons, and posts `{ evaluateeId, tasks, totalRank, totalScore, date }` to `/api/peer-evaluation/submit`.
3. [components/forms/ SelfEvaluationForm.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/%20SelfEvaluationForm.jsx) — Table UI (`No. | Tasks | Out of (100%)`) posting `{ typeOfWork, rank, year, tasks: [{ no, task, score }] }` to `/api/self-evaluation/submit`.
4. [components/forms/PeerSelectionTable.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/components/forms/PeerSelectionTable.jsx) — Same table UI (`No. | Tasks | Out of (100%)`) plus `evaluateeId`, posting to `/api/peer-evaluation/submit`.
5. [app/employee/employee-result/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/employee-result/page.jsx) — Client UI consuming `GET /api/employee/evaluation-results` (and exporting rendered DOM via client `jspdf` / `html2canvas`).

### Exact Request-to-Database Mapping Before Correction (Source Inspection)
- **[app/api/self-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/self-evaluation/submit/route.js):**
  - Previously mapped `weight: Number(t.no ?? t.weight ?? 0)` (row serial numbers `1, 2, 3...` from Consumer 3 became criterion weights!).
  - Previously mapped `score: Number(t.score ?? t.rank ?? 0)` (raw `1–4` ratings from Consumer 1 were stored directly on the `0–100` `score` field, yielding `overallScore: 4` for top rating `4`).
  - Lacked server validation for `NaN`, out-of-range scores/weights, empty criterion titles, client `overallScore` overrides, and audit logging.
- **[app/api/peer-evaluation/submit/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/peer-evaluation/submit/route.js):**
  - Branch 1 (`tasks[0]?.task !== undefined`, Consumer 4): previously mapped `weight: Number(t.no || 0)` and `score: Number(t.score || 0)`.
  - Branch 2 (`else if`, Consumer 2): previously mapped `weight: Number(t.weight || 0)` and `score: Number(t.rank || 0)` (`rank: 4` stored as `score: 4`, yielding `4%`!).
  - Did not reject inactive evaluatees (`evaluatee.isActive === false`) or verify task criterion weights against DB `Task` records, and wrote no `AuditLog`.
- **[app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js):**
  - Previously queried `{ evaluatee: auth.user._id, status: { $in: ['submitted', 'reviewed', 'approved'] }, isActive: true }` without `schemaVersion: { $ne: 2 }`, leaking unapproved supervisor/peer submissions to evaluatees and mixing Phase 04 `v2` evaluations.

---

## 2. Backward-Compatible Fixes Implemented

- **Finding F-01 (`AUD-03` — Critical — RESOLVED):**
  - Created [lib/evaluation/legacySubmission.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/evaluation/legacySubmission.js) (`normalizeLegacyCriteria`, `loadAuthoritativeTaskMaps`) and updated both `/api/self-evaluation/submit` and `/api/peer-evaluation/submit`:
    1. **Row serial `t.no` never becomes `weight`:** When tasks arrive from `{ no, task, score }` forms without explicit weights, equal server-computed weights summing to `100` are assigned (`roundHalfUp`).
    2. **Authoritative DB `Task` weight verification:** When item `id` matches active DB `Task` records (`self_evaluation` `maxScore` or `peer_evaluation` `${taskId}-${idx}` criterion weight), server DB weight is enforced and any client `weight` mismatch is rejected with HTTP `422`.
    3. **Likert `1–4` normalization:** Rank submissions require integer `rank` in `[1, 4]` via `normalizeRawRating` (`25 / 50 / 75 / 100`), persisting `rawRating`, `normalizedScore`, and `score: normalizedScore`.
    4. **Strict validation & server authority:** Direct `score` inputs require finite values in `[0, 100]`; simultaneous `rank`+`score` conflicts reject (`422`); client `overallScore`, `evaluator` spoofing, `status` overrides, and `schemaVersion: 2` payloads are rejected (`422` / `403`); `schemaVersion: 1` is set explicitly and `AuditLog` (`EVALUATION_SUBMITTED`) is recorded.
  - Also hardened `POST /api/evaluations` in [app/api/evaluations/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/evaluations/route.js) with `normalizeLegacyCriteria` and explicit rejection of client `overallScore`/`evaluator` overrides.
- **Finding F-06 (Legacy Self-Results Privacy — High — RESOLVED):**
  - Updated [app/api/employee/evaluation-results/route.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/api/employee/evaluation-results/route.js) to filter strictly `{ evaluatee: auth.user._id, schemaVersion: { $ne: 2 }, status: 'approved', isActive: true }`.

---

## 3. Verification & Persisted Document Evidence

- **Unit Verification ([tests/phase04b-scoring-engine.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-scoring-engine.test.mjs), Test 9):** Proves `{ no: 1 / 99, task, score }` assigns `[50%, 50%]`, `1–4` ranks normalize to `100 / 50`, and invalid ranks (`0`, `5`), out-of-range scores (`-1`, `150`), and tampered task weights throw `ScoringValidationError` (`422`).
- **Isolated MongoDB Integration & Persistence Verification ([tests/phase04b-evaluation-integration.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04b-evaluation-integration.test.mjs), Subtest 8):**
  - Inspects actual saved MongoDB documents (`Evaluation.findById(...)`):
    - Self `rank=4` -> `schemaVersion: 1`, `criteria[0].rawRating === 4`, `criteria[0].score === 100`, `overallScore === 100`.
    - Table `{ no: 1 / 99, task, score }` -> `criteria[0].weight === 50`, `criteria[1].weight === 50`, `overallScore === 90`.
    - Peer Task criteria (`60%` rank `4`, `40%` rank `2`) -> persisted `weights: [60, 40]`, `scores: [100, 50]`, `overallScore === 80`, `evaluator === empA1`, `evaluatee === empA2`, `status === 'submitted'`.
    - Rejects `rank: 5`, `rank: 2.5`, tampered task weights (`422`), `overallScore` override (`422`), blank criterion (`422`), out-of-range `score: 140` (`422`), and `evaluator` spoof (`403`).
    - Confirms `/api/employee/evaluation-results` returns `evaluation: null` while peer evaluation is `'submitted'`, and returns `peerMark: 80` after `'approved'`.
- **Historical Data Safety:** Zero existing historical `v1` records were altered, deleted, migrated, or backfilled; `/api/evaluations/legacy` continues reading `{ schemaVersion: { $ne: 2 }, isActive: true }`.

---

## 4. Compatibility Implications & Transition Strategy (`COR-11`)
- All 4 existing legacy UI forms continue functioning without client breakage (`total`, `totalRank`, `totalScore` preview keys are tolerated cleanly while ignored for persisted scoring).
- **Remaining Limitation:** [app/employee/peer-evaluation/page.jsx](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/app/employee/peer-evaluation/page.jsx) displays `((rank * weight) / 4) * 0.15` in the browser preview card whereas `/api/peer-evaluation/submit` persists `0–100` normalized criterion scores. Legacy submit endpoints remain scheduled for deprecation (`410 Gone`) in **Phase 04D** once v2 UI workflows replace legacy forms.
