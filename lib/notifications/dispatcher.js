import Notification from '@/models/Notification';
import User from '@/models/User';
import { toIdString } from '@/lib/authz';
import { sanitizeString } from '@/lib/validation';
import {
  getEmailConfigStatus,
  sendEvaluationNotificationEmail,
} from '@/lib/notifications/emailAdapter';

/**
 * Persists privacy-safe in-app workflow notifications.
 * External SMTP remains unconfigured unless infrastructure explicitly wires INT-02,
 * ensuring mail unavailability never rolls back core evaluation mutations.
 */
async function deliverEmailForNotificationDoc(savedDoc, emailCfg = getEmailConfigStatus()) {
  if (!savedDoc || !emailCfg.configured) return null;
  const recipientId = toIdString(savedDoc.recipient);
  if (!recipientId) return null;

  try {
    const userDoc = await User.findById(recipientId).select('email firstName isActive').lean();
    if (userDoc?.email && userDoc.isActive) {
      const baseUrl = String(process.env.NEXTAUTH_URL || '').replace(/\/+$/, '');
      const actionUrl = baseUrl ? `${baseUrl}${savedDoc.link}` : savedDoc.link;
      const mailRes = await sendEvaluationNotificationEmail({
        to: userDoc.email,
        recipientName: userDoc.firstName || 'Employee',
        title: savedDoc.title,
        message: savedDoc.message,
        actionUrl,
      });
      await Notification.updateOne(
        { _id: savedDoc._id },
        { $set: { 'deliveryChannels.emailStatus': mailRes.emailStatus } }
      );
      return mailRes.emailStatus;
    }
    await Notification.updateOne(
      { _id: savedDoc._id },
      { $set: { 'deliveryChannels.emailStatus': 'skipped' } }
    );
    return 'skipped';
  } catch {
    await Notification.updateOne(
      { _id: savedDoc._id },
      { $set: { 'deliveryChannels.emailStatus': 'failed' } }
    ).catch(() => {});
    return 'failed';
  }
}

export async function createNotification({
  recipient,
  type,
  title,
  message,
  link = '/evaluations',
  relatedEntity = 'EvaluationAssignment',
  relatedId = null,
  session = null,
}) {
  const recipientId = toIdString(recipient);
  if (!recipientId) return null;

  const emailCfg = getEmailConfigStatus();
  const initialEmailStatus = emailCfg.configured ? 'queued' : 'not_configured';

  const doc = new Notification({
    recipient: recipientId,
    type,
    title: sanitizeString(String(title || ''), 200),
    message: sanitizeString(String(message || ''), 1000),
    link: String(link || '/evaluations').slice(0, 300),
    relatedEntity,
    relatedId,
    deliveryChannels: {
      inApp: true,
      emailStatus: initialEmailStatus,
    },
  });

  if (session) {
    return doc.save({ session });
  }

  const saved = await doc.save();

  // Only attempt non-blocking SMTP delivery outside DB transactions when configured.
  if (emailCfg.configured) {
    await deliverEmailForNotificationDoc(saved, emailCfg);
  }

  return saved;
}

/**
 * Flushes post-commit SMTP emails for notification documents persisted inside
 * replica-set MongoDB transactions (where network I/O is deferred until commit).
 */
export async function flushQueuedNotificationEmails(savedDocs = []) {
  const emailCfg = getEmailConfigStatus();
  if (!emailCfg.configured || !Array.isArray(savedDocs) || savedDocs.length === 0) {
    return;
  }
  for (const doc of savedDocs) {
    if (doc?.deliveryChannels?.emailStatus === 'queued') {
      await deliverEmailForNotificationDoc(doc, emailCfg);
    }
  }
}

export async function dispatchNotifications(items = [], { session = null } = {}) {
  const uniqueByRecipientAndType = new Map();
  for (const item of items) {
    const rid = toIdString(item?.recipient);
    if (!rid) continue;
    const key = `${rid}:${item.type}:${toIdString(item.relatedId) || ''}`;
    if (!uniqueByRecipientAndType.has(key)) {
      uniqueByRecipientAndType.set(key, item);
    }
  }

  const saved = [];
  for (const item of uniqueByRecipientAndType.values()) {
    const doc = await createNotification({ ...item, session });
    if (doc) saved.push(doc);
  }
  return saved;
}
