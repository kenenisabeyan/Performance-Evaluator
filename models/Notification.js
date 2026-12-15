import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = [
  'assignment_enrolled',
  'goal_updated',
  'eval_submitted',
  'revision_requested',
  'approval_step_decided',
  'eval_finalized',
  'eval_acknowledged',
  'appeal_submitted',
  'appeal_resolved',
  'override_applied',
];

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    link: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '/evaluations',
    },
    relatedEntity: {
      type: String,
      enum: [
        'EvaluationCycle',
        'EvaluationAssignment',
        'Evaluation',
        'EvaluationAppeal',
        'EvaluationEvidence',
      ],
      default: 'EvaluationAssignment',
    },
    relatedId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    readAt: {
      type: Date,
      default: null,
    },
    deliveryChannels: {
      inApp: { type: Boolean, default: true },
      emailStatus: {
        type: String,
        enum: ['not_configured', 'skipped', 'queued', 'sent', 'failed'],
        default: 'not_configured',
      },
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

notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });

const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

export default Notification;
