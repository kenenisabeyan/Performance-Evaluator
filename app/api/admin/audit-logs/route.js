import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import AuditLog, { AUDIT_ACTIONS } from '@/models/AuditLog';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { parsePagination } from '@/lib/pagination';
import { isValidObjectId } from '@/lib/validation';

// GET audit logs (admin only, strictly read-only)
export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePagination(searchParams, { defaultLimit: 30, maxLimit: 100 });

    const action = searchParams.get('action');
    const targetEntity = searchParams.get('targetEntity');
    const targetId = searchParams.get('targetId');
    const actor = searchParams.get('actor');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const query = {};
    if (action) {
      if (!AUDIT_ACTIONS.includes(action)) return apiError(400, 'Invalid audit action filter');
      query.action = action;
    }
    if (targetEntity) {
      if (
        ![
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
        ].includes(targetEntity)
      ) {
        return apiError(400, 'Invalid targetEntity filter');
      }
      query.targetEntity = targetEntity;
    }
    if (targetId) {
      if (!isValidObjectId(targetId)) return apiError(400, 'Invalid targetId');
      query.targetId = targetId;
    }
    if (actor) {
      if (!isValidObjectId(actor)) return apiError(400, 'Invalid actor ID');
      query.actor = actor;
    }
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        const s = new Date(startDate);
        if (Number.isNaN(s.getTime())) return apiError(400, 'Invalid startDate');
        query.createdAt.$gte = s;
      }
      if (endDate) {
        const e = new Date(endDate);
        if (Number.isNaN(e.getTime())) return apiError(400, 'Invalid endDate');
        query.createdAt.$lte = e;
      }
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate('actor', 'firstName lastName email employeeId role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      AuditLog.countDocuments(query),
    ]);

    return NextResponse.json({
      success: true,
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
