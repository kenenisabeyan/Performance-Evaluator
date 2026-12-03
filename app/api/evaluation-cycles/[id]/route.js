import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import {
  apiError,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid cycle ID');
    }

    await connectDB();

    const cycle = await EvaluationCycle.findById(id).lean();
    if (!cycle || !cycle.isActive) {
      return apiError(404, 'EvaluationCycle not found');
    }

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);

    const assignmentMatch = { cycle: cycle._id, isActive: true };
    if (!orgScope.isAdmin) {
      const orFilters = [{ evaluatee: actor._id }, { 'raters.evaluator': actor._id }];
      if (orgScope.effectiveTeamIds.length > 0) {
        orFilters.push({ 'orgSnapshot.team': { $in: orgScope.effectiveTeamIds } });
      }
      if (orgScope.managedTreeDeptIds.length > 0) {
        orFilters.push({ 'orgSnapshot.department': { $in: orgScope.managedTreeDeptIds } });
      }
      assignmentMatch.$or = orFilters;

      const hasAccess = await EvaluationAssignment.exists(assignmentMatch);
      if (!hasAccess) {
        return apiError(403, 'Forbidden');
      }
    }

    const statusCounts = await EvaluationAssignment.aggregate([
      { $match: assignmentMatch },
      { $group: { _id: '$overallStatus', count: { $sum: 1 } } },
    ]);

    return NextResponse.json({
      cycle,
      completionSummary: statusCounts.reduce((acc, row) => {
        acc[row._id] = row.count;
        return acc;
      }, {}),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid cycle ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    if (!Number.isInteger(body?.lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }

    await connectDB();

    const cycle = await EvaluationCycle.findById(id);
    if (!cycle || !cycle.isActive) {
      return apiError(404, 'EvaluationCycle not found');
    }

    if (['closed', 'archived'].includes(cycle.status)) {
      return apiError(409, `Closed or archived cycle cannot be edited via PATCH`);
    }

    if (cycle.lockVersion !== body.lockVersion) {
      return apiError(409, 'Cycle lockVersion conflict; refresh and retry');
    }

    if (body.enableStudentEvaluation === true) {
      return apiError(
        422,
        'Student evaluation component cannot be enabled until officially authorized (DEC-08)'
      );
    }

    const before = {
      name: cycle.name,
      selfEvalWindow: cycle.selfEvalWindow,
      peerEvalWindow: cycle.peerEvalWindow,
      supervisorEvalWindow: cycle.supervisorEvalWindow,
      reviewWindow: cycle.reviewWindow,
      allowLateWithOverride: cycle.allowLateWithOverride,
    };

    const isLaunched = cycle.status !== 'draft' && cycle.status !== 'scheduled';
    if (isLaunched && (body.templateBindings !== undefined || body.eligibilityRules !== undefined)) {
      return apiError(409, 'Cannot modify eligibilityRules or templateBindings after cycle launch');
    }

    if (body.name !== undefined) cycle.name = sanitizeString(body.name, 200);
    if (body.calendarLabel !== undefined) cycle.calendarLabel = sanitizeString(body.calendarLabel, 100);
    if (body.selfEvalWindow !== undefined) cycle.selfEvalWindow = body.selfEvalWindow;
    if (body.peerEvalWindow !== undefined) cycle.peerEvalWindow = body.peerEvalWindow;
    if (body.supervisorEvalWindow !== undefined) cycle.supervisorEvalWindow = body.supervisorEvalWindow;
    if (body.reviewWindow !== undefined) cycle.reviewWindow = body.reviewWindow;
    if (body.allowLateWithOverride !== undefined) {
      cycle.allowLateWithOverride = Boolean(body.allowLateWithOverride);
    }
    if (!isLaunched) {
      if (body.periodStart !== undefined) cycle.periodStart = new Date(body.periodStart);
      if (body.periodEnd !== undefined) cycle.periodEnd = new Date(body.periodEnd);
      if (body.eligibilityRules !== undefined) cycle.eligibilityRules = body.eligibilityRules;
      if (body.appealConfig !== undefined) cycle.appealConfig = body.appealConfig;
      if (body.requirePerformanceBands !== undefined) {
        cycle.requirePerformanceBands = Boolean(body.requirePerformanceBands);
      }
      if (body.requireMultiStepApproval !== undefined) {
        cycle.requireMultiStepApproval = Boolean(body.requireMultiStepApproval);
      }
      if (body.visibilityPolicy !== undefined) cycle.visibilityPolicy = body.visibilityPolicy;
      if (Array.isArray(body.templateBindings)) {
        for (const b of body.templateBindings) {
          if (!b?.templateId || !isValidObjectId(String(b.templateId))) {
            return apiError(400, 'Invalid templateId in templateBindings');
          }
          const tpl = await EvaluationTemplate.findById(b.templateId).select('status isActive').lean();
          if (!tpl || !tpl.isActive || tpl.status !== 'published') {
            return apiError(422, 'All bound templates must be active and published');
          }
        }
        cycle.templateBindings = body.templateBindings;
      }
    }

    cycle.lockVersion += 1;
    await cycle.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_CONFIG_CHANGED',
      targetEntity: 'EvaluationCycle',
      targetId: cycle._id,
      summary: `Updated EvaluationCycle ${cycle.code} configuration`,
      changes: {
        before,
        after: {
          name: cycle.name,
          selfEvalWindow: cycle.selfEvalWindow,
          peerEvalWindow: cycle.peerEvalWindow,
          supervisorEvalWindow: cycle.supervisorEvalWindow,
          reviewWindow: cycle.reviewWindow,
          allowLateWithOverride: cycle.allowLateWithOverride,
          lockVersion: cycle.lockVersion,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(cycle);
  } catch (error) {
    return handleApiError(error);
  }
}
