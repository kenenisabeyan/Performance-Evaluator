import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Notification from '@/models/Notification';
import { handleApiError, requireAuth } from '@/lib/authz';
import { buildPaginationMeta, parsePaginationParams } from '@/lib/evaluation/privacy';

export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePaginationParams(searchParams, {
      defaultLimit: 20,
      maxLimit: 100,
    });
    const unreadOnly = searchParams.get('unreadOnly') === 'true';

    const query = { recipient: auth.user._id, isActive: true };
    if (unreadOnly) {
      query.readAt = null;
    }

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(query),
      Notification.countDocuments({
        recipient: auth.user._id,
        isActive: true,
        readAt: null,
      }),
    ]);

    return NextResponse.json({
      items,
      unreadCount,
      pagination: buildPaginationMeta(page, limit, total),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
