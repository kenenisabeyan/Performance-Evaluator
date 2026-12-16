import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { handleApiError, requireAuth } from '@/lib/authz';
import { parsePaginationParams } from '@/lib/evaluation/privacy';
import { getOrgAnalyticsSummary } from '@/lib/reports/analyticsService';

export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit } = parsePaginationParams(searchParams, {
      defaultLimit: 20,
      maxLimit: 100,
    });

    const cycleId = searchParams.get('cycleId') || null;
    const departmentId = searchParams.get('departmentId') || null;
    const teamId = searchParams.get('teamId') || null;

    const res = await getOrgAnalyticsSummary({
      actor: auth.user,
      cycleId,
      departmentId,
      teamId,
      page,
      limit,
    });
    if (!res.ok) return res.response;

    const { allRowsForExport: _omit, ...safePayload } = res.data;
    return NextResponse.json(safePayload);
  } catch (error) {
    return handleApiError(error);
  }
}
