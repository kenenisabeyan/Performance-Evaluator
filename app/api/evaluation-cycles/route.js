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
import {
  buildPaginationMeta,
  parsePaginationParams,
} from '@/lib/evaluation/privacy';

export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePaginationParams(searchParams);
    const status = searchParams.get('status');
    const cycleType = searchParams.get('cycleType');

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);

    const query = { isActive: true };
    if (status) {
      if (!['draft', 'scheduled', 'active', 'review_locked', 'closed', 'archived'].includes(status)) {
        return apiError(400, 'Invalid cycle status filter');
      }
      query.status = status;
    }
    if (cycleType) {
      if (!['annual', 'biannual', 'semester', 'quarterly', 'probation', 'custom'].includes(cycleType)) {
        return apiError(400, 'Invalid cycleType filter');
      }
      query.cycleType = cycleType;
    }

    // Non-admins only see cycles relevant to their enrollment or unit supervision
    if (!orgScope.isAdmin) {
      const assignFilter = [];
      assignFilter.push({ evaluatee: actor._id });
      assignFilter.push({ 'raters.evaluator': actor._id });
      if (orgScope.effectiveTeamIds.length > 0) {
        assignFilter.push({ 'orgSnapshot.team': { $in: orgScope.effectiveTeamIds } });
      }
      if (orgScope.managedTreeDeptIds.length > 0) {
        assignFilter.push({ 'orgSnapshot.department': { $in: orgScope.managedTreeDeptIds } });
      }
      const cycleIds = await EvaluationAssignment.distinct('cycle', {
        isActive: true,
        $or: assignFilter,
      });
      query._id = { $in: cycleIds };
      if (!status) {
        query.status = { $in: ['active', 'review_locked', 'closed'] };
      }
    }

    const [items, total] = await Promise.all([
      EvaluationCycle.find(query)
        .sort({ periodStart: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      EvaluationCycle.countDocuments(query),
    ]);

    return NextResponse.json({
      items,
      pagination: buildPaginationMeta(page, limit, total),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const {
      code,
      name,
      cycleType,
      calendarLabel,
      periodStart,
      periodEnd,
      selfEvalWindow,
      peerEvalWindow,
      supervisorEvalWindow,
      reviewWindow,
      appealConfig,
      requirePerformanceBands = false,
      enableStudentEvaluation = false,
      requireMultiStepApproval = false,
      allowLateWithOverride = false,
      eligibilityRules = {},
      templateBindings = [],
      visibilityPolicy = {},
    } = body || {};

    const cleanCode = sanitizeString(code, 60).toUpperCase();
    const cleanName = sanitizeString(name, 200);
    if (!cleanCode || !cleanName || !cycleType || !periodStart || !periodEnd) {
      return apiError(400, 'code, name, cycleType, periodStart, and periodEnd are required');
    }

    if (!['annual', 'biannual', 'semester', 'quarterly', 'probation', 'custom'].includes(cycleType)) {
      return apiError(422, 'Invalid cycleType');
    }

    const startDate = new Date(periodStart);
    const endDate = new Date(periodEnd);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
      return apiError(422, 'Valid periodStart and periodEnd (periodEnd >= periodStart) are required');
    }

    if (enableStudentEvaluation === true) {
      return apiError(
        422,
        'Student evaluation component cannot be enabled until officially authorized (DEC-08)'
      );
    }

    await connectDB();

    if (Array.isArray(templateBindings) && templateBindings.length > 0) {
      for (const b of templateBindings) {
        if (!b?.templateId || !isValidObjectId(String(b.templateId))) {
          return apiError(400, 'Each templateBinding requires a valid templateId');
        }
        const tpl = await EvaluationTemplate.findById(b.templateId).select('status version isActive').lean();
        if (!tpl || !tpl.isActive) {
          return apiError(404, `Bound template ${b.templateId} not found`);
        }
        if (tpl.status !== 'published') {
          return apiError(422, `Bound template ${b.templateId} must be published before binding`);
        }
        if (b.templateVersion && Number(b.templateVersion) !== tpl.version) {
          return apiError(422, `Bound templateVersion mismatches published template version ${tpl.version}`);
        }
      }
    }

    const cycle = new EvaluationCycle({
      code: cleanCode,
      name: cleanName,
      cycleType,
      calendarLabel: sanitizeString(calendarLabel || '', 100),
      periodStart: new Date(periodStart),
      periodEnd: new Date(periodEnd),
      selfEvalWindow,
      peerEvalWindow,
      supervisorEvalWindow,
      reviewWindow,
      appealConfig: {
        enabled: Boolean(appealConfig?.enabled),
        windowDays: appealConfig?.windowDays ?? null,
        adjudicatorRule: appealConfig?.adjudicatorRule ?? null,
      },
      requirePerformanceBands: Boolean(requirePerformanceBands),
      enableStudentEvaluation: false,
      requireMultiStepApproval: Boolean(requireMultiStepApproval),
      allowLateWithOverride: Boolean(allowLateWithOverride),
      eligibilityRules: {
        categories: Array.isArray(eligibilityRules.categories) ? eligibilityRules.categories : [],
        employmentTypes: Array.isArray(eligibilityRules.employmentTypes)
          ? eligibilityRules.employmentTypes
          : [],
        unitIds: Array.isArray(eligibilityRules.unitIds) ? eligibilityRules.unitIds : [],
        minTenureDays: eligibilityRules.minTenureDays ?? null,
        excludeStatuses: Array.isArray(eligibilityRules.excludeStatuses)
          ? eligibilityRules.excludeStatuses
          : ['terminated', 'retired', 'inactive', 'suspended'],
      },
      templateBindings: Array.isArray(templateBindings) ? templateBindings : [],
      visibilityPolicy: {
        peerAnonymity: visibilityPolicy.peerAnonymity || 'anonymous',
        minPeersForAggregate: visibilityPolicy.minPeersForAggregate ?? null,
        blindSupervisorUntilSelfSubmitted:
          visibilityPolicy.blindSupervisorUntilSelfSubmitted !== undefined
            ? Boolean(visibilityPolicy.blindSupervisorUntilSelfSubmitted)
            : true,
        releaseDetailsToEvaluateeOn: visibilityPolicy.releaseDetailsToEvaluateeOn || 'finalized',
        minGroupSizeForStats: visibilityPolicy.minGroupSizeForStats ?? null,
      },
      status: 'draft',
      createdBy: auth.user._id,
    });

    await cycle.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_CYCLE_CREATED',
      targetEntity: 'EvaluationCycle',
      targetId: cycle._id,
      summary: `Created EvaluationCycle ${cycle.code} (${cycle.cycleType})`,
      changes: {
        after: {
          code: cycle.code,
          cycleType: cycle.cycleType,
          periodStart: cycle.periodStart,
          periodEnd: cycle.periodEnd,
          status: cycle.status,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(cycle, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
