import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { executeAcknowledgeAssignment } from '@/lib/evaluation/workflowService';

export async function POST(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    await connectDB();
    const res = await executeAcknowledgeAssignment({
      actor: auth.user,
      request,
      assignmentId: id,
      body,
    });
    if (!res.ok) return res.response;
    return NextResponse.json(res.data, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
