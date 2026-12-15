import Notification from '@/models/Notification';
import { toIdString } from '@/lib/authz';
import { sanitizeString } from '@/lib/validation';

/**
 * Persists privacy-safe in-app workflow notifications.
 * External SMTP remains unconfigured unless infrastructure explicitly wires INT-02,
 * ensuring mail unavailability never rolls back core evaluation mutations.
 */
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
      emailStatus: 'not_configured',
    },
  });

  if (session) {
    return doc.save({ session });
  }
  return doc.save();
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
