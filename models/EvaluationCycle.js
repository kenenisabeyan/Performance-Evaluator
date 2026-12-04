import mongoose from 'mongoose';
import {
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_STATUSES,
  VALID_EMPLOYMENT_TYPES,
} from '@/lib/validation';

const windowSchema = new mongoose.Schema(
  {
    openAt: { type: Date },
    closeAt: { type: Date },
  },
  { _id: false }
);

const templateBindingSchema = new mongoose.Schema(
  {
    employeeCategory: { type: String, enum: VALID_EMPLOYEE_CATEGORIES },
    employmentType: { type: String, enum: VALID_EMPLOYMENT_TYPES },
    unitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'EvaluationTemplate', required: true },
    templateVersion: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const evaluationCycleSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 60,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    cycleType: {
      type: String,
      enum: ['annual', 'biannual', 'semester', 'quarterly', 'probation', 'custom'],
      required: true,
    },
    calendarLabel: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
    },
    selfEvalWindow: { type: windowSchema, default: () => ({}) },
    peerEvalWindow: { type: windowSchema, default: () => ({}) },
    supervisorEvalWindow: { type: windowSchema, default: () => ({}) },
    reviewWindow: { type: windowSchema, default: () => ({}) },
    // DEC-09 / COR-03: Unconfigured & disabled by default until ASTU HR policy confirmed
    appealConfig: {
      enabled: { type: Boolean, default: false },
      windowDays: { type: Number, min: 1, default: null },
      adjudicatorRule: { type: String, trim: true, default: null },
    },
    // DEC-07 / COR-03: Remains false unless bound templates define verified grading bands
    requirePerformanceBands: {
      type: Boolean,
      default: false,
    },
    // DEC-08: Disabled by default until student evaluation authorized
    enableStudentEvaluation: {
      type: Boolean,
      default: false,
    },
    // COR-09: When true, launch validates non-empty approvalChainTemplate on bound templates
    requireMultiStepApproval: {
      type: Boolean,
      default: false,
    },
    allowLateWithOverride: {
      type: Boolean,
      default: false,
    },
    eligibilityRules: {
      categories: { type: [String], enum: VALID_EMPLOYEE_CATEGORIES, default: [] },
      employmentTypes: { type: [String], enum: VALID_EMPLOYMENT_TYPES, default: [] },
      unitIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }], default: [] },
      minTenureDays: { type: Number, min: 0, default: null },
      excludeStatuses: { type: [String], enum: VALID_EMPLOYMENT_STATUSES, default: [] },
    },
    templateBindings: {
      type: [templateBindingSchema],
      default: [],
    },
    // DEC-03 / COR-03: Strict privacy defaults; numeric disclosure thresholds remain null until HR sign-off
    visibilityPolicy: {
      peerAnonymity: {
        type: String,
        enum: ['anonymous', 'supervisor_visible', 'open'],
        default: 'anonymous',
      },
      minPeersForAggregate: { type: Number, min: 1, default: null },
      blindSupervisorUntilSelfSubmitted: { type: Boolean, default: true },
      releaseDetailsToEvaluateeOn: {
        type: String,
        enum: ['finalized', 'approved'],
        default: 'finalized',
      },
      minGroupSizeForStats: { type: Number, min: 1, default: null },
    },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'active', 'review_locked', 'closed', 'archived'],
      default: 'draft',
      index: true,
    },
    lockVersion: {
      type: Number,
      default: 0,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    launchedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    launchedAt: Date,
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    closedAt: Date,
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

evaluationCycleSchema.pre('validate', function (next) {
  if (this.periodStart && this.periodEnd && this.periodEnd < this.periodStart) {
    this.invalidate('periodEnd', 'periodEnd must be on or after periodStart');
  }

  for (const key of ['selfEvalWindow', 'peerEvalWindow', 'supervisorEvalWindow', 'reviewWindow']) {
    const win = this[key];
    if (win?.openAt && win?.closeAt && win.closeAt < win.openAt) {
      this.invalidate(`${key}.closeAt`, `${key}.closeAt must be on or after openAt`);
    }
  }

  if (this.appealConfig?.enabled) {
    if (!Number.isInteger(this.appealConfig.windowDays) || this.appealConfig.windowDays < 1) {
      this.invalidate(
        'appealConfig.windowDays',
        'appealConfig.windowDays (>= 1) is required when appealConfig.enabled is true'
      );
    }
    if (!this.appealConfig.adjudicatorRule) {
      this.invalidate(
        'appealConfig.adjudicatorRule',
        'appealConfig.adjudicatorRule is required when appealConfig.enabled is true'
      );
    }
  }

  next();
});

evaluationCycleSchema.index({ status: 1, periodStart: -1 });
evaluationCycleSchema.index({ 'eligibilityRules.unitIds': 1 });

const EvaluationCycle =
  mongoose.models.EvaluationCycle ||
  mongoose.model('EvaluationCycle', evaluationCycleSchema);

export default EvaluationCycle;
