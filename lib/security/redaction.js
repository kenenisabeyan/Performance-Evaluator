/**
 * Shared non-PII, non-secret text redaction helper for CLI tools and smoke reports.
 * Zero framework or database dependencies so lightweight HTTP CLIs load fast.
 */
export function redactSensitiveText(input) {
  let out = String(input || '');
  out = out.replace(/mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, '[REDACTED_MONGO_URI]');
  out = out.replace(/https?:\/\/[^\s'"]+/gi, '[REDACTED_URL]');
  out = out.replace(/[^\s:@/'"]+:[^\s:@/'"]+@[^\s'"]+/g, '[REDACTED_CREDENTIALS]');
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  return out;
}
