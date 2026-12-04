import mongoose from 'mongoose';
import {
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_TYPES,
  VALID_UNIT_TYPES,
} from '@/lib/validation';

const anchorSchema = new mongoose.Schema(
  {
    value: { type: Number, required: true },
    label: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const ratingScaleSchema = new mongoose.Schema(
  {
    scaleType: {
      type: String,
      enum: ['discrete_likert', 'percentage'],
      required: true,
    },
    min: { type: Number, required: true },
    max: { type: Number, required: true },
    step: { type: Number, default: 1, min: 0.01 },
    anchors: { type: [anchorSchema], default: [] },
    normalizationMode: {
      type: String,
      enum: ['proportional_max', 'zero_anchored_range', 'percentage'],
      required: true,
    },
    roundingPrecision: {
      type: Number,
      default: 2,
      min: 0,
      max: 4,
    },
  },
  { _id: false }
);

const criterionSchema = new mongoose.Schema(
  {
    criterionKey: { type: String, required: true, trim: true, maxlength: 100 },
    title: { type: String, required: true, trim: true, maxlength: 250 },
    description: { type: String, trim: true, maxlength: 1000 },
    weight: { type: Number, required: true, min: 0, max: 100 },
    requiresEvidence: { type: Boolean, default: false },
    evidenceHint: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const sectionSchema = new mongoose.Schema(
  {
    sectionKey: { type: String, required: true, trim: true, maxlength: 100 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    weight: { type: Number, min: 0, max: 100 },
    criteria: { type: [criterionSchema], default: [] },
  },
  { _id: false }
);

const componentSchema = new mongoose.Schema(
  {
    componentKey: { type: String, required: true, trim: true, maxlength: 100 },
    evaluationType: {
      type: String,
      enum: ['self', 'peer', 'supervisor', 'external_import', 'committee'],
      required: true,
    },
    label: { type: String, required: true, trim: true, maxlength: 150 },
    weight: { type: Number, required: true, min: 0, max: 100 },
    required: { type: Boolean, default: true },
    // External sources (e.g., student_import) default disabled per DEC-08 until authorized
    enabled: {
      type: Boolean,
      default: function () {
        return this.evaluationType !== 'external_import';
      },
    },
    minRaters: { type: Number, min: 0, default: null },
    maxRaters: { type: Number, min: 0, default: null },
    ratingScale: { type: ratingScaleSchema, default: undefined },
    allowCustomGoals: { type: Boolean, default: false },
    maxCustomGoalWeight: { type: Number, min: 0, max: 100, default: 0 },
    sections: { type: [sectionSchema], default: [] },
  },
  { _id: false }
);

const performanceBandSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, maxlength: 50 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    minScore: { type: Number, required: true, min: 0, max: 100 },
    maxScore: { type: Number, required: true, min: 0, max: 100 },
  },
  { _id: false }
);

const approvalStepTemplateSchema = new mongoose.Schema(
  {
    stepOrder: { type: Number, required: true, min: 1 },
    approverRule: {
      type: String,
      enum: ['supervisor', 'unit_manager', 'parent_unit_manager', 'hr_admin', 'committee'],
      required: true,
    },
  },
  { _id: false }
);

const evaluationTemplateSchema = new mongoose.Schema(
  {
    templateKey: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 80,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    applicableCategories: {
      type: [String],
      enum: VALID_EMPLOYEE_CATEGORIES,
      default: [],
    },
    applicableEmploymentTypes: {
      type: [String],
      enum: VALID_EMPLOYMENT_TYPES,
      default: [],
    },
    applicableUnitTypes: {
      type: [String],
      enum: VALID_UNIT_TYPES,
      default: [],
    },
    status: {
      type: String,
      enum: ['draft', 'published', 'retired'],
      default: 'draft',
      index: true,
    },
    ratingScale: {
      type: ratingScaleSchema,
      required: true,
    },
    components: {
      type: [componentSchema],
      default: [],
    },
    // Intentionally unconfigured ([]) until official ASTU HR approval (DEC-07)
    performanceBands: {
      type: [performanceBandSchema],
      default: [],
    },
    missingComponentPolicy: {
      type: String,
      enum: ['fail_completeness', 'renormalize', 'zero_fill'],
      default: 'fail_completeness',
    },
    // Intentionally unconfigured ([]) until official ASTU approval chain confirmation (COR-09)
    approvalChainTemplate: {
      type: [approvalStepTemplateSchema],
      default: [],
    },
    lockVersion: {
      type: Number,
      default: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    publishedAt: Date,
    retiredAt: Date,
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

evaluationTemplateSchema.post('init', function (doc) {
  doc._persistedStatus = doc.status;
});

evaluationTemplateSchema.post('save', function (doc) {
  doc._persistedStatus = doc.status;
});

evaluationTemplateSchema.pre('validate', function (next) {
  if (this.ratingScale && this.ratingScale.max <= this.ratingScale.min) {
    this.invalidate('ratingScale.max', 'ratingScale.max must be greater than ratingScale.min');
  }
  if (Array.isArray(this.components)) {
    for (const comp of this.components) {
      if (comp.ratingScale && comp.ratingScale.max <= comp.ratingScale.min) {
        this.invalidate(
          'components',
          `Component "${comp.componentKey}" ratingScale.max must exceed min`
        );
      }
      if (comp.minRaters !== null && comp.maxRaters !== null && comp.maxRaters < comp.minRaters) {
        this.invalidate(
          'components',
          `Component "${comp.componentKey}" maxRaters cannot be less than minRaters`
        );
      }
    }
  }
  next();
});

// Once published or retired, structural fields are strictly immutable (retire transition allowed).
evaluationTemplateSchema.pre('save', function (next) {
  if (!this.isNew && this._persistedStatus && this._persistedStatus !== 'draft') {
    const modified = this.modifiedPaths();
    const allowedOnPublished = new Set(['status', 'retiredAt', 'lockVersion', 'updatedAt']);
    const illegal = modified.filter((p) => !allowedOnPublished.has(p));
    if (illegal.length > 0 || (this._persistedStatus === 'retired' && modified.includes('status'))) {
      return next(
        new Error('Published or retired EvaluationTemplate versions are immutable; clone a new version instead')
      );
    }
  }
  next();
});

evaluationTemplateSchema.pre(['updateOne', 'updateMany', 'findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('Direct bulk updates or deletions on EvaluationTemplate records are prohibited'));
});

evaluationTemplateSchema.index({ templateKey: 1, version: 1 }, { unique: true });
evaluationTemplateSchema.index({ status: 1, isActive: 1 });
evaluationTemplateSchema.index({ applicableCategories: 1, status: 1 });

const EvaluationTemplate =
  mongoose.models.EvaluationTemplate ||
  mongoose.model('EvaluationTemplate', evaluationTemplateSchema);

export default EvaluationTemplate;
