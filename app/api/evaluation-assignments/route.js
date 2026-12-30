import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import {
  apiError,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
import {
  buildPaginationMeta,
  parsePaginationParams,
  redactAssignmentForActor,
} from '@/lib/evaluation/privacy';

const VALID_OVERALL_STATUSES = [
  'pending',
  'in_progress',
  'ready_for_review',
  'under_review',
  'revision_requested',
  'approved',
  'finalized',
  'appealed',
  'appeal_resolved',
  'exempt',
];

export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePaginationParams(searchParams);
    const cycleId = searchParams.get('cycleId');
    const status = searchParams.get('status');
    const departmentId = searchParams.get('departmentId');
    const teamId = searchParams.get('teamId');
    const evaluateeId = searchParams.get('evaluateeId');

    const query = { isActive: true };

    if (cycleId) {
      if (!isValidObjectId(cycleId)) return apiError(400, 'Invalid cycleId');
      query.cycle = cycleId;
    }
    if (status) {
      if (!VALID_OVERALL_STATUSES.includes(status)) {
        return apiError(400, 'Invalid assignment overallStatus filter');
      }
      query.overallStatus = status;
    }
    if (departmentId) {
      if (!isValidObjectId(departmentId)) return apiError(400, 'Invalid departmentId');
      query.$or = [
        { 'orgSnapshot.department': departmentId },
        { 'orgSnapshot.departmentAncestors': departmentId },
      ];
    }
    if (teamId) {
      if (!isValidObjectId(teamId)) return apiError(400, 'Invalid teamId');
      query['orgSnapshot.team'] = teamId;
    }
    if (evaluateeId) {
      if (!isValidObjectId(evaluateeId)) return apiError(400, 'Invalid evaluateeId');
      query.evaluatee = evaluateeId;
    }

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);

    if (!orgScope.isAdmin) {
      const scopeFilters = [
        { evaluatee: actor._id },
        { 'raters.evaluator': actor._id },
        { 'supervisorOverride.supervisor': actor._id },
        {
          'orgSnapshot.supervisor': actor._id,
          $or: [
            { supervisorOverride: { $exists: false } },
            { supervisorOverride: null },
            { 'supervisorOverride.supervisor': null },
          ],
        },
      ];
      if (orgScope.effectiveTeamIds.length > 0) {
        scopeFilters.push({ 'orgSnapshot.team': { $in: orgScope.effectiveTeamIds } });
      }
      if (orgScope.managedTreeDeptIds.length > 0) {
        scopeFilters.push({ 'orgSnapshot.department': { $in: orgScope.managedTreeDeptIds } });
      }

      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: scopeFilters }];
        delete query.$or;
      } else {
        query.$or = scopeFilters;
      }
    }

    const [docs, total] = await Promise.all([
      EvaluationAssignment.find(query)
        .populate('cycle', 'code name status visibilityPolicy')
        .populate('evaluatee', 'firstName lastName email employeeId position')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      EvaluationAssignment.countDocuments(query),
    ]);

    const items = docs.map((doc) =>
      redactAssignmentForActor(doc, actor, doc.cycle?.visibilityPolicy || {})
    );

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

    const { cycleId, evaluateeId, templateId } = body || {};
    if (
      !isValidObjectId(String(cycleId || '')) ||
      !isValidObjectId(String(evaluateeId || '')) ||
      !isValidObjectId(String(templateId || ''))
    ) {
      return apiError(400, 'Valid cycleId, evaluateeId, and templateId are required');
    }

    await connectDB();

    const [cycle, evaluatee, template] = await Promise.all([
      EvaluationCycle.findById(cycleId),
      User.findById(evaluateeId).lean(),
      EvaluationTemplate.findById(templateId).lean(),
    ]);

    if (!cycle || !cycle.isActive) return apiError(404, 'EvaluationCycle not found');
    if (['review_locked', 'closed', 'archived'].includes(cycle.status)) {
      return apiError(409, `Cannot enroll employees when cycle status is "${cycle.status}"`);
    }
    if (!evaluatee || !evaluatee.isActive || evaluatee.approvalStatus !== 'approved') {
      return apiError(404, 'Eligible active approved evaluatee not found');
    }
    if (!template || !template.isActive || template.status !== 'published') {
      return apiError(422, 'Template must be active and published');
    }

    if (
      cycle.requirePerformanceBands &&
      (!template.performanceBands || template.performanceBands.length === 0)
    ) {
      return apiError(422, 'Cycle requires performanceBands configured on template');
    }
    if (
      cycle.requireMultiStepApproval &&
      (!template.approvalChainTemplate || template.approvalChainTemplate.length === 0)
    ) {
      return apiError(422, 'Cycle requires approvalChainTemplate configured on template');
    }

    const existing = await EvaluationAssignment.findOne({
      cycle: cycle._id,
      evaluatee: evaluatee._id,
      isActive: true,
    })
      .select('_id')
      .lean();
    if (existing) {
      return apiError(409, 'EvaluationAssignment already exists for this evaluatee in this cycle');
    }

    const [empAssign, dept, team] = await Promise.all([
      EmploymentAssignment.findOne({ employee: evaluatee._id, isCurrent: true }).lean(),
      evaluatee.department
        ? Department.findById(evaluatee.department).select('name ancestors manager parentUnit').lean()
        : null,
      evaluatee.team ? Team.findById(evaluatee.team).select('name leader').lean() : null,
    ]);

    const deptId = empAssign?.department || evaluatee.department || null;
    const effectiveDept =
      deptId && toIdString(deptId) !== toIdString(dept?._id)
        ? await Department.findById(deptId).select('name ancestors manager parentUnit').lean()
        : dept;

    const teamId = empAssign?.team || evaluatee.team || null;
    const effectiveTeam =
      teamId && toIdString(teamId) !== toIdString(team?._id)
        ? await Team.findById(teamId).select('name leader').lean()
        : team;

    const orgSnapshot = {
      department: deptId,
      departmentName: effectiveDept?.name || null,
      departmentAncestors: effectiveDept?.ancestors || [],
      team: teamId,
      teamName: effectiveTeam?.name || null,
      position: empAssign?.position || evaluatee.position || null,
      employeeCategory: empAssign?.employeeCategory || evaluatee.employeeCategory || 'other',
      employmentType: empAssign?.employmentType || evaluatee.employmentType || 'full_time',
      academicRank: evaluatee.academicRank || null,
      supervisor: empAssign?.supervisor || evaluatee.supervisor || effectiveTeam?.leader || null,
      assignmentSourceId: empAssign?._id || null,
    };

    const raters = [];
    for (const comp of template.components || []) {
      if (comp.enabled === false || comp.evaluationType === 'external_import') continue;
      if (comp.evaluationType === 'self') {
        raters.push({
          componentKey: comp.componentKey,
          evaluator: evaluatee._id,
          evaluationType: 'self',
          status: 'pending',
          dueAt: cycle.selfEvalWindow?.closeAt || cycle.periodEnd,
        });
      } else if (comp.evaluationType === 'supervisor' && orgSnapshot.supervisor) {
        raters.push({
          componentKey: comp.componentKey,
          evaluator: orgSnapshot.supervisor,
          evaluationType: 'supervisor',
          status: 'pending',
          dueAt: cycle.supervisorEvalWindow?.closeAt || cycle.periodEnd,
        });
      }
    }

    const parentDept = effectiveDept?.parentUnit
      ? await Department.findById(effectiveDept.parentUnit).select('manager').lean()
      : null;

    const approvalSteps = (template.approvalChainTemplate || []).map((stepDef) => {
      const approverIds = [];
      if (stepDef.approverRule === 'supervisor' && orgSnapshot.supervisor) {
        approverIds.push(orgSnapshot.supervisor);
      } else if (stepDef.approverRule === 'unit_manager' && effectiveDept?.manager) {
        approverIds.push(effectiveDept.manager);
      } else if (stepDef.approverRule === 'parent_unit_manager' && parentDept?.manager) {
        approverIds.push(parentDept.manager);
      }
      return {
        stepOrder: stepDef.stepOrder,
        approverRule: stepDef.approverRule,
        assignedApproverIds: approverIds,
        delegatedTo: null,
        actor: null,
        decision: 'pending',
      };
    });

    const assignment = new EvaluationAssignment({
      cycle: cycle._id,
      evaluatee: evaluatee._id,
      template: template._id,
      templateVersion: template.version,
      orgSnapshot,
      templateSnapshot: {
        ratingScale: template.ratingScale,
        components: template.components,
        performanceBands: template.performanceBands || [],
        missingComponentPolicy: template.missingComponentPolicy,
        approvalChainTemplate: template.approvalChainTemplate || [],
      },
      raters,
      approvalSteps,
      overallStatus: 'pending',
    });

    await assignment.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_PEER_ASSIGNED',
      targetEntity: 'EvaluationAssignment',
      targetId: assignment._id,
      summary: `Enrolled employee ${evaluatee.employeeId || evaluatee._id} in cycle ${cycle.code}`,
      changes: {
        after: {
          cycle: cycle._id,
          template: template._id,
          templateVersion: template.version,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(assignment, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
