import mongoose from 'mongoose';
import {
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_TYPES,
} from '@/lib/validation';

const customGoalSchema = new mongoose.Schema(
  {
    goalId: { type: String, required: true, trim: true, maxlength: 100 },
    componentKey: { type: String, required: true, trim: true, maxlength: 100 },
    title: { type: String, required: true, trim: true, maxlength: 250 },
    description: { type: String, trim: true, maxlength: 1000 },
    weight: { type: Number, required: true, min: 0, max: 100 },
    status: {
      type: String,
      enum: ['draft', 'submitted', 'approved', 'locked'],
      default: 'draft',
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    lockedAt: Date,
  },
  { _id: false }
);

const raterSchema = new mongoose.Schema(
  {
    componentKey: { type: String, required: true, trim: true, maxlength: 100 },
    evaluator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    evaluationType: {
      type: String,
      enum: ['self', 'peer', 'supervisor', 'external_import', 'committee'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'submitted', 'exempt'],
      default: 'pending',
    },
    evaluationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evaluation', default: null },
    dueAt: Date,
  },
  { _id: false }
);

const approvalStepSchema = new mongoose.Schema(
  {
    stepOrder: { type: Number, required: true, min: 1 },
    approverRule: {
      type: String,
      enum: ['supervisor', 'unit_manager', 'parent_unit_manager', 'hr_admin', 'committee'],
      required: true,
    },
    assignedApproverIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    delegatedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decision: {
      type: String,
      enum: ['pending', 'approved', 'revision_requested', 'rejected'],
      default: 'pending',
    },
    comments: { type: String, trim: true, maxlength: 1500 },
    decidedAt: Date,
  },
  { _id: false }
);

const componentScoreSummarySchema = new mongoose.Schema(
  {
    componentKey: { type: String, required: true },
    rawAverage: { type: Number, default: null },
    normalizedScore: { type: Number, default: null },
    weight: { type: Number, required: true },
    weightedContribution: { type: Number, default: 0 },
    count: { type: Number, default: 0 },
    status: { type: String, required: true },
    includedEvaluationIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evaluation' }],
      default: [],
    },
  },
  { _id: false }
);

const evaluationAssignmentSchema = new mongoose.Schema(
  {
    cycle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvaluationCycle',
      required: true,
    },
    evaluatee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    template: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvaluationTemplate',
      required: true,
    },
    templateVersion: {
      type: Number,
      required: true,
      min: 1,
    },
    orgSnapshot: {
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
      departmentName: { type: String, trim: true },
      departmentAncestors: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }],
        default: [],
      },
      team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
      teamName: { type: String, trim: true },
      position: { type: String, trim: true },
      employeeCategory: { type: String, enum: VALID_EMPLOYEE_CATEGORIES },
      employmentType: { type: String, enum: VALID_EMPLOYMENT_TYPES },
      academicRank: { type: String, trim: true },
      supervisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      assignmentSourceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'EmploymentAssignment',
        default: null,
      },
    },
    templateSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    customGoals: {
      type: [customGoalSchema],
      default: [],
    },
    raters: {
      type: [raterSchema],
      default: [],
    },
    overallStatus: {
      type: String,
      enum: [
        'pending',
        'in_progress',
        'ready_for_review',
        'under_review',
        'revision_requested',
        'approved',
        'finalized',
        'appealed',
        'appeal_resolved',
        'exempt',
      ],
      default: 'pending',
    },
    finalScoreSummary: {
      componentScores: { type: [componentScoreSummarySchema], default: [] },
      compositeScore: { type: Number, default: null },
      performanceBand: { type: String, default: null },
      calculatedAt: Date,
      engineVersion: String,
    },
    approvalSteps: {
      type: [approvalStepSchema],
      default: [],
    },
    evaluateeAcknowledgment: {
      acknowledged: { type: Boolean, default: false },
      acknowledgedAt: Date,
      comments: { type: String, trim: true, maxlength: 1000 },
    },
    appeal: {
      status: {
        type: String,
        enum: ['none', 'submitted', 'under_review', 'upheld', 'denied'],
        default: 'none',
      },
      reason: { type: String, trim: true, maxlength: 2000 },
      disputedComponentKeys: { type: [String], default: [] },
      supportingEvidenceIds: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'EvaluationEvidence' }],
        default: [],
      },
      submittedAt: Date,
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      resolutionNotes: { type: String, trim: true, maxlength: 2000 },
      originalCompositeScore: { type: Number, default: null },
      adjustedCompositeScore: { type: Number, default: null },
      resolvedAt: Date,
    },
    rejectedEvaluationIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evaluation' }],
      default: [],
    },
    supervisorOverride: {
      type: new mongoose.Schema(
        {
          supervisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          previousSupervisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          overriddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          overriddenAt: { type: Date, default: null },
          reason: { type: String, trim: true, maxlength: 500 },
        },
        { _id: false }
      ),
      default: null,
    },
    overrideHistory: {
      type: [
        new mongoose.Schema(
          {
            action: { type: String, required: true, trim: true, maxlength: 60 },
            componentKey: { type: String, trim: true, maxlength: 100, default: null },
            stepOrder: { type: Number, default: null },
            previousTargetId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            newTargetId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            reason: { type: String, required: true, trim: true, maxlength: 500 },
            actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
            appliedAt: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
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

evaluationAssignmentSchema.pre('save', function (next) {
  if (!this.isNew) {
    const modified = this.modifiedPaths();
    if (modified.some((p) => p === 'orgSnapshot' || p.startsWith('orgSnapshot.'))) {
      return next(new Error('Frozen orgSnapshot cannot be modified after assignment creation'));
    }
  }
  return next();
});

evaluationAssignmentSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function (next) {
  const update = this.getUpdate() || {};
  const flatKeys = new Set([
    ...Object.keys(update).filter((k) => !k.startsWith('$')),
    ...Object.keys(update.$set || {}),
    ...Object.keys(update.$unset || {}),
  ]);
  if ([...flatKeys].some((k) => k === 'orgSnapshot' || k.startsWith('orgSnapshot.'))) {
    return next(new Error('Frozen orgSnapshot cannot be modified via query update'));
  }
  return next();
});

evaluationAssignmentSchema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('EvaluationAssignment records cannot be physically deleted'));
});

evaluationAssignmentSchema.index(
  { cycle: 1, evaluatee: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
evaluationAssignmentSchema.index({ cycle: 1, 'orgSnapshot.departmentAncestors': 1, overallStatus: 1 });
evaluationAssignmentSchema.index({ 'raters.evaluator': 1, cycle: 1 });
evaluationAssignmentSchema.index({ 'approvalSteps.assignedApproverIds': 1, overallStatus: 1 });

const EvaluationAssignment =
  mongoose.models.EvaluationAssignment ||
  mongoose.model('EvaluationAssignment', evaluationAssignmentSchema);

export default EvaluationAssignment;
