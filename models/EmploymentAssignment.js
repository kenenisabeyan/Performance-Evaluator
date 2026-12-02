import mongoose from 'mongoose';

export const ASSIGNMENT_CHANGE_TYPES = [
  'initial',
  'department_transfer',
  'position_change',
  'team_change',
  'supervisor_change',
  'reorganization',
  'status_change',
];

const employmentAssignmentSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
    },
    position: {
      type: String,
      trim: true,
    },
    supervisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    employeeCategory: {
      type: String,
      enum: ['academic', 'administrative', 'technical', 'management', 'other'],
    },
    employmentType: {
      type: String,
      enum: ['full_time', 'part_time', 'contract', 'temporary'],
    },
    changeType: {
      type: String,
      enum: ASSIGNMENT_CHANGE_TYPES,
      required: true,
      default: 'initial',
    },
    effectiveDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    endDate: {
      type: Date,
      default: null,
    },
    isCurrent: {
      type: Boolean,
      default: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

employmentAssignmentSchema.pre('validate', function (next) {
  if (this.supervisor && this.employee && this.supervisor.toString() === this.employee.toString()) {
    return next(new Error('An employee cannot be assigned as their own supervisor'));
  }
  if (this.effectiveDate && this.endDate && this.endDate < this.effectiveDate) {
    return next(new Error('Assignment endDate cannot precede effectiveDate'));
  }
  next();
});

// Protect historical assignment records from silent rewrites or deletion.
employmentAssignmentSchema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], function (next) {
  return next(new Error('EmploymentAssignment historical records cannot be deleted'));
});

employmentAssignmentSchema.pre(['updateOne', 'updateMany'], function (next) {
  return next(new Error('Bulk updates to EmploymentAssignment records are prohibited'));
});

employmentAssignmentSchema.pre('findOneAndUpdate', function (next) {
  const filter = this.getFilter() || {};
  const update = this.getUpdate() || {};
  const setFields = Object.keys(update.$set || update).filter((k) => !k.startsWith('$'));
  const allowedCloseFields = new Set(['endDate', 'isCurrent', 'updatedAt']);
  const isClosingCurrent =
    filter.isCurrent === true &&
    (update.$set?.isCurrent === false || update.isCurrent === false) &&
    setFields.every((f) => allowedCloseFields.has(f));

  if (!isClosingCurrent) {
    return next(new Error('Historical EmploymentAssignment records are immutable'));
  }
  next();
});

employmentAssignmentSchema.index({ employee: 1, effectiveDate: -1 });
employmentAssignmentSchema.index({ employee: 1, isCurrent: 1 });
employmentAssignmentSchema.index(
  { employee: 1 },
  {
    name: 'uniq_current_assignment_per_employee',
    unique: true,
    partialFilterExpression: { isCurrent: true },
  }
);

const EmploymentAssignment =
  mongoose.models.EmploymentAssignment ||
  mongoose.model('EmploymentAssignment', employmentAssignmentSchema);

export default EmploymentAssignment;
