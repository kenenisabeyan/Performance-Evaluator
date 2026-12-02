import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    description: {
      type: String,
      trim: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    leader: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    members: [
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

// Prevent duplicate member references inside Team.members
teamSchema.pre('save', function (next) {
  if (Array.isArray(this.members) && this.members.length > 0) {
    const seen = new Set();
    this.members = this.members.filter((m) => {
      const id = m?.toString();
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  next();
});

teamSchema.index({ department: 1, isActive: 1 });
teamSchema.index({ leader: 1, isActive: 1 });
teamSchema.index({ members: 1 });

const Team = mongoose.models.Team || mongoose.model('Team', teamSchema);

export default Team;
