import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

/**
 * Server-side multilingual PDF renderer (Part 2.1 / DEC-05 / REP-06).
 * Uses PDFKit + SIL OFL 1.1 bundled Noto Sans & Noto Sans Ethiopic TTF fonts
 * to render English and Amharic / Ge'ez scripts deterministically with pagination,
 * headers, footers, and page numbering. Zero client-DOM screenshots.
 */

const ETHIOPIC_CHAR_RE = /[\u1200-\u137F\u1380-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/;

export function resolveReportFontPaths() {
  const localDir = path.resolve(process.cwd(), 'assets', 'fonts');
  const paths = {
    latinRegular: path.join(localDir, 'NotoSans_400Regular.ttf'),
    latinBold: path.join(localDir, 'NotoSans_700Bold.ttf'),
    ethiopicRegular: path.join(localDir, 'NotoSansEthiopic_400Regular.ttf'),
    ethiopicBold: path.join(localDir, 'NotoSansEthiopic_700Bold.ttf'),
  };

  // Fallback to node_modules if assets/fonts not found
  if (!fs.existsSync(paths.latinRegular)) {
    paths.latinRegular = path.resolve(
      process.cwd(),
      'node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf'
    );
  }
  if (!fs.existsSync(paths.latinBold)) {
    paths.latinBold = path.resolve(
      process.cwd(),
      'node_modules/@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf'
    );
  }
  if (!fs.existsSync(paths.ethiopicRegular)) {
    paths.ethiopicRegular = path.resolve(
      process.cwd(),
      'node_modules/@expo-google-fonts/noto-sans-ethiopic/400Regular/NotoSansEthiopic_400Regular.ttf'
    );
  }
  if (!fs.existsSync(paths.ethiopicBold)) {
    paths.ethiopicBold = path.resolve(
      process.cwd(),
      'node_modules/@expo-google-fonts/noto-sans-ethiopic/700Bold/NotoSansEthiopic_700Bold.ttf'
    );
  }

  for (const [key, p] of Object.entries(paths)) {
    if (!fs.existsSync(p)) {
      throw new Error(`Required PDF font asset missing (${key}): ${p}`);
    }
  }
  return paths;
}

/**
 * Splits mixed Unicode text into contiguous Latin/digit vs Ethiopic/Ge'ez font runs
 * so PDFKit can embed and shape both scripts on the same line or wrapped paragraph.
 */
export function splitBilingualRuns(text) {
  const input = String(text ?? '');
  if (!input) return [];

  const runs = [];
  let currentText = '';
  let currentEthiopic = null;

  for (const ch of input) {
    const isEth = ETHIOPIC_CHAR_RE.test(ch);
    const keepCurrent =
      currentEthiopic !== null &&
      (isEth === currentEthiopic || (!isEth && (ch === ' ' || ch === '\t') && currentEthiopic));

    if (currentEthiopic === null) {
      currentEthiopic = isEth;
      currentText = ch;
    } else if (keepCurrent) {
      currentText += ch;
    } else {
      runs.push({ text: currentText, isEthiopic: currentEthiopic });
      currentEthiopic = isEth;
      currentText = ch;
    }
  }
  if (currentText) {
    runs.push({ text: currentText, isEthiopic: Boolean(currentEthiopic) });
  }
  return runs;
}

function selectFontName(isEthiopic, bold) {
  if (isEthiopic) return bold ? 'NotoEthiopicBold' : 'NotoEthiopic';
  return bold ? 'NotoSansBold' : 'NotoSans';
}

export function measureMixedTextHeight(doc, text, { width, fontSize = 9.5, bold = false, lineGap = 2 } = {}) {
  const runs = splitBilingualRuns(text);
  if (runs.length === 0) return fontSize + lineGap + 2;
  if (runs.every((r) => !r.isEthiopic)) {
    doc.font(selectFontName(false, bold)).fontSize(fontSize);
    return doc.heightOfString(String(text), { width, lineGap });
  }
  if (runs.every((r) => r.isEthiopic)) {
    doc.font(selectFontName(true, bold)).fontSize(fontSize);
    return doc.heightOfString(String(text), { width, lineGap });
  }
  // Mixed-script runs wrap slightly more generously across font switches
  let maxEst = 0;
  for (const r of runs) {
    doc.font(selectFontName(r.isEthiopic, bold)).fontSize(fontSize);
    maxEst += doc.widthOfString(r.text);
  }
  const approxLines = Math.max(1, Math.ceil((maxEst * 1.12) / Math.max(40, width)));
  const explicitLines = String(text).split('\n').length - 1;
  return (approxLines + explicitLines) * (fontSize * 1.35 + lineGap);
}

export function drawMixedText(
  doc,
  text,
  { x, y, width, fontSize = 9.5, bold = false, color = '#111827', align = 'left', lineGap = 2 } = {}
) {
  const runs = splitBilingualRuns(text);
  doc.fillColor(color).fontSize(fontSize);

  if (runs.length === 0) {
    return y;
  }

  if (runs.length === 1) {
    doc.font(selectFontName(runs[0].isEthiopic, bold));
    doc.text(runs[0].text, x, y, { width, align, lineGap });
    return doc.y;
  }

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const isFirst = i === 0;
    const isLast = i === runs.length - 1;
    doc.font(selectFontName(run.isEthiopic, bold)).fontSize(fontSize);
    if (isFirst) {
      doc.text(run.text, x, y, { width, align, lineGap, continued: !isLast });
    } else {
      doc.text(run.text, { width, align, lineGap, continued: !isLast });
    }
  }
  return doc.y;
}

function registerFonts(doc) {
  const fonts = resolveReportFontPaths();
  doc.registerFont('NotoSans', fonts.latinRegular);
  doc.registerFont('NotoSansBold', fonts.latinBold);
  doc.registerFont('NotoEthiopic', fonts.ethiopicRegular);
  doc.registerFont('NotoEthiopicBold', fonts.ethiopicBold);
}

function drawPageChrome(doc, { headerTitle, subtitle, placeholderBanner }) {
  const pageLeft = doc.page.margins.left;
  const pageRight = doc.page.width - doc.page.margins.right;
  const contentWidth = pageRight - pageLeft;

  doc.save();
  doc.rect(pageLeft, 28, contentWidth, 44).fill('#312e81');
  drawMixedText(doc, headerTitle, {
    x: pageLeft + 12,
    y: 35,
    width: contentWidth - 24,
    fontSize: 12,
    bold: true,
    color: '#ffffff',
  });
  drawMixedText(doc, subtitle, {
    x: pageLeft + 12,
    y: 52,
    width: contentWidth - 24,
    fontSize: 8.5,
    bold: false,
    color: '#e0e7ff',
  });

  if (placeholderBanner) {
    doc.rect(pageLeft, 76, contentWidth, 18).fill('#fef3c7');
    drawMixedText(doc, placeholderBanner, {
      x: pageLeft + 8,
      y: 80,
      width: contentWidth - 16,
      fontSize: 7.5,
      bold: false,
      color: '#92400e',
    });
  }
  doc.restore();
  doc.y = placeholderBanner ? 104 : 84;
}

function buildFooterText({ footerNote, generatedAtIso, correlationId }) {
  const base =
    footerNote ||
    `ASTU-EPMS Official Export Preview (Dev Template — Pending REQ-14) | Generated: ${generatedAtIso}`;
  return correlationId ? `${base} | Ref: ${correlationId}` : base;
}

function stampFootersAndPageNumbers(doc, { footerText }) {
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let i = range.start; i < range.start + totalPages; i++) {
    doc.switchToPage(i);
    const savedBottom = doc.page.margins.bottom;
    const pageLeft = doc.page.margins.left;
    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const footerY = doc.page.height - savedBottom + 8;

    doc
      .save()
      .strokeColor('#e5e7eb')
      .lineWidth(0.75)
      .moveTo(pageLeft, footerY - 4)
      .lineTo(pageLeft + pageWidth, footerY - 4)
      .stroke();

    // Prevent PDFKit from auto-creating overflow pages when writing inside bottom margin
    doc.page.margins.bottom = 0;
    try {
      drawMixedText(doc, footerText, {
        x: pageLeft,
        y: footerY,
        width: pageWidth - 92,
        fontSize: 7.5,
        lineGap: 1,
        color: '#6b7280',
      });
      drawMixedText(doc, `Page ${i + 1} of ${totalPages}`, {
        x: pageLeft + pageWidth - 85,
        y: footerY,
        width: 85,
        fontSize: 7.5,
        bold: true,
        lineGap: 1,
        color: '#374151',
        align: 'right',
      });
    } finally {
      doc.page.margins.bottom = savedBottom;
      doc.restore();
    }
  }
}

function ensurePageSpace(doc, requiredHeight, chromeOpts) {
  const limitY = doc.page.height - doc.page.margins.bottom - 18;
  if (doc.y + requiredHeight > limitY) {
    doc.addPage();
    drawPageChrome(doc, chromeOpts);
  }
}

function drawTable(doc, { columns, rows, chromeOpts }) {
  const startX = doc.page.margins.left;
  const tableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const drawHeaderRow = () => {
    const rowY = doc.y;
    const headerH = 22;
    doc.save();
    doc.rect(startX, rowY, tableWidth, headerH).fill('#f3f4f6');
    doc.rect(startX, rowY, tableWidth, headerH).strokeColor('#d1d5db').lineWidth(0.5).stroke();
    let colX = startX;
    for (const col of columns) {
      const colW = col.width;
      drawMixedText(doc, col.header, {
        x: colX + 5,
        y: rowY + 6,
        width: colW - 10,
        fontSize: 8.5,
        bold: true,
        color: '#111827',
        align: col.align || 'left',
      });
      colX += colW;
    }
    doc.restore();
    doc.y = rowY + headerH;
  };

  ensurePageSpace(doc, 46, chromeOpts);
  drawHeaderRow();

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    let maxH = 18;
    for (const col of columns) {
      const val = col.accessor ? col.accessor(row) : row[col.key];
      const h = measureMixedTextHeight(doc, String(val ?? '—'), {
        width: col.width - 10,
        fontSize: 8.5,
      });
      maxH = Math.max(maxH, h + 10);
    }

    const limitY = doc.page.height - doc.page.margins.bottom - 18;
    if (doc.y + maxH > limitY) {
      doc.addPage();
      drawPageChrome(doc, chromeOpts);
      drawHeaderRow();
    }

    const rowY = doc.y;
    doc.save();
    if (idx % 2 === 1) {
      doc.rect(startX, rowY, tableWidth, maxH).fill('#fafafa');
    }
    doc.rect(startX, rowY, tableWidth, maxH).strokeColor('#e5e7eb').lineWidth(0.5).stroke();

    let colX = startX;
    for (const col of columns) {
      const val = col.accessor ? col.accessor(row) : row[col.key];
      drawMixedText(doc, String(val ?? '—'), {
        x: colX + 5,
        y: rowY + 5,
        width: col.width - 10,
        fontSize: 8.5,
        color: '#1f2937',
        align: col.align || 'left',
      });
      colX += col.width;
    }
    doc.restore();
    doc.y = rowY + maxH;
  }
  doc.y += 10;
}

/**
 * Generates an official server-side PDF buffer from structured evaluation transcript or summary data.
 */
export async function renderEvaluationPdfBuffer({
  title = 'ASTU Performance Evaluation Report / የአፈጻጸም ግምገማ ሪፖርት',
  subtitle = 'Adama Science and Technology University (ASTU) | Server-Side Verified Record',
  placeholderBanner = 'DEV TEMPLATE PREVIEW: Official ASTU HR letterhead, seal & signatory blocks pending REQ-14 confirmation.',
  metadataPairs = [],
  summaryMetrics = [],
  tables = [],
  notes = [],
  correlationId = null,
  footerNote = null,
  compress = true,
} = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 42, left: 42, right: 42, bottom: 48 },
      bufferPages: true,
      compress,
      info: {
        Title: title,
        Author: 'ASTU-EPMS Backend PDF Engine (PDFKit)',
        Subject: subtitle,
      },
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    try {
      registerFonts(doc);
      const generatedAtIso = new Date().toISOString();
      const footerText = buildFooterText({ footerNote, generatedAtIso, correlationId });
      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const measuredFooterH = measureMixedTextHeight(doc, footerText, {
        width: pageWidth - 92,
        fontSize: 7.5,
        lineGap: 1,
      });
      const reservedBottom = Math.min(180, Math.max(48, Math.ceil(measuredFooterH) + 22));
      doc.options.margins.bottom = reservedBottom;
      doc.page.margins.bottom = reservedBottom;

      const chromeOpts = { headerTitle: title, subtitle, placeholderBanner };
      drawPageChrome(doc, chromeOpts);

      const pageLeft = doc.page.margins.left;
      const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      // Key-Value Metadata Box
      if (metadataPairs.length > 0) {
        ensurePageSpace(doc, 60, chromeOpts);
        const startY = doc.y;
        for (const pair of metadataPairs) {
          ensurePageSpace(doc, 18, chromeOpts);
          const y = doc.y;
          drawMixedText(doc, `${pair.label}:`, {
            x: pageLeft,
            y,
            width: 155,
            fontSize: 9,
            bold: true,
            color: '#374151',
          });
          const endY = drawMixedText(doc, String(pair.value ?? '—'), {
            x: pageLeft + 160,
            y,
            width: contentWidth - 160,
            fontSize: 9,
            color: '#111827',
          });
          doc.y = Math.max(y + 15, endY + 2);
        }
        doc.y = Math.max(startY + 12, doc.y + 8);
      }

      // Summary Metrics Band
      if (summaryMetrics.length > 0) {
        ensurePageSpace(doc, 52, chromeOpts);
        const boxW = Math.floor((contentWidth - (summaryMetrics.length - 1) * 8) / summaryMetrics.length);
        const boxY = doc.y;
        summaryMetrics.forEach((m, idx) => {
          const bx = pageLeft + idx * (boxW + 8);
          doc.save();
          doc.roundedRect(bx, boxY, boxW, 42, 4).fill('#eef2ff');
          doc.roundedRect(bx, boxY, boxW, 42, 4).strokeColor('#c7d2fe').lineWidth(0.75).stroke();
          drawMixedText(doc, String(m.label || ''), {
            x: bx + 8,
            y: boxY + 6,
            width: boxW - 16,
            fontSize: 7.5,
            bold: true,
            color: '#4338ca',
          });
          drawMixedText(doc, String(m.value ?? '—'), {
            x: bx + 8,
            y: boxY + 20,
            width: boxW - 16,
            fontSize: 11,
            bold: true,
            color: '#1e1b4b',
          });
          doc.restore();
        });
        doc.y = boxY + 54;
      }

      // Data Tables
      for (const tbl of tables) {
        ensurePageSpace(doc, 54, chromeOpts);
        if (tbl.sectionTitle) {
          const nextY = drawMixedText(doc, tbl.sectionTitle, {
            x: pageLeft,
            y: doc.y,
            width: contentWidth,
            fontSize: 10.5,
            bold: true,
            color: '#1e1b4b',
          });
          doc.y = nextY + 6;
        }
        if (Array.isArray(tbl.rows) && tbl.rows.length > 0) {
          drawTable(doc, { columns: tbl.columns, rows: tbl.rows, chromeOpts });
        } else {
          const emptyEnd = drawMixedText(doc, tbl.emptyText || 'No records available.', {
            x: pageLeft,
            y: doc.y,
            width: contentWidth,
            fontSize: 8.5,
            color: '#6b7280',
          });
          doc.y = emptyEnd + 10;
        }
      }

      // Explanatory Notes / Policy Disclosures
      if (notes.length > 0) {
        ensurePageSpace(doc, 36, chromeOpts);
        const hEnd = drawMixedText(doc, 'Institutional & Privacy Notices / ማሳሰቢያዎች', {
          x: pageLeft,
          y: doc.y,
          width: contentWidth,
          fontSize: 9.5,
          bold: true,
          color: '#374151',
        });
        doc.y = hEnd + 4;
        for (const note of notes) {
          ensurePageSpace(doc, 24, chromeOpts);
          const nEnd = drawMixedText(doc, `• ${note}`, {
            x: pageLeft + 4,
            y: doc.y,
            width: contentWidth - 8,
            fontSize: 8.5,
            color: '#4b5563',
          });
          doc.y = nEnd + 3;
        }
      }

      stampFootersAndPageNumbers(doc, { footerText });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
