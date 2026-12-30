import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import Task from '@/models/Task';
import User from '@/models/User';
import {
  apiError,
  assertTeamScope,
  checkOrgSnapshotManagementScope,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import {
  canEvaluateeViewEvaluationStatus,
  redactEvaluationForActor,
  sanitizeAuditContext,
} from '@/lib/evaluation/privacy';
import { normalizeLegacyCriteria } from '@/lib/evaluation/legacySubmission';

const VALID_EVAL_STATUSES = [
  'draft',
  'submitted',
  'reviewed',
  'under_review',
  'revision_requested',
  'approved',
  'rejected',
  'finalized',
];

// GET evaluations based on user role, delegated org scope, and Phase 04B privacy/redaction rules
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const evaluationType = searchParams.get('evaluationType');
    const status = searchParams.get('status');
    const evaluatee = searchParams.get('evaluatee');
    const task = searchParams.get('task');
    const cycleId = searchParams.get('cycleId');
    const assignmentId = searchParams.get('assignmentId');
    const schemaVersionParam = searchParams.get('schemaVersion');
    const mine = searchParams.get('mine') === 'true';
    const limitParam = parseInt(searchParams.get('limit') || '100', 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 100;

    const query = { isActive: true };

    if (schemaVersionParam === '2') {
      query.schemaVersion = 2;
      query.superseded = false;
    } else if (schemaVersionParam === 'legacy') {
      query.schemaVersion = { $ne: 2 };
    }

    if (cycleId) {
      if (!isValidObjectId(cycleId)) return apiError(400, 'Invalid cycleId');
      query.cycle = cycleId;
    }
    if (assignmentId) {
      if (!isValidObjectId(assignmentId)) return apiError(400, 'Invalid assignmentId');
      query.evaluationAssignment = assignmentId;
    }
    if (evaluationType) {
      if (!['self', 'peer', 'supervisor'].includes(evaluationType)) {
        return apiError(400, 'Invalid evaluationType');
      }
      query.evaluationType = evaluationType;
    }
    if (status) {
      if (!VALID_EVAL_STATUSES.includes(status)) {
        return apiError(400, 'Invalid evaluation status');
      }
      query.status = status;
    }
    if (evaluatee) {
      if (!isValidObjectId(evaluatee)) return apiError(400, 'Invalid evaluatee ID');
      query.evaluatee = evaluatee;
    }
    if (task) {
      if (!isValidObjectId(task)) return apiError(400, 'Invalid task ID');
      query.task = task;
    }

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);
    const hasDelegatedLeadership =
      orgScope.managedTreeDeptIds.length > 0 || orgScope.ledTeamIds.length > 0;

    if (mine) {
      query.evaluator = actor._id;
    } else if (actor.role === 'employee' && !hasDelegatedLeadership) {
      query.$or = [{ evaluator: actor._id }, { evaluatee: actor._id }];
    } else if (actor.role === 'team-leader' || hasDelegatedLeadership) {
      const actorTeamId = toIdString(actor.team);
      if (
        actor.role === 'team-leader' &&
        !actorTeamId &&
        orgScope.ledTeamIds.length === 0 &&
        orgScope.managedTreeDeptIds.length === 0
      ) {
        return apiError(403, 'Team leader has no assigned team');
      }

      // Preserve simple single-team User.find({ team }) path when no hierarchy dept manager delegation exists
      let scopedMemberIds = [];
      if (orgScope.managedTreeDeptIds.length === 0 && orgScope.ledTeamIds.length <= 1) {
        const teamIdToUse = orgScope.ledTeamIds[0] || actorTeamId;
        const teamMembers = await User.find({ team: teamIdToUse }).select('_id');
        scopedMemberIds = teamMembers.map((member) => member._id);
      } else {
        const memberQueries = [];
        if (orgScope.effectiveTeamIds.length > 0) {
          memberQueries.push(User.find({ team: { $in: orgScope.effectiveTeamIds } }).select('_id'));
        }
        if (orgScope.managedTreeDeptIds.length > 0) {
          memberQueries.push(
            User.find({ department: { $in: orgScope.managedTreeDeptIds } }).select('_id')
          );
        }
        const results = await Promise.all(memberQueries);
        const seen = new Set();
        for (const list of results) {
          for (const u of list) {
            if (!seen.has(u._id.toString())) {
              seen.add(u._id.toString());
              scopedMemberIds.push(u._id);
            }
          }
        }
      }

      if (evaluatee && !scopedMemberIds.some((id) => id.toString() === String(evaluatee))) {
        return apiError(403, 'Access denied outside your team or unit scope');
      }

      // Scope unit reports/lists by evaluatee (or orgSnapshot), preventing external evaluatee leaks
      const unitOr = [{ evaluatee: { $in: scopedMemberIds } }];
      if (orgScope.effectiveTeamIds.length > 0) {
        unitOr.push({ 'orgSnapshot.team': { $in: orgScope.effectiveTeamIds } });
      }
      if (orgScope.managedTreeDeptIds.length > 0) {
        unitOr.push({ 'orgSnapshot.department': { $in: orgScope.managedTreeDeptIds } });
      }
      query.$or = unitOr;
    }

    const evaluations = await Evaluation.find(query)
      .populate('task', 'title description category')
      .populate('cycle', 'visibilityPolicy')
      .populate('evaluator', 'firstName lastName email employeeId')
      .populate('evaluatee', 'firstName lastName email employeeId')
      .populate('reviewedBy', 'firstName lastName email')
      .sort({ createdAt: -1 })
      .limit(limit);

    // Server-side confidentiality & peer-anonymity enforcement (AUD-10, COR-07, COR-08)
    const sanitized = [];
    for (const ev of evaluations) {
      const isEvaluatee = toIdString(ev.evaluatee?._id || ev.evaluatee) === orgScope.actorId;
      const isEvaluator = toIdString(ev.evaluator?._id || ev.evaluator) === orgScope.actorId;
      const visibilityPolicy = ev.cycle?.visibilityPolicy || { peerAnonymity: 'anonymous' };

      // Drafts are private to their author (evaluator) regardless of manager/admin role
      if (ev.status === 'draft' && !isEvaluator) {
        continue;
      }

      if (!orgScope.isAdmin && isEvaluatee && !isEvaluator) {
        const isV2 = ev.schemaVersion === 2;
        if (isV2 && !canEvaluateeViewEvaluationStatus(ev, visibilityPolicy)) {
          continue;
        }
        if (!isV2 && ev.status !== 'approved') {
          continue;
        }
      }

      sanitized.push(redactEvaluationForActor(ev, actor, visibilityPolicy));
    }

    return NextResponse.json(sanitized);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new evaluation with strict role, ownership, team-scope, and audit enforcement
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

    const {
      task,
      evaluatee,
      evaluationType,
      evaluationPeriod,
      criteria,
      strengths,
      areasForImprovement,
      recommendations,
    } = body || {};

    if (body?.overallScore !== undefined && body?.overallScore !== null) {
      return apiError(422, 'Client-supplied overallScore is prohibited; scores are calculated server-side');
    }

    if (body?.evaluator && String(body.evaluator) !== toIdString(auth.user._id)) {
      return apiError(403, 'Forbidden: cannot spoof evaluator identity');
    }

    if (!evaluatee || !isValidObjectId(String(evaluatee))) {
      return apiError(400, 'Valid evaluatee ID is required');
    }

    if (!['self', 'peer', 'supervisor'].includes(evaluationType)) {
      return apiError(422, 'Invalid evaluationType');
    }

    if (!Array.isArray(criteria) || criteria.length === 0) {
      return apiError(422, 'Evaluation criteria array is required');
    }

    const { criteria: validatedCriteria } = normalizeLegacyCriteria(
      criteria.map((c) => ({
        criterion: c?.criterion,
        weight: c?.weight,
        score: c?.score,
        rank: c?.rank,
      }))
    );

    if (!evaluationPeriod?.startDate || !evaluationPeriod?.endDate) {
      return apiError(422, 'evaluationPeriod startDate and endDate are required');
    }

    await connectDB();

    if (task !== undefined && task !== null) {
      if (!isValidObjectId(String(task))) {
        return apiError(400, 'Invalid task ID');
      }
      const taskExists = await Task.findById(task).select('_id');
      if (!taskExists) {
        return apiError(404, 'Task not found');
      }
    }

    const evaluateeExists = await User.findById(evaluatee).select('_id team department supervisor isActive');
    if (!evaluateeExists || evaluateeExists.isActive === false) {
      return apiError(404, 'Evaluatee not found');
    }

    const actor = auth.user;
    const actorId = toIdString(actor._id);
    const evaluateeId = toIdString(evaluateeExists._id);

    // Role & scope enforcement per evaluation type
    if (evaluationType === 'supervisor') {
      if (actorId === evaluateeId) {
        return apiError(403, 'Cannot create a supervisor evaluation for yourself');
      }
      if (!['admin', 'team-leader'].includes(actor.role)) {
        const delegatedCheck = await checkOrgSnapshotManagementScope(actor, {
          department: evaluateeExists.department,
          team: evaluateeExists.team,
          supervisor: evaluateeExists.supervisor,
        });
        if (!delegatedCheck.ok) {
          return apiError(403, 'Only administrators, team leaders, or delegated unit managers may create supervisor evaluations');
        }
      } else if (actor.role === 'team-leader') {
        const teamScope = assertTeamScope(actor, evaluateeExists.team);
        if (!teamScope.ok) return teamScope.response;
      }
    } else if (evaluationType === 'self') {
      if (actorId !== evaluateeId) {
        return apiError(403, 'Can only evaluate yourself for self-evaluation');
      }
    } else if (evaluationType === 'peer') {
      if (actorId === evaluateeId) {
        return apiError(403, 'Cannot submit a peer evaluation for yourself');
      }
      const actorTeamId = toIdString(actor.team);
      const evaluateeTeamId = toIdString(evaluateeExists.team);
      if (!actorTeamId || !evaluateeTeamId || actorTeamId !== evaluateeTeamId) {
        return apiError(403, 'Can only evaluate peers in the same team');
      }
    }

    if (task) {
      const existingEvaluation = await Evaluation.findOne({
        task,
        evaluator: actor._id,
        evaluationType,
        isActive: true,
      }).select('_id');

      if (existingEvaluation) {
        return apiError(409, 'Evaluation already exists for this task');
      }
    }

    const evaluation = new Evaluation({
      schemaVersion: 1,
      task: task || undefined,
      evaluator: actor._id, // Derived strictly from authenticated session
      evaluatee: evaluateeExists._id,
      evaluationType,
      evaluationPeriod: {
        startDate: new Date(evaluationPeriod.startDate),
        endDate: new Date(evaluationPeriod.endDate),
      },
      criteria: validatedCriteria.map((c, idx) => ({
        ...c,
        comment: criteria[idx]?.comment ? sanitizeString(String(criteria[idx].comment), 500) : undefined,
      })),
      strengths: Array.isArray(strengths) ? strengths : [],
      areasForImprovement: Array.isArray(areasForImprovement) ? areasForImprovement : [],
      recommendations: Array.isArray(recommendations) ? recommendations : [],
    });

    await evaluation.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_DRAFT_CREATED',
      targetEntity: 'Evaluation',
      targetId: evaluation._id,
      summary: `Created ${evaluationType} evaluation record`,
      changes: {
        orgContext: sanitizeAuditContext(
          { department: evaluateeExists.department, team: evaluateeExists.team },
          null
        ),
        after: { evaluationType, schemaVersion: 1, evaluatee: evaluateeExists._id },
      },
      correlationId: getCorrelationId(request),
    });

    const populatedEvaluation = await Evaluation.findById(evaluation._id)
      .populate('task', 'title description category')
      .populate('evaluator', 'firstName lastName email employeeId')
      .populate('evaluatee', 'firstName lastName email employeeId');

    return NextResponse.json(populatedEvaluation, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
