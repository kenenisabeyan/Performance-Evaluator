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

evaluationAppealSchema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('EvaluationAppeal records are immutable and cannot be physically deleted'));
});

evaluationAppealSchema.index(
  { evaluationAssignment: 1, appellant: 1, isActive: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);

const EvaluationAppeal =
  mongoose.models.EvaluationAppeal ||
  mongoose.model('EvaluationAppeal', evaluationAppealSchema);

export default EvaluationAppeal;
