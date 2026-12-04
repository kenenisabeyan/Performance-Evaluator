import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';

function resolveTemplateForUser(cycle, publishedTemplates, userSnapshot) {
  const bindings = cycle.templateBindings || [];

  // 1. Cycle explicit unit + category binding
  const exactUnitBinding = bindings.find(
    (b) =>
      b.unitId &&
      userSnapshot.department &&
      toIdString(b.unitId) === toIdString(userSnapshot.department) &&
      (!b.employeeCategory || b.employeeCategory === userSnapshot.employeeCategory) &&
      (!b.employmentType || b.employmentType === userSnapshot.employmentType)
  );
  if (exactUnitBinding) {
    return publishedTemplates.find((t) => toIdString(t._id) === toIdString(exactUnitBinding.templateId));
  }

  // 2. Cycle explicit category (+ optional employmentType) binding
  const catBinding = bindings.find(
    (b) =>
      !b.unitId &&
      b.employeeCategory === userSnapshot.employeeCategory &&
      (!b.employmentType || b.employmentType === userSnapshot.employmentType)
  );
  if (catBinding) {
    return publishedTemplates.find((t) => toIdString(t._id) === toIdString(catBinding.templateId));
  }

  // 3. Auto-match published template by (category + employmentType + unitType)
  const fullMatch = publishedTemplates.find(
    (t) =>
      t.applicableCategories?.includes(userSnapshot.employeeCategory) &&
      (t.applicableEmploymentTypes?.length === 0 ||
        t.applicableEmploymentTypes?.includes(userSnapshot.employmentType)) &&
      (t.applicableUnitTypes?.length === 0 ||
        t.applicableUnitTypes?.includes(userSnapshot.unitType))
  );
  if (fullMatch) return fullMatch;

  // 4. Category match fallback
  return publishedTemplates.find((t) =>
    t.applicableCategories?.includes(userSnapshot.employeeCategory)
  );
}

function buildInitialRaters(template, orgSnapshot, evaluateeId, cycle) {
  const raters = [];
  for (const comp of template.components || []) {
    if (comp.enabled === false || comp.evaluationType === 'external_import') continue;
    if (comp.evaluationType === 'self') {
      raters.push({
        componentKey: comp.componentKey,
        evaluator: evaluateeId,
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
  return raters;
}

function buildInitialApprovalSteps(template, orgSnapshot, deptMap) {
  const steps = [];
  for (const stepDef of template.approvalChainTemplate || []) {
    const approverIds = [];
    if (stepDef.approverRule === 'supervisor' && orgSnapshot.supervisor) {
      approverIds.push(orgSnapshot.supervisor);
    } else if (stepDef.approverRule === 'unit_manager' && orgSnapshot.department) {
      const dept = deptMap.get(toIdString(orgSnapshot.department));
      if (dept?.manager) approverIds.push(dept.manager);
    } else if (stepDef.approverRule === 'parent_unit_manager' && orgSnapshot.department) {
      const dept = deptMap.get(toIdString(orgSnapshot.department));
      const parentDept = dept?.parentUnit ? deptMap.get(toIdString(dept.parentUnit)) : null;
      if (parentDept?.manager) approverIds.push(parentDept.manager);
    }

    steps.push({
      stepOrder: stepDef.stepOrder,
      approverRule: stepDef.approverRule,
      assignedApproverIds: approverIds,
      delegatedTo: null,
      actor: null,
      decision: 'pending',
    });
  }
  return steps;
}

export async function POST(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid cycle ID');
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const dryRun = Boolean(body?.dryRun);
    if (!Number.isInteger(body?.lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }

    await connectDB();

    const cycle = await EvaluationCycle.findById(id);
    if (!cycle || !cycle.isActive) {
      return apiError(404, 'EvaluationCycle not found');
    }

    if (!['draft', 'scheduled'].includes(cycle.status)) {
      return apiError(409, `Cycle in status "${cycle.status}" cannot be launched`);
    }

    if (cycle.lockVersion !== body.lockVersion) {
      return apiError(409, 'Cycle lockVersion conflict; refresh and retry');
    }

    // Policy readiness gates (COR-03 / DEC-07 / DEC-08 / DEC-09)
    if (cycle.enableStudentEvaluation) {
      return apiError(422, 'Cannot launch cycle with student evaluation enabled prior to institutional approval');
    }
    if (
      cycle.appealConfig?.enabled &&
      (!cycle.appealConfig.windowDays || !cycle.appealConfig.adjudicatorRule)
    ) {
      return apiError(422, 'Cannot launch cycle with enabled appeals while appealConfig is incomplete');
    }

    const publishedTemplates = await EvaluationTemplate.find({
      status: 'published',
      isActive: true,
    })
      .sort({ templateKey: 1, version: -1 })
      .lean();

    if (publishedTemplates.length === 0) {
      return apiError(422, 'No published EvaluationTemplates are available for cycle launch');
    }

    // Validate explicitly bound templates exist and satisfy enabled cycle policy requirements
    for (const binding of cycle.templateBindings || []) {
      const boundTpl = publishedTemplates.find(
        (t) => toIdString(t._id) === toIdString(binding.templateId)
      );
      if (!boundTpl) {
        return apiError(422, `Bound template ${binding.templateId} is not published or active`);
      }
      if (cycle.requirePerformanceBands && (!boundTpl.performanceBands || boundTpl.performanceBands.length === 0)) {
        return apiError(
          422,
          `Cannot launch cycle requiring performanceBands when bound template "${boundTpl.templateKey}" has unconfigured bands`
        );
      }
      if (
        cycle.requireMultiStepApproval &&
        (!boundTpl.approvalChainTemplate || boundTpl.approvalChainTemplate.length === 0)
      ) {
        return apiError(
          422,
          `Cannot launch cycle requiring multi-step approval when bound template "${boundTpl.templateKey}" has empty approvalChainTemplate`
        );
      }
    }

    // Resolve eligible cohort
    const userQuery = { isActive: true, approvalStatus: 'approved' };
    const rules = cycle.eligibilityRules || {};
    if (Array.isArray(rules.categories) && rules.categories.length > 0) {
      userQuery.employeeCategory = { $in: rules.categories };
    }
    if (Array.isArray(rules.employmentTypes) && rules.employmentTypes.length > 0) {
      userQuery.employmentType = { $in: rules.employmentTypes };
    }
    if (Array.isArray(rules.excludeStatuses) && rules.excludeStatuses.length > 0) {
      userQuery.employmentStatus = { $nin: rules.excludeStatuses };
    }

    const [users, depts, teams, activeAssignments] = await Promise.all([
      User.find(userQuery)
        .select(
          '_id department team supervisor position employeeCategory employmentType academicRank hireDate role'
        )
        .lean(),
      Department.find({ isActive: true }).select('_id name unitType parentUnit ancestors manager').lean(),
      Team.find({ isActive: true }).select('_id name leader department').lean(),
      EmploymentAssignment.find({ isCurrent: true }).lean(),
    ]);

    const deptMap = new Map(depts.map((d) => [d._id.toString(), d]));
    const teamMap = new Map(teams.map((t) => [t._id.toString(), t]));
    const currentAssignByEmp = new Map(activeAssignments.map((a) => [a.employee.toString(), a]));

    const unitScopeIds = Array.isArray(rules.unitIds)
      ? new Set(rules.unitIds.map((u) => u.toString()))
      : null;

    const minTenureDays = rules.minTenureDays ?? null;
    const referenceDate = new Date(cycle.periodStart);

    const assignmentsToCreate = [];
    const unmatchedEmployees = [];
    let skippedCount = 0;

    for (const user of users) {
      const empAssign = currentAssignByEmp.get(user._id.toString());
      const deptId = empAssign?.department || user.department || null;
      const teamId = empAssign?.team || user.team || null;
      const dept = deptId ? deptMap.get(deptId.toString()) : null;
      const team = teamId ? teamMap.get(teamId.toString()) : null;

      if (unitScopeIds && unitScopeIds.size > 0) {
        const userUnits = [deptId?.toString(), ...(dept?.ancestors || []).map((a) => a.toString())].filter(
          Boolean
        );
        if (!userUnits.some((u) => unitScopeIds.has(u))) {
          skippedCount += 1;
          continue;
        }
      }

      if (minTenureDays !== null && user.hireDate) {
        const tenureDays = (referenceDate.getTime() - new Date(user.hireDate).getTime()) / 86400000;
        if (tenureDays < minTenureDays) {
          skippedCount += 1;
          continue;
        }
      }

      const orgSnapshot = {
        department: deptId,
        departmentName: dept?.name || null,
        departmentAncestors: dept?.ancestors || [],
        team: teamId,
        teamName: team?.name || null,
        position: empAssign?.position || user.position || null,
        employeeCategory: empAssign?.employeeCategory || user.employeeCategory || 'other',
        employmentType: empAssign?.employmentType || user.employmentType || 'full_time',
        academicRank: user.academicRank || null,
        supervisor: empAssign?.supervisor || user.supervisor || team?.leader || null,
        assignmentSourceId: empAssign?._id || null,
      };

      const matchedTemplate = resolveTemplateForUser(cycle, publishedTemplates, {
        ...orgSnapshot,
        unitType: dept?.unitType || null,
      });

      if (!matchedTemplate) {
        unmatchedEmployees.push({
          employeeId: user._id,
          employeeCategory: orgSnapshot.employeeCategory,
        });
        continue;
      }

      if (
        cycle.requirePerformanceBands &&
        (!matchedTemplate.performanceBands || matchedTemplate.performanceBands.length === 0)
      ) {
        return apiError(
          422,
          `Matched template "${matchedTemplate.templateKey}" lacks performanceBands required by cycle`
        );
      }
      if (
        cycle.requireMultiStepApproval &&
        (!matchedTemplate.approvalChainTemplate || matchedTemplate.approvalChainTemplate.length === 0)
      ) {
        return apiError(
          422,
          `Matched template "${matchedTemplate.templateKey}" lacks approvalChainTemplate required by cycle`
        );
      }

      const templateSnapshot = {
        ratingScale: matchedTemplate.ratingScale,
        components: matchedTemplate.components,
        performanceBands: matchedTemplate.performanceBands || [],
        missingComponentPolicy: matchedTemplate.missingComponentPolicy,
        approvalChainTemplate: matchedTemplate.approvalChainTemplate || [],
      };

      assignmentsToCreate.push({
        cycle: cycle._id,
        evaluatee: user._id,
        template: matchedTemplate._id,
        templateVersion: matchedTemplate.version,
        orgSnapshot,
        templateSnapshot,
        customGoals: [],
        raters: buildInitialRaters(matchedTemplate, orgSnapshot, user._id, cycle),
        approvalSteps: buildInitialApprovalSteps(matchedTemplate, orgSnapshot, deptMap),
        overallStatus: 'pending',
        lockVersion: 0,
        isActive: true,
      });
    }

    if (dryRun) {
      return NextResponse.json({
        dryRun: true,
        cycleId: cycle._id,
        cycleCode: cycle.code,
        eligibleCount: assignmentsToCreate.length,
        skippedCount,
        unmatchedCount: unmatchedEmployees.length,
        unmatchedEmployees,
        createdCount: 0,
      });
    }

    if (assignmentsToCreate.length === 0) {
      return apiError(422, 'No eligible employees matched published templates for this cycle', {
        unmatchedEmployees,
      });
    }

    const nextLockVersion = cycle.lockVersion + 1;

    const createdCount = await withTransaction(async (session) => {
      const opts = session ? { session, ordered: false } : { ordered: false };
      const inserted = await EvaluationAssignment.insertMany(assignmentsToCreate, opts);

      cycle.status = 'active';
      cycle.launchedBy = auth.user._id;
      cycle.launchedAt = new Date();
      cycle.lockVersion = nextLockVersion;
      await cycle.save(session ? { session } : undefined);

      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_CYCLE_LAUNCHED',
        targetEntity: 'EvaluationCycle',
        targetId: cycle._id,
        summary: `Launched EvaluationCycle ${cycle.code} with ${inserted.length} assignments`,
        changes: {
          after: {
            status: cycle.status,
            enrolledCount: inserted.length,
            unmatchedCount: unmatchedEmployees.length,
          },
        },
        correlationId: getCorrelationId(request),
        session,
      });

      return inserted.length;
    });

    return NextResponse.json({
      dryRun: false,
      cycle,
      createdCount,
      skippedCount,
      unmatchedCount: unmatchedEmployees.length,
      unmatchedEmployees,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
