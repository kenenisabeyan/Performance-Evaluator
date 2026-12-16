import mongoose from 'mongoose';

const evaluationAppealSchema = new mongoose.Schema(
  {
    cycle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvaluationCycle',
      required: true,
      index: true,
    },
    evaluationAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvaluationAssignment',
      required: true,
      index: true,
    },
    appellant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    disputedComponentKeys: {
      type: [String],
      default: [],
    },
    supportingEvidenceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'EvaluationEvidence' }],
      default: [],
    },
    originalCompositeScore: {
      type: Number,
      default: null,
    },
    originalPerformanceBand: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: ['submitted', 'under_review', 'upheld', 'denied'],
      default: 'submitted',
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolutionNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: null,
    },
    adjustedCompositeScore: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
    },
    adjustedPerformanceBand: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    lockVersion: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

const IMMUTABLE_APPEAL_ORIGIN_FIELDS = [
  'cycle',
  'evaluationAssignment',
  'appellant',
  'reason',
  'disputedComponentKeys',
  'supportingEvidenceIds',
  'originalCompositeScore',
  'originalPerformanceBand',
  'submittedAt',
];

const ALLOWED_APPEAL_RESOLUTION_FIELDS = new Set([
  'status',
  'resolvedBy',
  'resolutionNotes',
  'adjustedCompositeScore',
  'adjustedPerformanceBand',
  'resolvedAt',
  'updatedAt',
]);

evaluationAppealSchema.post('init', function (doc) {
  doc._persistedStatus = doc.status;
});

evaluationAppealSchema.post('save', function (doc) {
  doc._persistedStatus = doc.status;
});

evaluationAppealSchema.pre('save', function (next) {
  if (!this.isNew) {
    const modified = this.modifiedPaths();
    const illegalOrigin = modified.filter((p) =>
      IMMUTABLE_APPEAL_ORIGIN_FIELDS.some((f) => p === f || p.startsWith(`${f}.`))
    );
    if (illegalOrigin.length > 0) {
      return next(
        new Error('EvaluationAppeal original snapshots and submission fields are immutable')
      );
    }
    if (['upheld', 'denied'].includes(this._persistedStatus) && modified.length > 0) {
      return next(new Error('Resolved EvaluationAppeal records are immutable and cannot be modified'));
    }
  }
  return next();
});

evaluationAppealSchema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('EvaluationAppeal records are immutable and cannot be physically deleted'));
});

evaluationAppealSchema.pre('deleteOne', { document: true, query: false }, function (next) {
  return next(new Error('EvaluationAppeal records are immutable and cannot be physically deleted'));
});

evaluationAppealSchema.pre(
  ['findOneAndUpdate', 'updateOne', 'updateMany', 'replaceOne'],
  function (next) {
    const op = this.op;
    if (op === 'updateMany' || op === 'replaceOne') {
      return next(new Error(`Bulk/replace ${op} operations are prohibited on EvaluationAppeal`));
    }

    const update = this.getUpdate() || {};
    if (update.$unset || update.$push || update.$pull || update.$addToSet) {
      return next(new Error('Structural operators are prohibited on EvaluationAppeal'));
    }

    const $set = update.$set || {};
    const topLevelUpdates = Object.keys(update).filter((k) => !k.startsWith('$'));
    const allUpdatedKeys = [...topLevelUpdates, ...Object.keys($set)];

    const touchesOrigin = allUpdatedKeys.some((k) =>
      IMMUTABLE_APPEAL_ORIGIN_FIELDS.some((f) => k === f || k.startsWith(`${f}.`))
    );
    if (touchesOrigin) {
      return next(new Error('EvaluationAppeal original snapshots are immutable and cannot be modified via update'));
    }

    const filter = this.getFilter() || {};
    const statusFilter = filter.status;
    const guardsUnresolvedStatus =
      statusFilter === 'submitted' ||
      statusFilter === 'under_review' ||
      (Array.isArray(statusFilter?.$in) &&
        statusFilter.$in.every((s) => ['submitted', 'under_review'].includes(s)));

    const guardsLock =
      Number.isInteger(filter.lockVersion) ||
      (filter.lockVersion !== undefined && filter.lockVersion !== null);

    const onlyResolutionKeys = allUpdatedKeys.every((k) => ALLOWED_APPEAL_RESOLUTION_FIELDS.has(k));
    const targetStatus = $set.status ?? update.status;
    const validTargetStatus = ['under_review', 'upheld', 'denied'].includes(targetStatus);

    if (!guardsUnresolvedStatus || !guardsLock || !onlyResolutionKeys || !validTargetStatus) {
      return next(
        new Error(
          'Unauthorized EvaluationAppeal update: resolved records are immutable and transitions require atomic pending status + lockVersion guards'
        )
      );
    }

    return next();
  }
);

evaluationAppealSchema.index(
  { evaluationAssignment: 1, appellant: 1, isActive: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);

const EvaluationAppeal =
  mongoose.models.EvaluationAppeal ||
  mongoose.model('EvaluationAppeal', evaluationAppealSchema);

export default EvaluationAppeal;
