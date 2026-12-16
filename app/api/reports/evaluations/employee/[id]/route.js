import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { handleApiError, requireAuth } from '@/lib/authz';
import { getEmployeeEvaluationSummary } from '@/lib/reports/analyticsService';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const cycleId = searchParams.get('cycleId') || null;

    await connectDB();

    const res = await getEmployeeEvaluationSummary({
      actor: auth.user,
      targetUserId: id,
      cycleId,
    });
    if (!res.ok) return res.response;

    return NextResponse.json(res.data);
  } catch (error) {
    return handleApiError(error);
  }
}
