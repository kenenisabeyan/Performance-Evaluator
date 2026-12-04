import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import {
  loadAuthoritativeTaskMaps,
  normalizeLegacyCriteria,
} from '@/lib/evaluation/legacySubmission';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';

export async function POST(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const actorId = toIdString(auth.user._id);
    const requestedOwner = body?.userId || body?.evaluateeId || body?.evaluator;
    if (requestedOwner && String(requestedOwner) !== actorId) {
      return apiError(403, 'Forbidden: cannot submit self-evaluation on behalf of another employee');
    }

    if (body?.schemaVersion !== undefined && Number(body.schemaVersion) === 2) {
      return apiError(422, 'Phase 04 v2 evaluations must use the v2 cycle submission workflow');
    }

    if (body?.overallScore !== undefined && body?.overallScore !== null) {
      return apiError(422, 'Client-supplied overallScore is prohibited; scores are calculated server-side');
    }

    if (body?.status !== undefined && body.status !== 'submitted') {
      return apiError(422, 'Invalid status override on legacy self-evaluation submission');
    }

    const yearNum = Number(body?.year || new Date().getFullYear());
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      return apiError(422, 'Invalid evaluation year');
    }

    const tasks = Array.isArray(body?.tasks) ? body.tasks : [];
    if (tasks.length === 0) {
      return apiError(400, 'At least one evaluation task is required');
    }

    await connectDB();

    const { tasksById, peerCriteriaByKey } = await loadAuthoritativeTaskMaps(
      auth.user._id,
      'self_evaluation'
    );
    const { criteria, overallScore } = normalizeLegacyCriteria(tasks, {
      tasksById,
      peerCriteriaByKey,
    });

    const evaluation = new Evaluation({
      schemaVersion: 1,
      evaluator: auth.user._id,
      evaluatee: auth.user._id,
      evaluationType: 'self',
      evaluationPeriod: {
        startDate: new Date(`${yearNum}-01-01`),
        endDate: new Date(`${yearNum}-12-31`),
      },
      criteria: criteria.map((c) => ({
        criterion: c.criterion,
        weight: c.weight,
        score: c.score,
        ...(c.rawRating !== undefined ? { rawRating: c.rawRating } : {}),
        normalizedScore: c.normalizedScore,
      })),
      overallScore,
      status: 'submitted',
    });

    await evaluation.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_SUBMITTED',
      targetEntity: 'Evaluation',
      targetId: evaluation._id,
      summary: `Submitted legacy self-evaluation (${criteria.length} criteria)`,
      changes: {
        orgContext: sanitizeAuditContext(
          { department: auth.user.department, team: auth.user.team },
          null
        ),
        after: {
          schemaVersion: 1,
          evaluationType: 'self',
          overallScore: evaluation.overallScore,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(
      {
        success: true,
        evaluationId: evaluation._id,
        overallScore: evaluation.overallScore,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
