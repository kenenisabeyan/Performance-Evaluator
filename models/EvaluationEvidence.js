import mongoose from 'mongoose';

const evaluationEvidenceSchema = new mongoose.Schema(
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
    evaluation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Evaluation',
      default: null,
      index: true,
    },
    criterionKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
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
      maxlength: 300,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    retentionLockUntil: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

evaluationEvidenceSchema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('EvaluationEvidence metadata records cannot be physically deleted'));
});

evaluationEvidenceSchema.index({ evaluationAssignment: 1, evaluation: 1, isActive: 1 });

const EvaluationEvidence =
  mongoose.models.EvaluationEvidence ||
  mongoose.model('EvaluationEvidence', evaluationEvidenceSchema);

export default EvaluationEvidence;
