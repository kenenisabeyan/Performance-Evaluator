# Phase 04E PDF Regression Report (`DEF-04E-01`)

**Document ID:** `ASTU-EPMS-P04E-PDF-REG`  
**Date:** 2026-12-19  
**Target Module:** [pdfRenderer.js](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/pdfRenderer.js)  
**Assets:** Noto Sans & Noto Sans Ethiopic SIL OFL 1.1 (`assets/fonts/`)

---

## 1. Root Cause Analysis

Before remediation, `stampFootersAndPageNumbers()` calculated `footerY = doc.page.height - doc.page.margins.bottom + 8`, which fell **inside the bottom margin flow boundary** rather than the printable area above it. In PDFKit, calling `doc.text(...)` below `doc.page.height - doc.page.margins.bottom` with non-zero bottom margin causes PDFKit's internal line wrapper to trigger automatic page breaks (`addPage()`), producing 2 blank overflow pages per real content page (`9` pages generated instead of `3` on the 55-row bilingual table fixture).

---

## 2. Implemented Fix

1. Added `buildFooterText(pageNumber, totalPages, footerText)` so footer height measurement matches rendered output consistently.
2. Measured wrapped left and right footer heights before rendering body sections, and set `doc.options.margins.bottom` and `doc.page.margins.bottom = Math.min(180, Math.max(48, Math.ceil(measuredFooterH) + 22))` (leaving room for a horizontal divider rule and wrapped multilingual footer text).
3. Inside `stampFootersAndPageNumbers()`, positioned the footer rule and text cleanly above the printable cutoff, and temporarily saved, zeroed (`doc.page.margins.bottom = 0`), and restored `doc.page.margins.bottom` around `doc.text(..., { lineBreak: false })` calls so footer rendering never triggers unintended overflow pages while preserving `doc.bufferPages()` pagination and total-page numbering (`Page X of Y`).
4. Preserved segmented mixed-script rendering (`segmentTextRuns`) using bundled `NotoSans` and `NotoSansEthiopic` fonts.

---

## 3. Executed Regression Tests & Exact Counts

Executed in [phase04e-reporting-pdf-csv.test.mjs](file:///c:/Users/kenenisa/Desktop/Performance%20Evaluator/tests/phase04e-reporting-pdf-csv.test.mjs) (included in full `npm test` run `97/97` PASS):

| Fixture Scenario | Configuration | Expected Page Count | Observed Page Count | Result |
| :--- | :--- | :--- | :--- | :--- |
| One-page summary report | 2 rows, standard footer | `1` | `1` | **PASS** |
| Controlled three-page bilingual report | 55 rows (`compress: false`, Amharic + English) | `3` | `3` | **PASS** |
| Large multi-page table report | 120 rows, repeated headers | `4`–`6` | Within `4`–`6` | **PASS** |
| Ethiopic text + long footer report | Bilingual Ethiopic sections + >140-char footer string | `1` | `1` | **PASS** |

---

## 4. Visual PDF Verification

1. Generated and inspected the uncompressed 3-page bilingual report (`compress: false`, 55 rows) directly in Chromium PDFium (`scratch/audit_pdf_preview_fixed.png`):
   - Chrome PDF viewer displays **`1 / 3`** (exact 3 pages, down from 9).
   - Headers (`ASTU Report / የአፈጻጸም ግምገማ ሪፖርት`) and repeated table column headers render on subsequent pages cleanly without overlap.
   - Footer notice and `Page 1 of 3` align inside the bottom printable zone cleanly above the lower boundary.
2. Chrome E2E (`scratch/phase04e_browser_e2e.mjs`) also downloaded `/api/reports/evaluations/export?format=pdf` for employee and manager/admin views cleanly (`%PDF-` valid headers, `10/10` checks PASS).
