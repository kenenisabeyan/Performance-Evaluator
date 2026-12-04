import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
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

    const actor = auth.user;
    const actorId = toIdString(actor._id);

    if (body?.evaluator && String(body.evaluator) !== actorId) {
      return apiError(403, 'Forbidden: cannot spoof peer evaluator identity');
    }

    if (body?.schemaVersion !== undefined && Number(body.schemaVersion) === 2) {
      return apiError(422, 'Phase 04 v2 evaluations must use the v2 cycle submission workflow');
    }

    if (body?.overallScore !== undefined && body?.overallScore !== null) {
      return apiError(422, 'Client-supplied overallScore is prohibited; scores are calculated server-side');
    }

    if (body?.status !== undefined && body.status !== 'submitted') {
      return apiError(422, 'Invalid status override on legacy peer-evaluation submission');
    }

    const yearNum = Number(body?.year || new Date().getFullYear());
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      return apiError(422, 'Invalid evaluation year');
    }

    let evaluateeId = body?.evaluateeId;
    const tasks = Array.isArray(body?.tasks) ? body.tasks : [];

    if (tasks.length === 0) {
      return apiError(400, 'No tasks provided');
    }

    if (tasks[0]?.task !== undefined) {
      evaluateeId = evaluateeId || body.employeeId;
    } else {
      evaluateeId = evaluateeId || body.employee?._id || body.employee?.id;
    }

    if (!evaluateeId || !isValidObjectId(String(evaluateeId))) {
      return apiError(400, 'Valid evaluateeId is required for peer evaluation');
    }

    if (String(evaluateeId) === actorId) {
      return apiError(403, 'Cannot submit a peer evaluation for yourself');
    }

    await connectDB();

    const evaluatee = await User.findById(evaluateeId).select('_id team department isActive');
    if (!evaluatee || evaluatee.isActive === false) {
      return apiError(404, 'Evaluatee not found');
    }

    const actorTeamId = toIdString(actor.team);
    const evaluateeTeamId = toIdString(evaluatee.team);
    if (!actorTeamId || !evaluateeTeamId || actorTeamId !== evaluateeTeamId) {
      return apiError(403, 'Can only evaluate peers in the same team');
    }

    const { tasksById, peerCriteriaByKey } = await loadAuthoritativeTaskMaps(
      evaluatee._id,
      'peer_evaluation'
    );
    const { criteria, overallScore } = normalizeLegacyCriteria(tasks, {
      tasksById,
      peerCriteriaByKey,
    });

    const evaluation = new Evaluation({
      schemaVersion: 1,
      evaluator: actor._id, // Derived strictly from authenticated session
      evaluatee: evaluatee._id,
      evaluationType: 'peer',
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
      strengths: [],
      areasForImprovement: [],
      recommendations: [],
      status: 'submitted',
    });

    await evaluation.save();

    await recordAudit({
      actor,
      action: 'EVALUATION_SUBMITTED',
      targetEntity: 'Evaluation',
      targetId: evaluation._id,
      summary: `Submitted legacy peer evaluation (${criteria.length} criteria)`,
      changes: {
        orgContext: sanitizeAuditContext(
          { department: evaluatee.department, team: evaluatee.team },
          null
        ),
        after: {
          schemaVersion: 1,
          evaluationType: 'peer',
          evaluatee: evaluatee._id,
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
