import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const qualificationSchema = new mongoose.Schema(
  {
    degree: { type: String, trim: true },
    field: { type: String, trim: true },
    institution: { type: String, trim: true },
    graduationYear: { type: Number, min: 1950, max: 2100 },
  },
  { _id: false }
);

const certificationSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true },
    issuer: { type: String, trim: true },
    issuedDate: { type: Date },
    expiryDate: { type: Date },
  },
  { _id: false }
);

const emergencyContactSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },
    relation: { type: String, trim: true },
    contact: { type: String, trim: true },
    occupation: { type: String, trim: true },
  },
  { _id: false }
);

const administrativeMetadataSchema = new mongoose.Schema(
  {
    gender: { type: String, trim: true },
    dateOfBirth: { type: Date },
    country: { type: String, trim: true },
    region: { type: String, trim: true },
    level: { type: String, trim: true },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    role: {
      type: String,
      enum: ['admin', 'team-leader', 'employee'],
      default: 'employee',
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
    },
    supervisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    employeeId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    position: {
      type: String,
      trim: true,
    },
    // Proposed employee category taxonomy pending ASTU HR confirmation
    employeeCategory: {
      type: String,
      enum: ['academic', 'administrative', 'technical', 'management', 'other'],
    },
    employmentType: {
      type: String,
      enum: ['full_time', 'part_time', 'contract', 'temporary'],
    },
    employmentStatus: {
      type: String,
      enum: ['active', 'on_leave', 'suspended', 'terminated', 'retired', 'inactive'],
    },
    hireDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    academicRank: {
      type: String,
      trim: true,
    },
    specialization: {
      type: String,
      trim: true,
    },
    experience: {
      type: String,
      trim: true,
    },
    experienceYears: {
      type: Number,
      min: 0,
      max: 80,
    },
    qualifications: [qualificationSchema],
    skills: [{ type: String, trim: true }],
    certifications: [certificationSchema],
    emergencyContact: emergencyContactSchema,
    administrativeMetadata: administrativeMetadataSchema,
    phone: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
    },
    profileImage: {
      type: String,
      default: '/image/astuLogo.png',
    },
    isActive: {
      type: Boolean,
      default: false,
    },
    approvalStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: {
      type: Date,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    rejectedAt: {
      type: Date,
    },
    rejectionReason: {
      type: String,
      trim: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    lastLogin: {
      type: Date,
    },
    permissions: [
      {
        type: String,
        enum: [
          'create_task',
          'edit_task',
          'delete_task',
          'evaluate_peer',
          'evaluate_self',
          'manage_users',
          'manage_departments',
          'approve_results',
          'view_reports',
        ],
      },
    ],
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
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

userSchema.virtual('fullName').get(function () {
  return `${this.firstName} ${this.lastName}`.trim();
});

userSchema.pre('validate', function (next) {
  if (this.supervisor && this._id && this.supervisor.toString() === this._id.toString()) {
    return next(new Error('An employee cannot be their own supervisor'));
  }
  if (this.hireDate && this.endDate && this.endDate < this.hireDate) {
    return next(new Error('Employment endDate cannot be earlier than hireDate'));
  }
  next();
});

// Automatically hash password before saving to DB
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();

  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Guard against direct password updates through update query hooks
// which would bypass pre('save') hashing and risk storing plaintext passwords.
userSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function (next) {
  const update = this.getUpdate() || {};
  if (update.password !== undefined || update.$set?.password !== undefined) {
    return next(new Error('Direct password updates via query update are prohibited; use user.save()'));
  }
  next();
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ team: 1, isActive: 1 });
userSchema.index({ department: 1, isActive: 1 });
userSchema.index({ supervisor: 1 });
userSchema.index({ approvalStatus: 1 });
userSchema.index({ employeeCategory: 1, employmentStatus: 1 });

export default mongoose.models.User || mongoose.model('User', userSchema);
