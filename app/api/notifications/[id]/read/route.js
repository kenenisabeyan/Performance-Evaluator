import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Notification from '@/models/Notification';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';

export async function PATCH(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;

    await connectDB();

    if (id === 'all') {
      const now = new Date();
      await Notification.updateMany(
        { recipient: auth.user._id, isActive: true, readAt: null },
        { $set: { readAt: now } }
      );
      return NextResponse.json({ message: 'All notifications marked read', readAt: now });
    }

    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid notification ID');
    }

    const notification = await Notification.findById(id);
    if (!notification || !notification.isActive) {
      return apiError(404, 'Notification not found');
    }

    if (toIdString(notification.recipient) !== toIdString(auth.user._id)) {
      return apiError(403, 'You cannot modify another user notification');
    }

    if (!notification.readAt) {
      notification.readAt = new Date();
      await notification.save();
    }

    return NextResponse.json(notification);
  } catch (error) {
    return handleApiError(error);
  }
}
