import mongoose from 'mongoose';

const evaluationSchema = new mongoose.Schema({
  schemaVersion: {
    type: Number,
    default: 1,
    index: true,
  },
  task: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Task',
    required: false // Optional task linkage
  },
  cycle: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EvaluationCycle',
    default: null,
    index: true,
  },
  evaluationAssignment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EvaluationAssignment',
    default: null,
    index: true,
  },
  template: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EvaluationTemplate',
    default: null,
  },
  templateVersion: {
    type: Number,
    default: null,
  },
  componentKey: {
    type: String,
    trim: true,
    maxlength: 100,
    default: null,
  },
  evaluator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  evaluatee: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  evaluationType: {
    type: String,
    enum: ['self', 'peer', 'supervisor'],
    required: true
  },
  evaluationPeriod: {
    startDate: {
      type: Date,
      required: true
    },
    endDate: {
      type: Date,
      required: true
    }
  },
  criteria: [{
    criterionKey: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    sectionKey: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    criterion: {
      type: String,
      required: true
    },
    weight: {
      type: Number,
      min: 0,
      max: 100,
      default: 10
    },
    rawRating: {
      type: Number,
    },
    normalizedScore: {
      type: Number,
      min: 0,
      max: 100,
    },
    score: {
      type: Number,
      min: 0,
      max: 100,
    },
    comment: String,
    evidence: String,
    evidenceIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvaluationEvidence',
    }],
  }],
  configSnapshot: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  orgSnapshot: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  overallScore: {
    type: Number,
    min: 0,
    max: 100
  },
  strengths: [String],
  areasForImprovement: [String],
  recommendations: [String],
  status: {
    type: String,
    enum: [
      'draft',
      'submitted',
      'reviewed',
      'under_review',
      'revision_requested',
      'approved',
      'rejected',
      'finalized',
    ],
    default: 'draft'
  },
  submittedAt: Date,
  lockedAt: Date,
  revisionHistory: [{
    revisionNumber: Number,
    returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reason: String,
    returnedAt: Date,
    priorScore: Number,
  }],
  superseded: {
    type: Boolean,
    default: false,
  },
  lockVersion: {
    type: Number,
    default: 0,
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  reviewDate: Date,
  reviewComments: String,
  isActive: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  optimisticConcurrency: true,
});

evaluationSchema.post('init', function (doc) {
  doc._persistedStatus = doc.status;
  doc._persistedSchemaVersion = doc.schemaVersion;
});

evaluationSchema.post('save', function (doc) {
  doc._persistedStatus = doc.status;
  doc._persistedSchemaVersion = doc.schemaVersion;
});

evaluationSchema.pre('validate', function (next) {
  const isV2 = this.schemaVersion === 2;
  const isMutableDraft = isV2 && ['draft', 'revision_requested'].includes(this.status);

  if (Array.isArray(this.criteria) && !isMutableDraft) {
    for (let i = 0; i < this.criteria.length; i++) {
      const c = this.criteria[i];
      if (c.score === undefined || c.score === null) {
        this.invalidate(
          `criteria.${i}.score`,
          'criteria.score is required for submitted or v1 evaluations'
        );
      }
    }
  }
  next();
});

// Preserve version 1 calculation hook strictly for legacy records; version 2 uses centralized scoringEngine
evaluationSchema.pre('save', function (next) {
  if (this.schemaVersion === 2) {
    if (!this.isNew && ['approved', 'finalized'].includes(this._persistedStatus)) {
      const modified = this.modifiedPaths();
      const immutableFields = ['criteria', 'overallScore', 'configSnapshot', 'orgSnapshot', 'evaluator', 'evaluatee'];
      const illegal = modified.filter((p) =>
        immutableFields.some((f) => p === f || p.startsWith(`${f}.`))
      );
      if (illegal.length > 0) {
        return next(new Error('Approved or finalized evaluation scores and snapshots are immutable'));
      }
      if (this._persistedStatus === 'finalized' && modified.includes('status')) {
        return next(new Error('Finalized evaluation status cannot be reverted or modified'));
      }
    }
    return next();
  }

  if (this.criteria && this.criteria.length > 0) {
    let totalScore = 0;
    let totalWeight = 0;
    
    this.criteria.forEach(criterion => {
      if (criterion.score !== undefined && criterion.score !== null) {
        totalScore += (criterion.score * criterion.weight) / 100;
        totalWeight += criterion.weight;
      }
    });
    
    this.overallScore = totalWeight > 0 ? Math.round((totalScore / totalWeight) * 100) : 0;
  }
  next();
});

evaluationSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function (next) {
  const update = this.getUpdate() || {};
  const flatKeys = new Set([
    ...Object.keys(update),
    ...Object.keys(update.$set || {}),
    ...Object.keys(update.$unset || {}),
  ]);
  const protectedFields = ['criteria', 'overallScore', 'configSnapshot', 'orgSnapshot'];
  if ([...flatKeys].some((k) => protectedFields.some((f) => k === f || k.startsWith(`${f}.`)))) {
    return next(
      new Error('Direct query updates to evaluation criteria, overallScore, or snapshots are prohibited')
    );
  }
  next();
});

evaluationSchema.index({ evaluatee: 1, evaluationType: 1, status: 1 });
evaluationSchema.index({ evaluator: 1, evaluationType: 1 });
evaluationSchema.index({ status: 1, isActive: 1 });
evaluationSchema.index(
  { cycle: 1, evaluationAssignment: 1, evaluator: 1, componentKey: 1 },
  {
    unique: true,
    partialFilterExpression: { schemaVersion: 2, isActive: true, superseded: false },
  }
);
evaluationSchema.index({ evaluationAssignment: 1, componentKey: 1, schemaVersion: 1 });

const Evaluation = mongoose.models.Evaluation || mongoose.model('Evaluation', evaluationSchema);

export default Evaluation;
