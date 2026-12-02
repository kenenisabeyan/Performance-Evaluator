import mongoose from 'mongoose';

export const UNIT_TYPES = [
  'university',
  'college',
  'school',
  'institute',
  'faculty',
  'directorate',
  'department',
  'administrative_office',
  'section',
  'team',
];

const departmentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    unitType: {
      type: String,
      enum: UNIT_TYPES,
      default: 'department',
    },
    parentUnit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    ancestors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department',
      },
    ],
    description: {
      type: String,
      trim: true,
    },
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    employees: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    effectiveFrom: {
      type: Date,
      default: Date.now,
    },
    effectiveTo: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

departmentSchema.pre('validate', function (next) {
  if (this.parentUnit && this._id && this.parentUnit.toString() === this._id.toString()) {
    return next(new Error('An organizational unit cannot be its own parent'));
  }
  if (this.effectiveFrom && this.effectiveTo && this.effectiveTo < this.effectiveFrom) {
    return next(new Error('effectiveTo cannot precede effectiveFrom'));
  }
  next();
});

departmentSchema.pre('save', async function (next) {
  if (!this.isModified('parentUnit')) return next();

  if (!this.parentUnit) {
    this.ancestors = [];
    return next();
  }

  try {
    const DepartmentModel = this.constructor;
    const parent = await DepartmentModel.findById(this.parentUnit).select('_id ancestors');
    if (!parent) {
      return next(new Error('Parent organizational unit not found'));
    }

    const selfId = this._id?.toString();
    const parentAncestors = (parent.ancestors || []).map((a) => a.toString());
    if (selfId && (parent._id.toString() === selfId || parentAncestors.includes(selfId))) {
      return next(new Error('Circular organizational hierarchy detected'));
    }

    this.ancestors = [...(parent.ancestors || []), parent._id];
    next();
  } catch (err) {
    next(err);
  }
});

departmentSchema.index({ parentUnit: 1, isActive: 1 });
departmentSchema.index({ ancestors: 1 });
departmentSchema.index({ unitType: 1, isActive: 1 });

const Department = mongoose.models.Department || mongoose.model('Department', departmentSchema);

export default Department;
