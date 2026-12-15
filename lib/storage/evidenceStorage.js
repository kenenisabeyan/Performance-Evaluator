import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

/**
 * Provider-neutral private evidence storage contract (DEC-04).
 * Production environments must bind a remote ObjectStorageProvider;
 * LocalPrivateStorageAdapter is strictly limited to isolated dev & test runs.
 */

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5MB safe development default ceiling
export const MAX_ASSIGNMENT_EVIDENCE_COUNT = 25;

export const ALLOWED_EVIDENCE_MIME_MAP = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export class EvidenceValidationError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'EvidenceValidationError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Verifies file magic bytes match declared MIME type to block spoofed uploads.
 */
export function detectEvidenceExtension(buffer) {
  if (!buffer || buffer.length < 4) return null;

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function validateEvidenceBuffer(file, buffer) {
  if (!file || !buffer || buffer.length === 0) {
    throw new EvidenceValidationError(400, 'Non-empty evidence file is required');
  }
  if (buffer.length > MAX_EVIDENCE_BYTES) {
    throw new EvidenceValidationError(413, 'Evidence file exceeds maximum 5MB size limit');
  }
  const declaredExt = ALLOWED_EVIDENCE_MIME_MAP[file.type];
  if (!declaredExt) {
    throw new EvidenceValidationError(422, 'Unsupported evidence file type; allowed: PDF, JPEG, PNG, WEBP');
  }
  const detectedExt = detectEvidenceExtension(buffer);
  if (!detectedExt || detectedExt !== declaredExt) {
    throw new EvidenceValidationError(422, 'File content signature does not match declared MIME type');
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { ext: detectedExt, mimeType: file.type, sha256, sizeBytes: buffer.length };
}

/**
 * Malware scanning interface hook. Does NOT pretend to scan viruses without a real scanner;
 * marks development artifacts cleanly as `bypassed_dev` so production readiness gates flag it.
 */
export async function runMalwareScanHook(_buffer, _metadata = {}) {
  const scannerMode = process.env.EVIDENCE_AV_MODE || 'unconfigured_dev_stub';
  if (scannerMode === 'simulate_quarantine_for_test') {
    return {
      scanStatus: 'quarantined',
      scanEngine: scannerMode,
      scannedAt: new Date(),
    };
  }
  return {
    scanStatus: 'bypassed_dev',
    scanEngine: 'unconfigured_dev_stub',
    scannedAt: new Date(),
  };
}

function getLocalPrivateBaseDir() {
  const override = process.env.EVIDENCE_LOCAL_DIR;
  if (override) return path.resolve(override);
  return path.resolve(process.cwd(), 'storage', 'uploads', 'evidence');
}

function resolveSafeLocalPath(baseDir, storageKey) {
  const cleaned = String(storageKey || '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || path.isAbsolute(cleaned)) {
    throw new EvidenceValidationError(400, 'Invalid evidence storage key');
  }
  const target = path.resolve(baseDir, cleaned);
  if (target !== baseDir && !target.startsWith(`${baseDir}${path.sep}`)) {
    throw new EvidenceValidationError(403, 'Storage key escapes private storage root');
  }
  return target;
}

export class LocalPrivateStorageAdapter {
  constructor(baseDir = getLocalPrivateBaseDir()) {
    this.providerName = 'local_private';
    this.baseDir = path.resolve(baseDir);
  }

  buildStorageKey({ assignmentId, ext }) {
    const safePrefix = String(assignmentId || 'misc').replace(/[^a-zA-Z0-9_-]/g, '');
    return `${safePrefix}/${crypto.randomUUID()}.${ext}`;
  }

  async putObject({ storageKey, buffer }) {
    const dest = resolveSafeLocalPath(this.baseDir, storageKey);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buffer);
    return { storageProvider: this.providerName, storageKey };
  }

  async headObject({ storageKey }) {
    const dest = resolveSafeLocalPath(this.baseDir, storageKey);
    try {
      const stat = await fs.stat(dest);
      return { exists: true, sizeBytes: stat.size };
    } catch {
      return { exists: false, sizeBytes: 0 };
    }
  }

  async getObjectStream({ storageKey }) {
    const dest = resolveSafeLocalPath(this.baseDir, storageKey);
    const stat = await fs.stat(dest);
    const nodeStream = createReadStream(dest);
    return {
      stream: Readable.toWeb(nodeStream),
      sizeBytes: stat.size,
    };
  }

  async deleteObject({ storageKey }) {
    const dest = resolveSafeLocalPath(this.baseDir, storageKey);
    await fs.unlink(dest).catch(() => {});
  }
}

export function getEvidenceStorageProvider() {
  const configured = process.env.EVIDENCE_STORAGE_PROVIDER || 'local_private';
  if (configured === 'object_storage') {
    throw new Error('ObjectStorageAdapter is not provisioned in this environment (ACT-02)');
  }
  return new LocalPrivateStorageAdapter();
}
