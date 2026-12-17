# Phase 04E PDF & Localization Engineering Report

**Document ID:** `ASTU-EPMS-P04E-02`  
**Phase:** Phase 04E  
**Date:** 2026-12-17  

---

## 1. Server-Side PDF Architecture (`DEC-05` / `REP-06`)

Client-side DOM screenshot generation (`jspdf` + `html2canvas`) was removed cleanly and replaced with deterministic server-side rendering via **`pdfkit`** ([lib/reports/pdfRenderer.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/pdfRenderer.js)).

### 1.1 Bundled Fonts & Licensing
The following TrueType fonts were extracted from npm packages into [assets/fonts/](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/assets/fonts/) alongside [OFL-1.1.txt](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/assets/fonts/OFL-1.1.txt) (SIL Open Font License 1.1):
- `NotoSans_400Regular.ttf` (`629,024` bytes)
- `NotoSans_700Bold.ttf` (`630,968` bytes)
- `NotoSansEthiopic_400Regular.ttf` (`366,892` bytes)
- `NotoSansEthiopic_700Bold.ttf` (`366,840` bytes)

### 1.2 Next.js Deployment Bundling
Configured in [next.config.mjs](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/next.config.mjs):
- `serverExternalPackages: ['pdfkit']` (ensures PDFKit resolves `.afm` metrics cleanly in Next.js server builds)
- `outputFileTracingIncludes: { '/api/reports/**': ['./assets/fonts/**'] }` (guarantees font files travel cleanly inside production server trace outputs)

---

## 2. Ethiopic / Amharic & English Bilingual Support (`L10N-01`..`03`)

- `splitBilingualRuns()` splits strings into contiguous Unicode Ethiopic/Ge'ez runs (`[\u1200-\u137F\u1380-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]`) and Latin/numeric runs, switching between `NotoSansEthiopic` and `NotoSans` dynamically so mixed English + Amharic titles, employee names, cycle names (e.g., `2026 Cycle / የ2026 ግምገማ`), and disclaimers render within the same line and wrap cleanly across multi-line cells.
- CSV exports prepend a UTF-8 Byte Order Mark (`\uFEFF`) by default (`includeBom: true` in [lib/reports/csvExport.js](file:///C:/Users/kenenisa/Desktop/Performance%20Evaluator/lib/reports/csvExport.js)) so Microsoft Excel and LibreOffice Calc preserve Ethiopic Unicode text without garbling characters.

---

## 3. Remaining Institutional Dependencies (Unfabricated Policy Items)

1. **`REQ-14` (`ACT-03` Official Letterhead, Seals & Signature Design):** Generated PDFs display an honest unconfigured template disclosure notice (`Pending REQ-14`). Official university crests, seals, watermark placement, and signatory titles await written ASTU HR / Registrar approval.
2. **`L10N-04` Ethiopian Calendar Date Rendering & Dual-Language App UI Labels:** Dates render in ISO / browser Gregorian notation; official Ethiopian Calendar (`Geez`/`EC`) rules await `REQ-02` HR calendar confirmation.
3. **Afaan Oromo (`om`) Support Scope:** Latin-script Afaan Oromo text renders with `NotoSans` font metrics cleanly, while full translated UI strings remain pending `REQ-14` language policy confirmation.
