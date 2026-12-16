/**
 * Formula-safe RFC-4180 CSV builder & streamer (Part 2.2 / REP-07 / THREAT-09).
 * Prevents spreadsheet CSV injection (=, +, -, @, tab, CR) and supports UTF-8 BOM
 * for Amharic / Ethiopic character compatibility in Excel and LibreOffice.
 */

const FORMULA_TRIGGER_RE = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;

export function neutralizeFormulaCell(rawValue) {
  if (rawValue === null || rawValue === undefined) return '';
  if (rawValue instanceof Date) {
    return Number.isNaN(rawValue.getTime()) ? '' : rawValue.toISOString();
  }
  const str = String(rawValue);
  if (!str) return '';
  if (FORMULA_TRIGGER_RE.test(str) || /^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function escapeCsvCell(rawValue) {
  const safe = neutralizeFormulaCell(rawValue);
  if (
    safe.includes(',') ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.includes('\r') ||
    safe.startsWith("'")
  ) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatCsvRow(values = []) {
  return `${values.map((v) => escapeCsvCell(v)).join(',')}\r\n`;
}

export function buildCsvString({ columns = [], rows = [], includeBom = true } = {}) {
  const headerLine = formatCsvRow(columns.map((c) => c.header || c.key || ''));
  const lines = rows.map((row) =>
    formatCsvRow(
      columns.map((c) => {
        if (typeof c.accessor === 'function') return c.accessor(row);
        return row?.[c.key];
      })
    )
  );
  const body = headerLine + lines.join('');
  return includeBom ? `\uFEFF${body}` : body;
}

/**
 * Streams large CSV datasets row-by-row via Web ReadableStream so large institutional exports
 * do not spike server memory.
 */
export function createCsvReadableStream({
  columns = [],
  rowChunksAsyncIterable,
  includeBom = true,
}) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        if (includeBom) {
          controller.enqueue(encoder.encode('\uFEFF'));
        }
        controller.enqueue(encoder.encode(formatCsvRow(columns.map((c) => c.header || c.key || ''))));

        for await (const batch of rowChunksAsyncIterable) {
          let chunkStr = '';
          for (const row of batch) {
            chunkStr += formatCsvRow(
              columns.map((c) => {
                if (typeof c.accessor === 'function') return c.accessor(row);
                return row?.[c.key];
              })
            );
          }
          if (chunkStr) {
            controller.enqueue(encoder.encode(chunkStr));
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}
