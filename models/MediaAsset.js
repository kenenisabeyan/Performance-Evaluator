import mongoose from 'mongoose';

export const MEDIA_ASSET_STATUSES = [
  'staging',
  'active',
  'pending_delete',
  'reclaimed',
  'deleted',
];

const TERMINAL_OR_DELETION_STATUSES = new Set([
  'pending_delete',
  'reclaimed',
  'deleted',
]);

const mediaAssetSchema = new mongoose.Schema(
  {
    storageProvider: {
      type: String,
      enum: ['object_storage', 'local_private'],
      required: true,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    publicRoutePath: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    entityType: {
      type: String,
      enum: ['user_profile'],
      default: 'user_profile',
      required: true,
    },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
    },
    ext: {
      type: String,
      enum: ['jpg', 'png', 'webp'],
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
      max: 2 * 1024 * 1024,
    },
    sha256: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    status: {
      type: String,
      enum: MEDIA_ASSET_STATUSES,
      required: true,
      default: 'staging',
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
    },
    claimToken: {
      type: String,
      default: null,
    },
    claimedUntil: {
      type: Date,
      default: null,
    },
    deleteAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
      maxlength: 500,
    },
    activatedAt: {
      type: Date,
      default: null,
    },
    reclaimedAt: {
      type: Date,
      default: null,
    },
    deleteRequestedAt: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

// Monotonic lifecycle guard: once pending_delete, reclaimed, or deleted, never revert to staging or active.
mediaAssetSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function () {
  const update = this.getUpdate() || {};
  const nextStatus = update.status ?? update.$set?.status;
  if (!nextStatus) return;

  if (nextStatus === 'staging' || nextStatus === 'active') {
    const filter = this.getFilter() || {};
    const filterStatus = filter.status;
    if (
      typeof filterStatus === 'string' &&
      TERMINAL_OR_DELETION_STATUSES.has(filterStatus)
    ) {
      throw new Error(`Invalid MediaAsset transition back to "${nextStatus}"`);
    }
    if (!filterStatus || filterStatus !== 'staging') {
      const existing = await this.model.findOne(filter).select('status').lean();
      if (existing && TERMINAL_OR_DELETION_STATUSES.has(existing.status)) {
        throw new Error(
          `Invalid MediaAsset transition from "${existing.status}" back to "${nextStatus}"`
        );
      }
    }
  }
});

mediaAssetSchema.index({ status: 1, leaseExpiresAt: 1 });
mediaAssetSchema.index({ status: 1, nextRetryAt: 1, claimedUntil: 1 });
mediaAssetSchema.index({ ownerUserId: 1, status: 1 });

export default mongoose.models.MediaAsset ||
  mongoose.model('MediaAsset', mediaAssetSchema);
