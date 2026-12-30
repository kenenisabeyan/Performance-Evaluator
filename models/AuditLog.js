import mongoose from 'mongoose';

export const AUDIT_ACTIONS = [
  'USER_CREATED',
  'USER_UPDATED',
  'USER_STATUS_CHANGED',
  'USER_APPROVED',
  'USER_REJECTED',
  'ROLE_CHANGED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET_REQUESTED',
  'PASSWORD_RESET_COMPLETED',
  'DEPARTMENT_CREATED',
  'DEPARTMENT_UPDATED',
  'DEPARTMENT_DEACTIVATED',
  'DEPARTMENT_TRANSFER',
  'TEAM_CREATED',
  'TEAM_UPDATED',
  'TEAM_DEACTIVATED',
  'TEAM_ASSIGNMENT_CHANGED',
  'SUPERVISOR_CHANGED',
  'EMPLOYMENT_STATUS_CHANGED',
  'EVALUATION_CONFIG_CHANGED',
  'EVALUATION_CYCLE_CREATED',
  'EVALUATION_CYCLE_LAUNCHED',
  'EVALUATION_CYCLE_STATE_CHANGED',
  'EVALUATION_TEMPLATE_CREATED',
  'EVALUATION_TEMPLATE_UPDATED',
  'EVALUATION_TEMPLATE_PUBLISHED',
  'EVALUATION_TEMPLATE_RETIRED',
  'EVALUATION_GOALS_UPDATED',
  'EVALUATION_PEER_ASSIGNED',
  'EVALUATION_OVERRIDE_APPLIED',
  'EVALUATION_APPROVAL_STEP_DECIDED',
  'EVALUATION_FINALIZED',
  'EVALUATION_ACKNOWLEDGED',
  'EVALUATION_APPEAL_SUBMITTED',
  'EVALUATION_APPEAL_RESOLVED',
  'EVALUATION_DRAFT_CREATED',
  'EVALUATION_SUBMITTED',
  'EVALUATION_REVISION_REQUESTED',
  'EVALUATION_APPROVED',
  'EVALUATION_REJECTED',
  'EVALUATION_EVIDENCE_UPLOADED',
  'EVALUATION_EVIDENCE_QUARANTINED',
  'EVALUATION_EVIDENCE_SCAN_FAILED',
  'EVALUATION_EVIDENCE_DELETED',
  'EVALUATION_EVIDENCE_ACCESSED',
  'EVALUATION_REPORT_EXPORTED',
  'EVALUATION_LEGACY_REMEDIATED',
];

const SENSITIVE_KEY_PATTERN =
  /password|token|secret|hash|dateOfBirth|dob|emergencyContact|resetUrl|cookie|apiKey|privateKey/i;

function stripSensitive(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => stripSensitive(v, depth + 1));
  if (typeof value === 'object' && !(value instanceof Date) && !(value instanceof mongoose.Types.ObjectId)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) continue;
      out[k] = stripSensitive(v, depth + 1);
    }
    return out;
  }
  return value;
}

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
      trim: true,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
      index: true,
    },
    targetEntity: {
      type: String,
      enum: [
        'User',
        'Department',
        'Team',
        'EmploymentAssignment',
        'Evaluation',
        'Task',
        'EvaluationCycle',
        'EvaluationTemplate',
        'EvaluationAssignment',
        'EvaluationEvidence',
        'EvaluationAppeal',
        'Notification',
      ],
      required: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    changes: {
      type: mongoose.Schema.Types.Mixed,
    },
    correlationId: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

auditLogSchema.pre('save', function () {
  if (this.changes) {
    this.changes = stripSensitive(this.changes);
  }
});

// Audit logs are strictly append-only; ordinary and admin operations cannot alter or delete them.
auditLogSchema.pre(
  ['findOneAndUpdate', 'updateOne', 'updateMany', 'findOneAndDelete', 'deleteOne', 'deleteMany'],
  function () {
    throw new Error('AuditLog records are immutable and cannot be modified or deleted');
  }
);

auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ targetEntity: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);

export default AuditLog;
