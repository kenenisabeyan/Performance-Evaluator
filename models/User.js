import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: true,
    trim: true
  },
  lastName: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    index: true // Added index for faster queries
  },
  password: {
    type: String,
    required: true,
    minlength: 6
  },
  role: {
    type: String,
    enum: ['admin', 'team-leader', 'employee'],
    default: 'employee'
  },
  department: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department'
  },
  team: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Team'
  },
  employeeId: {
    type: String,
    unique: true,
    sparse: true,
    index: true // Added index for faster queries
  },
  position: {
    type: String,
    trim: true
  },
  phone: {
    type: String,
    trim: true
  },
  address: {
    type: String,
    trim: true
  },
  profileImage: {
    type: String,
    default: '/image/astuLogo.png' // Modernized default
  },
  isActive: {
    type: Boolean,
    default: false
  },
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  approvedAt: {
    type: Date
  },
  rejectedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  rejectedAt: {
    type: Date
  },
  rejectionReason: {
    type: String,
    trim: true
  },
  tokenVersion: {
    type: Number,
    default: 0
  },
  lastLogin: {
    type: Date
  },
  permissions: [{
    type: String,
    enum: [
      'create_task', 'edit_task', 'delete_task', 
      'evaluate_peer', 'evaluate_self', 
      'manage_users', 'manage_departments', 
      'approve_results', 'view_reports'
    ]
  }],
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
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for full name construction
userSchema.virtual('fullName').get(function() {
  return `${this.firstName} ${this.lastName}`.trim();
});

// Automatically hash password before saving to DB
userSchema.pre('save', async function(next) {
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
userSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function(next) {
  const update = this.getUpdate() || {};
  if (update.password !== undefined || update.$set?.password !== undefined) {
    return next(new Error('Direct password updates via query update are prohibited; use user.save()'));
  }
  next();
});

// Compare hashed password method for authentication
userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ team: 1, isActive: 1 });
userSchema.index({ department: 1, isActive: 1 });
userSchema.index({ approvalStatus: 1 });

export default mongoose.models.User || mongoose.model('User', userSchema);
