import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { S3ObjectStorageAdapter } from '@/lib/storage/s3ObjectStorage';
import { incrementTelemetryCounter, logServerEvent } from '../observability/telemetry.js';

/**
 * Provider-neutral private evidence storage contract (DEC-04).
 * Production environments must bind a remote ObjectStorageProvider;
 * LocalPrivateStorageAdapter is strictly limited to isolated dev & test runs.
 */

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5MB safe development default ceiling
export const MAX_ASSIGNMENT_EVIDENCE_COUNT = 25;

export const BLOCKED_EVIDENCE_SCAN_STATUSES = new Set([
  'upload_pending',
  'pending',
  'scan_pending',
  'quarantined',
  'rejected',
  'scan_failed',
]);

/**
 * Only `clean` uploads (or `bypassed_dev` strictly outside production) are eligible
 * to be served or referenced as verified evaluation evidence.
 */
export function isEvidenceScanApproved(scanStatus, env = process.env) {
  if (scanStatus === 'clean') return true;
  if (scanStatus === 'bypassed_dev') {
    const isProd = env.NODE_ENV === 'production';
    const allowBypass = String(env.EVIDENCE_AV_ALLOW_BYPASS || '').toLowerCase() === 'true';
    return !isProd || allowBypass;
  }
  return false;
}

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
 * Scans buffer against ClamAV daemon via TCP INSTREAM protocol (zINSTREAM\0).
 */
export async function scanBufferWithClamAvTcp(
  buffer,
  { host = process.env.CLAMAV_HOST || '127.0.0.1', port = Number(process.env.CLAMAV_PORT || 3310), timeoutMs = 15000 } = {}
) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let responseText = '';
    let settled = false;

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    socket.setTimeout(timeoutMs, () => {
      finishError(new EvidenceValidationError(503, 'ClamAV malware scan timed out'));
    });

    socket.on('error', (err) => {
      finishError(new EvidenceValidationError(503, `ClamAV daemon unreachable: ${err.message}`));
    });

    socket.on('connect', () => {
      socket.write(Buffer.from('zINSTREAM\0', 'ascii'));
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
        const lenBuf = Buffer.allocUnsafe(4);
        lenBuf.writeUInt32BE(chunk.length, 0);
        socket.write(lenBuf);
        socket.write(chunk);
      }
      const endBuf = Buffer.alloc(4, 0);
      socket.write(endBuf);
    });

    socket.on('data', (data) => {
      responseText += data.toString('utf8');
    });

    socket.on('end', () => {
      if (settled) return;
      settled = true;
      const trimmed = responseText.replace(/\0/g, '').trim();
      if (/OK$/i.test(trimmed)) {
        resolve({
          scanStatus: 'clean',
          scanEngine: 'clamav_tcp',
          scannedAt: new Date(),
        });
      } else if (/FOUND/i.test(trimmed)) {
        resolve({
          scanStatus: 'quarantined',
          scanEngine: 'clamav_tcp',
          scannedAt: new Date(),
          signature: trimmed,
        });
      } else {
        reject(new EvidenceValidationError(503, `Unexpected ClamAV response: ${trimmed || 'empty'}`));
      }
    });
  });
}

/**
 * Malware scanning interface hook.
 * Supports ClamAV TCP (`clamav_tcp`), external HTTP scanner (`http_webhook`), and test simulation.
 * Fails closed in production unless explicitly overridden; marks local dev uploads honestly as `bypassed_dev`.
 */
export async function runMalwareScanHook(buffer, metadata = {}) {
  const scannerMode = process.env.EVIDENCE_AV_MODE || 'unconfigured_dev_stub';
  if (scannerMode === 'simulate_quarantine_for_test') {
    return {
      scanStatus: 'quarantined',
      scanEngine: scannerMode,
      scannedAt: new Date(),
    };
  }

  if (scannerMode === 'clamav_tcp') {
    try {
      const res = await scanBufferWithClamAvTcp(buffer);
      if (res.scanStatus === 'quarantined') {
        incrementTelemetryCounter('criticalSecurityEvents');
        logServerEvent({ level: 'warn', event: 'evidence_quarantined_clamav' });
      }
      return res;
    } catch (err) {
      incrementTelemetryCounter('avScanFailures');
      logServerEvent({
        level: 'error',
        event: 'av_scanner_failed',
        detail: { mode: 'clamav_tcp', errorName: err?.name || 'Error' },
      });
      throw err;
    }
  }

  if (scannerMode === 'http_webhook') {
    const webhookUrl = process.env.EVIDENCE_AV_WEBHOOK_URL;
    if (!webhookUrl) {
      incrementTelemetryCounter('avScanFailures');
      throw new EvidenceValidationError(503, 'EVIDENCE_AV_WEBHOOK_URL is required for http_webhook AV mode');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.EVIDENCE_AV_WEBHOOK_TOKEN) {
      headers.Authorization = `Bearer ${process.env.EVIDENCE_AV_WEBHOOK_TOKEN}`;
    }
    let res;
    try {
      res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(Number(process.env.EVIDENCE_AV_TIMEOUT_MS || 15000)),
        body: JSON.stringify({
          mimeType: metadata.mimeType || 'application/octet-stream',
          sizeBytes: buffer.length,
          sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
          contentBase64: buffer.toString('base64'),
        }),
      });
    } catch {
      incrementTelemetryCounter('avScanFailures');
      logServerEvent({ level: 'error', event: 'av_scanner_failed', detail: { mode: 'http_webhook' } });
      throw new EvidenceValidationError(503, 'External AV scanner unreachable or timed out');
    }
    if (!res.ok) {
      incrementTelemetryCounter('avScanFailures');
      logServerEvent({
        level: 'error',
        event: 'av_scanner_failed',
        detail: { mode: 'http_webhook', status: res.status },
      });
      throw new EvidenceValidationError(503, `External AV scanner returned HTTP ${res.status}`);
    }
    const payload = await res.json();
    if (payload?.status === 'clean') {
      return {
        scanStatus: 'clean',
        scanEngine: String(payload.engine || 'http_webhook').slice(0, 100),
        scannedAt: new Date(),
      };
    }
    if (payload?.status === 'quarantined' || payload?.infected === true) {
      incrementTelemetryCounter('criticalSecurityEvents');
      logServerEvent({ level: 'warn', event: 'evidence_quarantined_webhook' });
      return {
        scanStatus: 'quarantined',
        scanEngine: String(payload.engine || 'http_webhook').slice(0, 100),
        scannedAt: new Date(),
      };
    }
    if (payload?.status === 'rejected') {
      return {
        scanStatus: 'rejected',
        scanEngine: String(payload.engine || 'http_webhook').slice(0, 100),
        scannedAt: new Date(),
      };
    }
    incrementTelemetryCounter('avScanFailures');
    throw new EvidenceValidationError(503, 'External AV scanner returned inconclusive scan status');
  }

  if (process.env.NODE_ENV === 'production' && process.env.EVIDENCE_AV_ALLOW_BYPASS !== 'true') {
    incrementTelemetryCounter('avScanFailures');
    throw new EvidenceValidationError(
      503,
      'Evidence upload blocked: production malware scanning (EVIDENCE_AV_MODE) is not configured (ACT-02)'
    );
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

export function getEvidenceStorageProvider(explicitProvider = null) {
  const configured = explicitProvider || process.env.EVIDENCE_STORAGE_PROVIDER || 'local_private';
  if (configured === 'object_storage') {
    return new S3ObjectStorageAdapter();
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD !== 'true'
  ) {
    throw new EvidenceValidationError(
      503,
      'LocalPrivateStorageAdapter is prohibited in production without ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD=true (ACT-02)'
    );
  }
  return new LocalPrivateStorageAdapter();
}

export function buildQuarantineStorageKey({ assignmentId, ext }) {
  const safePrefix = String(assignmentId || 'misc').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = String(ext || 'bin').replace(/[^a-zA-Z0-9]/g, '');
  return `quarantine/${safePrefix}/${crypto.randomUUID()}.${safeExt}`;
}

/**
 * Archives stale upload_pending / pending / scan_pending / scan_failed evidence
 * records older than `maxAgeMs` and cleans up orphaned temporary objects if present.
 */
export async function cleanupStalePendingEvidence({
  EvidenceModel,
  provider = null,
  maxAgeMs = 60 * 60 * 1000,
  now = new Date(),
} = {}) {
  if (!EvidenceModel) {
    throw new Error('EvidenceModel is required for cleanupStalePendingEvidence');
  }
  const cutoff = new Date(now.getTime() - Math.max(0, maxAgeMs));
  const staleDocs = await EvidenceModel.find({
    isActive: true,
    scanStatus: { $in: ['upload_pending', 'pending', 'scan_pending', 'scan_failed'] },
    createdAt: { $lte: cutoff },
  });

  let archivedCount = 0;
  for (const doc of staleDocs) {
    if (provider && doc.storageKey) {
      await provider.deleteObject({ storageKey: doc.storageKey }).catch(() => {});
    }
    doc.isActive = false;
    doc.deletedAt = now;
    if (doc.scanStatus !== 'scan_failed') {
      doc.scanStatus = 'scan_failed';
    }
    await doc.save();
    archivedCount += 1;
  }

  return { archivedCount, cutoff };
}
