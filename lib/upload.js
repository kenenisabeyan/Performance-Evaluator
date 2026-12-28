import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import MediaAsset from '@/models/MediaAsset';
import User from '@/models/User';
import { S3ObjectStorageAdapter, getS3ConfigStatus } from '@/lib/storage/s3ObjectStorage';
import {
  incrementTelemetryCounter,
  logServerEvent,
  recordMediaSweepTelemetry,
} from './observability/telemetry.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB
export const DEFAULT_PROFILE_UPLOAD_TIMEOUT_MS = 30_000;
export const DEFAULT_STAGING_LEASE_MS = 15 * 60_000;
export const DEFAULT_SETTLE_PERIOD_MS = 2 * 60_000;
export const DEFAULT_SWEEP_CLAIM_MS = 5 * 60_000;

export const ALLOWED_MIME_MAP = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export const UUID_PROFILE_ROUTE_REGEX =
  /^\/api\/uploads\/profiles\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp))$/i;

export function detectImageExtension(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export class UploadValidationError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'UploadValidationError';
    this.status = status;
  }
}

export class ProfileStorageError extends Error {
  constructor(message = 'Profile storage service unavailable', status = 503) {
    super(message);
    this.name = 'ProfileStorageError';
    this.status = status;
  }
}

export class ProfileConflictError extends Error {
  constructor(message = 'Profile image state conflict; refresh and retry', status = 409) {
    super(message);
    this.name = 'ProfileConflictError';
    this.status = status;
  }
}

export async function validateProfileImageFile(file) {
  if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
    return null;
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new UploadValidationError(422, 'Profile image must be 2MB or smaller');
  }

  const expectedExt = ALLOWED_MIME_MAP[file.type];
  if (!expectedExt) {
    throw new UploadValidationError(422, 'Only JPEG, PNG, and WEBP images are allowed');
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new UploadValidationError(422, 'Profile image must be 2MB or smaller');
  }

  const detectedExt = detectImageExtension(buffer);
  if (!detectedExt || detectedExt !== expectedExt) {
    throw new UploadValidationError(422, 'Image file content does not match declared image type');
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    buffer,
    ext: detectedExt,
    mimeType: file.type,
    sizeBytes: buffer.length,
    sha256,
  };
}

function normalizeProfileKey(storageKey) {
  const cleaned = path.posix
    .normalize(String(storageKey || '').replace(/\\/g, '/'))
    .replace(/^\/+/, '');
  if (!cleaned || cleaned === '.' || cleaned.includes('..')) {
    throw new ProfileStorageError('Invalid profile storage key', 400);
  }
  return cleaned;
}

export class LocalProfileStorageAdapter {
  constructor({ baseDir = path.resolve(process.cwd(), 'public', 'uploads', 'profiles') } = {}) {
    this.providerName = 'local_private';
    this.baseDir = path.resolve(baseDir);
  }

  resolveSafePath(storageKey) {
    const filename = path.posix.basename(normalizeProfileKey(storageKey));
    const resolved = path.resolve(this.baseDir, filename);
    if (!resolved.startsWith(`${this.baseDir}${path.sep}`)) {
      throw new ProfileStorageError('Forbidden profile path traversal', 403);
    }
    return resolved;
  }

  async putObject({ storageKey, buffer }) {
    const dest = this.resolveSafePath(storageKey);
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.writeFile(dest, buffer);
    return { storageProvider: this.providerName, storageKey: normalizeProfileKey(storageKey) };
  }

  async getObjectBuffer({ storageKey }) {
    const src = this.resolveSafePath(storageKey);
    return fs.readFile(src);
  }

  async deleteObject({ storageKey }) {
    const target = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(target);
    } catch (err) {
      if (err?.code === 'ENOENT') return;
      throw err;
    }
  }
}

export class S3ProfileStorageAdapter {
  constructor(options = {}) {
    this.providerName = 'object_storage';
    const timeoutMs = Number(options.requestTimeoutMs ?? DEFAULT_PROFILE_UPLOAD_TIMEOUT_MS);
    this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_PROFILE_UPLOAD_TIMEOUT_MS;
    this.s3 = new S3ObjectStorageAdapter({
      ...options,
      keyPrefix: 'profiles',
      requestTimeoutMs: this.timeoutMs,
    });
  }

  async putObject({ storageKey, buffer, contentType, timeoutMs = null }) {
    return this.s3.putObject({
      storageKey: normalizeProfileKey(storageKey),
      buffer,
      contentType,
      timeoutMs: Number(timeoutMs || this.timeoutMs),
    });
  }

  async getObjectBuffer({ storageKey }) {
    const { stream } = await this.s3.getObjectStream({
      storageKey: normalizeProfileKey(storageKey),
    });
    const arrBuf = await new Response(stream).arrayBuffer();
    return Buffer.from(arrBuf);
  }

  async deleteObject({ storageKey, timeoutMs = null }) {
    return this.s3.deleteObject({
      storageKey: normalizeProfileKey(storageKey),
      timeoutMs: Number(timeoutMs || this.timeoutMs),
    });
  }
}

export function getProfileStorageProvider({
  providerName = null,
  env = process.env,
  s3Options = {},
  localBaseDir = undefined,
} = {}) {
  const configured = String(
    providerName || env.PROFILE_STORAGE_PROVIDER || 'local_private'
  ).trim();

  if (configured === 'object_storage') {
    const hasOverrideEndpoint = Boolean(s3Options?.endpoint);
    if (!hasOverrideEndpoint && !getS3ConfigStatus(env).configured) {
      throw new ProfileStorageError(
        'S3 profile storage cannot be activated without complete S3 configuration',
        503
      );
    }
    return new S3ProfileStorageAdapter({ env, ...s3Options });
  }

  return new LocalProfileStorageAdapter(
    localBaseDir ? { baseDir: localBaseDir } : undefined
  );
}

/**
 * Legacy helper preserved for direct Phase 03 upload callers.
 */
export async function saveProfileImage(file) {
  const validated = await validateProfileImageFile(file);
  if (!validated) return null;

  const provider = new LocalProfileStorageAdapter();
  const safeFilename = `${crypto.randomUUID()}.${validated.ext}`;
  const storageKey = `profiles/${safeFilename}`;
  await provider.putObject({
    storageKey,
    buffer: validated.buffer,
    contentType: validated.mimeType,
  });

  return `/api/uploads/profiles/${safeFilename}`;
}

/**
 * Stages a profile image in MongoDB (`status: 'staging'`) BEFORE uploading bytes to storage.
 */
export async function stageProfileAsset({
  file,
  ownerUserId,
  env = process.env,
  providerOverride = null,
  now = new Date(),
  leaseMs = DEFAULT_STAGING_LEASE_MS,
  uploadTimeoutMs = DEFAULT_PROFILE_UPLOAD_TIMEOUT_MS,
} = {}) {
  const validated = await validateProfileImageFile(file);
  if (!validated) return null;
  if (!ownerUserId) {
    throw new ProfileStorageError('ownerUserId is required to stage profile image', 400);
  }

  const provider = providerOverride || getProfileStorageProvider({ env });
  const safeFilename = `${crypto.randomUUID()}.${validated.ext}`;
  const storageKey = `profiles/${safeFilename}`;
  const publicRoutePath = `/api/uploads/profiles/${safeFilename}`;
  const leaseExpiresAt = new Date(now.getTime() + Math.max(1000, leaseMs));

  const asset = await MediaAsset.create({
    storageProvider: provider.providerName,
    storageKey,
    publicRoutePath,
    ownerUserId,
    entityType: 'user_profile',
    mimeType: validated.mimeType,
    ext: validated.ext,
    sizeBytes: validated.sizeBytes,
    sha256: validated.sha256,
    status: 'staging',
    leaseExpiresAt,
  });

  try {
    await provider.putObject({
      storageKey,
      buffer: validated.buffer,
      contentType: validated.mimeType,
      timeoutMs: uploadTimeoutMs,
    });
  } catch (err) {
    incrementTelemetryCounter('storageFailures');
    logServerEvent({
      level: 'error',
      event: 'profile_storage_put_failed',
      detail: { storageProvider: provider.providerName, errorName: err?.name || 'Error' },
    });
    await MediaAsset.updateOne(
      { _id: asset._id, status: 'staging' },
      { $set: { lastError: String(err?.message || 'Storage upload failed').slice(0, 400) } }
    ).catch(() => {});
    throw new ProfileStorageError(
      `Failed to store profile image: ${err?.message || 'storage error'}`,
      503
    );
  }

  return { asset, provider };
}

/**
 * Promotes a staged MediaAsset to `active` strictly inside an open MongoDB transaction
 * and only while the staging lease remains valid and un-reclaimed.
 */
export async function promoteStagedProfileAsset({
  assetId,
  ownerUserId,
  session,
  now = new Date(),
}) {
  if (!session) {
    throw new ProfileStorageError('Replica-set transaction session is required for asset promotion', 503);
  }

  const promoted = await MediaAsset.findOneAndUpdate(
    {
      _id: assetId,
      ownerUserId,
      status: 'staging',
      leaseExpiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'active',
        activatedAt: now,
        leaseExpiresAt: null,
        lastError: null,
      },
    },
    { session, returnDocument: 'after' }
  );

  if (!promoted) {
    throw new ProfileConflictError(
      'Staged profile image lease expired or was reclaimed concurrently',
      409
    );
  }

  return promoted;
}

/**
 * Marks a previously active managed profile image as `pending_delete` inside the same
 * replica-set transaction that removes its reference from `User.profileImage`.
 */
export async function retireProfileAssetInTransaction({
  previousRoutePath,
  ownerUserId,
  session,
  now = new Date(),
  legacyProviderName = 'local_private',
}) {
  if (!session) {
    throw new ProfileStorageError('Replica-set transaction session is required for asset retirement', 503);
  }

  const match = UUID_PROFILE_ROUTE_REGEX.exec(String(previousRoutePath || ''));
  if (!match) return null;

  const existingAsset = await MediaAsset.findOne({
    publicRoutePath: previousRoutePath,
  }).session(session);

  if (existingAsset) {
    if (String(existingAsset.ownerUserId) !== String(ownerUserId)) {
      throw new ProfileConflictError('Previous profile asset ownership mismatch', 409);
    }
    const retired = await MediaAsset.findOneAndUpdate(
      {
        _id: existingAsset._id,
        ownerUserId,
        status: 'active',
      },
      {
        $set: {
          status: 'pending_delete',
          deleteRequestedAt: now,
        },
      },
      { session, returnDocument: 'after' }
    );
    if (!retired) {
      throw new ProfileConflictError('Previous profile asset is no longer active', 409);
    }
    return retired;
  }

  // Legacy Phase 03 POSIX asset with no MediaAsset doc yet: enqueue durable outbox cleanup row.
  const filename = match[1];
  const ext = match[2].toLowerCase();
  const [createdLegacyOutbox] = await MediaAsset.create(
    [
      {
        storageProvider: legacyProviderName,
        storageKey: `profiles/${filename}`,
        publicRoutePath: previousRoutePath,
        ownerUserId,
        entityType: 'user_profile',
        mimeType: EXT_TO_MIME[ext] || 'image/png',
        ext,
        sizeBytes: 1,
        sha256: '0'.repeat(64),
        status: 'pending_delete',
        deleteRequestedAt: now,
      },
    ],
    { session }
  );
  return createdLegacyOutbox;
}

/**
 * Transitions an aborted synchronous upload (`staging`) directly to `pending_delete`
 * when the database transaction rolled back cleanly in-process.
 */
export async function markStagedAssetPendingDelete(assetId, reason = 'Transaction aborted') {
  if (!assetId) return null;
  const now = new Date();
  return MediaAsset.findOneAndUpdate(
    { _id: assetId, status: 'staging' },
    {
      $set: {
        status: 'pending_delete',
        deleteRequestedAt: now,
        leaseExpiresAt: null,
        lastError: String(reason || 'Transaction aborted').slice(0, 400),
      },
    },
    { returnDocument: 'after' }
  ).catch(() => null);
}

/**
 * Dual-read resolver (`v1-compat`):
 * - If a MediaAsset record exists, strictly serves ONLY `status === 'active'` from its recorded provider.
 * - If no MediaAsset record exists (legacy Phase 03 POSIX avatar), falls back to local disk read when enabled.
 */
export async function readProfileImage({
  filename,
  env = process.env,
  providerResolver = null,
} = {}) {
  const publicRoutePath = `/api/uploads/profiles/${filename}`;
  const asset = await MediaAsset.findOne({ publicRoutePath }).lean();

  if (asset) {
    if (asset.status !== 'active') {
      return null;
    }
    const provider = providerResolver
      ? providerResolver(asset.storageProvider)
      : getProfileStorageProvider({ providerName: asset.storageProvider, env });
    try {
      const buffer = await provider.getObjectBuffer({ storageKey: asset.storageKey });
      return { buffer, mimeType: asset.mimeType, storageProvider: asset.storageProvider };
    } catch {
      return null;
    }
  }

  const allowPosixFallback = String(env.MEDIA_POSIX_READ_FALLBACK || 'true').toLowerCase() !== 'false';
  if (!allowPosixFallback) {
    return null;
  }

  const localProvider = providerResolver
    ? providerResolver('local_private')
    : new LocalProfileStorageAdapter();
  try {
    const buffer = await localProvider.getObjectBuffer({ storageKey: `profiles/${filename}` });
    return { buffer, mimeType: null, storageProvider: 'local_private' };
  } catch {
    return null;
  }
}

/**
 * Fenced, idempotent outbox & expired-lease sweeper:
 * - Enforces a settling period (`settleMs = 2m` default) after `leaseExpiresAt` before reclaiming `staging` rows
 *   so potentially late S3 PUT requests cannot land after object deletion.
 * - Uses atomic `claimToken` + `claimedUntil` fencing so stale workers cannot finalize over newer workers.
 * - Checks `User.exists({ profileImage })` (indexed) before every storage delete so referenced images are never deleted.
 */
export async function sweepMediaAssets({
  env = process.env,
  providerResolver = null,
  now = new Date(),
  settleMs = DEFAULT_SETTLE_PERIOD_MS,
  claimDurationMs = DEFAULT_SWEEP_CLAIM_MS,
  batchSize = 25,
  targetAssetId = null,
} = {}) {
  const reclaimCutoff = new Date(now.getTime() - Math.max(0, settleMs));
  const summary = {
    claimed: 0,
    deleted: 0,
    reclaimed: 0,
    skippedReferenced: 0,
    fencedOut: 0,
    failed: 0,
  };

  for (let i = 0; i < batchSize; i++) {
    const claimToken = crypto.randomUUID();
    const claimedUntil = new Date(now.getTime() + Math.max(1000, claimDurationMs));
    const idScope = targetAssetId ? { _id: targetAssetId } : {};

    // Priority 1: Claim expired staging leases past the 2-minute settling window
    let claimed = await MediaAsset.findOneAndUpdate(
      {
        ...idScope,
        status: 'staging',
        leaseExpiresAt: { $lte: reclaimCutoff },
        $or: [{ claimedUntil: null }, { claimedUntil: { $lte: now } }],
      },
      {
        $set: {
          status: 'reclaimed',
          reclaimedAt: now,
          claimToken,
          claimedUntil,
        },
      },
      { sort: { leaseExpiresAt: 1 }, returnDocument: 'after' }
    );

    if (claimed) {
      summary.reclaimed += 1;
    } else {
      // Priority 2: Claim pending_delete or previously reclaimed assets eligible for retry
      claimed = await MediaAsset.findOneAndUpdate(
        {
          ...idScope,
          status: { $in: ['pending_delete', 'reclaimed'] },
          $and: [
            { $or: [{ claimedUntil: null }, { claimedUntil: { $lte: now } }] },
            { $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }] },
          ],
        },
        {
          $set: {
            claimToken,
            claimedUntil,
          },
        },
        { sort: { updatedAt: 1 }, returnDocument: 'after' }
      );
    }

    if (!claimed) break;
    summary.claimed += 1;

    try {
      // Authoritative safety check against indexed User.profileImage before deleting blob
      const stillReferenced = await User.exists({ profileImage: claimed.publicRoutePath });
      if (stillReferenced) {
        await MediaAsset.findOneAndUpdate(
          { _id: claimed._id, claimToken },
          {
            $set: {
              claimToken: null,
              claimedUntil: null,
              nextRetryAt: new Date(now.getTime() + 60_000),
              lastError: 'Asset still referenced by an active User profile',
            },
          }
        );
        summary.skippedReferenced += 1;
        if (targetAssetId) break;
        continue;
      }

      const provider = providerResolver
        ? providerResolver(claimed.storageProvider)
        : getProfileStorageProvider({ providerName: claimed.storageProvider, env });

      await provider.deleteObject({
        storageKey: claimed.storageKey,
        timeoutMs: DEFAULT_PROFILE_UPLOAD_TIMEOUT_MS,
      });

      const finalized = await MediaAsset.findOneAndUpdate(
        {
          _id: claimed._id,
          claimToken,
          status: { $in: ['pending_delete', 'reclaimed'] },
        },
        {
          $set: {
            status: 'deleted',
            deletedAt: new Date(),
            claimToken: null,
            claimedUntil: null,
            nextRetryAt: null,
            lastError: null,
          },
        },
        { returnDocument: 'after' }
      );

      if (finalized) {
        summary.deleted += 1;
      } else {
        summary.fencedOut += 1;
      }
    } catch (err) {
      incrementTelemetryCounter('storageFailures');
      logServerEvent({
        level: 'warn',
        event: 'media_sweep_delete_failed',
        detail: { storageProvider: claimed.storageProvider, errorName: err?.name || 'Error' },
      });
      const attempts = (claimed.deleteAttempts || 0) + 1;
      const backoffMs = Math.min(24 * 3600_000, 60_000 * Math.pow(2, attempts - 1));
      await MediaAsset.findOneAndUpdate(
        { _id: claimed._id, claimToken },
        {
          $set: {
            deleteAttempts: attempts,
            nextRetryAt: new Date(now.getTime() + backoffMs),
            claimToken: null,
            claimedUntil: null,
            lastError: String(err?.message || 'Storage deletion failed').slice(0, 400),
          },
        }
      ).catch(() => {});
      summary.failed += 1;
    }

    if (targetAssetId) break;
  }

  recordMediaSweepTelemetry(summary, now);
  return summary;
}
