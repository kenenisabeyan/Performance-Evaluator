import Evaluation from '@/models/Evaluation';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import Department from '@/models/Department';
import Team from '@/models/Team';
import User from '@/models/User';
import {
  apiError,
  assertHierarchyDepartmentScope,
  assertTeamScope,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import { roundHalfUp } from '@/lib/evaluation/scoringEngine';
import {
  buildPaginationMeta,
  canEvaluateeViewEvaluationStatus,
  redactAssignmentForActor,
  redactEvaluationForActor,
} from '@/lib/evaluation/privacy';
import { isValidObjectId } from '@/lib/validation';

const RELEASED_STATUSES = ['approved', 'finalized', 'appealed', 'appeal_resolved'];
const FINAL_SCORE_STATUSES = ['finalized', 'appealed', 'appeal_resolved'];

function initStatusCounts() {
  return {
    total: 0,
    pending: 0,
    in_progress: 0,
    ready_for_review: 0,
    under_review: 0,
    revision_requested: 0,
    approved: 0,
    finalized: 0,
    appealed: 0,
    appeal_resolved: 0,
    exempt: 0,
    acknowledgedCount: 0,
  };
}

/**
 * Policy-safe Employee Evaluation Summary (v2 cycle records + cross-cycle history + read-only v1 archive).
 * Never exposes drafts, rejected/superseded evaluations, unreleased composite scores,
 * or anonymous peer identities. Distinguishes missing/unreleased scores (null) from 0.
 */
export async function getEmployeeEvaluationSummary({
  actor,
  targetUserId,
  cycleId = null,
} = {}) {
  if (!isValidObjectId(String(targetUserId || ''))) {
    return { ok: false, response: apiError(400, 'Valid target employee ID is required') };
  }
  if (cycleId && !isValidObjectId(String(cycleId))) {
    return { ok: false, response: apiError(400, 'Invalid cycleId filter') };
  }

  const targetUser = await User.findById(targetUserId)
    .select('firstName lastName email employeeId position employeeCategory employmentType department team isActive')
    .populate('department', 'name code ancestors')
    .populate('team', 'name code')
    .lean();

  if (!targetUser) {
    return { ok: false, response: apiError(404, 'Employee not found') };
  }

  const actorId = toIdString(actor._id);
  const targetIdStr = toIdString(targetUser._id);
  const isSelf = actorId === targetIdStr;
  const isAdmin = actor.role === 'admin';

  if (!isAdmin && !isSelf) {
    if (actor.role === 'team-leader') {
      const tScope = assertTeamScope(actor, targetUser.team?._id || targetUser.team);
      if (!tScope.ok) {
        const orgScope = await resolveActorOrgScope(actor);
        const targetTeamId = toIdString(targetUser.team?._id || targetUser.team);
        const inLedTeam = Boolean(targetTeamId && orgScope.effectiveTeamIds.includes(targetTeamId));
        if (!inLedTeam) {
          const dScope = await assertHierarchyDepartmentScope(
            actor,
            targetUser.department?._id || targetUser.department,
            targetUser.department?.ancestors || []
          );
          if (!dScope.ok) return tScope;
        }
      }
    } else {
      const dScope = await assertHierarchyDepartmentScope(
        actor,
        targetUser.department?._id || targetUser.department,
        targetUser.department?.ancestors || []
      );
      if (!dScope.ok) {
        return { ok: false, response: apiError(403, 'Access denied outside your organizational scope') };
      }
    }
  }

  const assignQuery = { evaluatee: targetUser._id, isActive: true };
  if (cycleId) assignQuery.cycle = cycleId;

  const rawAssignments = await EvaluationAssignment.find(assignQuery)
    .populate('cycle', 'code name cycleType periodStart periodEnd status visibilityPolicy appealConfig')
    .populate('template', 'templateKey name version')
    .sort({ createdAt: -1 })
    .lean();

  const evalsQuery = {
    evaluatee: targetUser._id,
    schemaVersion: 2,
    isActive: true,
    superseded: false,
    status: { $nin: ['draft', 'rejected'] },
  };
  if (cycleId) evalsQuery.cycle = cycleId;

  const rawV2Evaluations = await Evaluation.find(evalsQuery)
    .populate('evaluator', 'firstName lastName employeeId')
    .sort({ createdAt: -1 })
    .lean();

  const evalsByAssignment = new Map();
  for (const ev of rawV2Evaluations) {
    const aid = toIdString(ev.evaluationAssignment);
    if (!aid) continue;
    const list = evalsByAssignment.get(aid) || [];
    list.push(ev);
    evalsByAssignment.set(aid, list);
  }

  const cyclesSummary = [];
  const crossCycleTrends = [];

  for (const assign of rawAssignments) {
    const visibilityPolicy = assign.cycle?.visibilityPolicy || {};
    const redactedAssign = redactAssignmentForActor(assign, actor, visibilityPolicy);
    const releaseOn = visibilityPolicy?.releaseDetailsToEvaluateeOn || 'finalized';
    const isReleasedForSelf =
      releaseOn === 'approved'
        ? RELEASED_STATUSES.includes(assign.overallStatus)
        : FINAL_SCORE_STATUSES.includes(assign.overallStatus);

    const canSeeScores = isAdmin || !isSelf || isReleasedForSelf;
    const rawComps = evalsByAssignment.get(toIdString(assign._id)) || [];

    const visibleComponents = [];
    for (const ev of rawComps) {
      if (isSelf && !isAdmin && !canEvaluateeViewEvaluationStatus(ev, visibilityPolicy)) {
        continue;
      }
      visibleComponents.push(redactEvaluationForActor(ev, actor, visibilityPolicy));
    }

    const compositeScore =
      canSeeScores && FINAL_SCORE_STATUSES.includes(assign.overallStatus)
        ? assign.finalScoreSummary?.compositeScore ?? null
        : null;
    const performanceBand =
      canSeeScores && FINAL_SCORE_STATUSES.includes(assign.overallStatus)
        ? assign.finalScoreSummary?.performanceBand ?? null
        : null;

    cyclesSummary.push({
      assignmentId: assign._id,
      cycle: {
        _id: assign.cycle?._id,
        code: assign.cycle?.code,
        name: assign.cycle?.name,
        cycleType: assign.cycle?.cycleType,
        periodStart: assign.cycle?.periodStart,
        periodEnd: assign.cycle?.periodEnd,
        status: assign.cycle?.status,
      },
      template: {
        templateKey: assign.template?.templateKey || null,
        name: assign.template?.name || null,
        version: assign.templateVersion,
        normalizationMode: assign.templateSnapshot?.ratingScale?.normalizationMode || null,
        scaleType: assign.templateSnapshot?.ratingScale?.scaleType || null,
        scaleMin: assign.templateSnapshot?.ratingScale?.min ?? null,
        scaleMax: assign.templateSnapshot?.ratingScale?.max ?? null,
        bandsConfigured: Array.isArray(assign.templateSnapshot?.performanceBands)
          ? assign.templateSnapshot.performanceBands.length > 0
          : false,
      },
      orgSnapshot: assign.orgSnapshot,
      overallStatus: assign.overallStatus,
      acknowledged: Boolean(assign.evaluateeAcknowledgment?.acknowledged),
      acknowledgedAt: assign.evaluateeAcknowledgment?.acknowledgedAt || null,
      compositeScore,
      performanceBand,
      finalScoreSummary: canSeeScores ? redactedAssign.finalScoreSummary : null,
      componentEvaluations: visibleComponents,
      appeal: redactedAssign.appeal || { status: 'none' },
      publicationState: isReleasedForSelf ? 'released' : 'unreleased',
    });

    if (compositeScore !== null) {
      crossCycleTrends.push({
        cycleCode: assign.cycle?.code || 'N/A',
        cycleName: assign.cycle?.name || 'Cycle',
        periodStart: assign.cycle?.periodStart || null,
        periodEnd: assign.cycle?.periodEnd || null,
        templateKey: assign.template?.templateKey || null,
        templateVersion: assign.templateVersion,
        normalizationMode: assign.templateSnapshot?.ratingScale?.normalizationMode || null,
        scaleRange:
          assign.templateSnapshot?.ratingScale?.min !== undefined
            ? `${assign.templateSnapshot.ratingScale.min}-${assign.templateSnapshot.ratingScale.max}`
            : null,
        compositeScore,
        performanceBand,
        departmentName: assign.orgSnapshot?.departmentName || null,
      });
    }
  }

  // Separate read-only v1 legacy archive (never blended into v2 scores)
  const legacyRaw = await Evaluation.find({
    evaluatee: targetUser._id,
    schemaVersion: { $ne: 2 },
    isActive: true,
    status: isAdmin ? { $nin: ['draft', 'rejected'] } : 'approved',
  })
    .populate('evaluator', 'firstName lastName')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const legacyArchive = legacyRaw.map((ev) =>
    redactEvaluationForActor(ev, actor, { peerAnonymity: 'anonymous' })
  );

  return {
    ok: true,
    data: {
      employee: {
        _id: targetUser._id,
        firstName: targetUser.firstName,
        lastName: targetUser.lastName,
        employeeId: targetUser.employeeId,
        position: targetUser.position,
        employeeCategory: targetUser.employeeCategory,
        department: targetUser.department?.name || null,
        team: targetUser.team?.name || null,
      },
      cycles: cyclesSummary,
      crossCycleTrends,
      legacyV1Archive: {
        count: legacyArchive.length,
        note: 'Legacy Phase 01–03 records preserved separately under schemaVersion != 2 and never blended into v2 scores.',
        items: legacyArchive,
      },
    },
  };
}

/**
 * Policy-safe Organizational Analytics Summary (REP-02, REP-03, REP-05, REQ-17).
 * Aggregates strictly over frozen EvaluationAssignment.orgSnapshot and honors
 * statistical anonymity cutoffs without inventing weights, thresholds, or zeroes.
 */
export async function getOrgAnalyticsSummary({
  actor,
  cycleId = null,
  departmentId = null,
  teamId = null,
  page = 1,
  limit = 20,
} = {}) {
  if (cycleId && !isValidObjectId(String(cycleId))) {
    return { ok: false, response: apiError(400, 'Invalid cycleId') };
  }
  if (departmentId && !isValidObjectId(String(departmentId))) {
    return { ok: false, response: apiError(400, 'Invalid departmentId') };
  }
  if (teamId && !isValidObjectId(String(teamId))) {
    return { ok: false, response: apiError(400, 'Invalid teamId') };
  }

  const orgScope = await resolveActorOrgScope(actor);
  const isAdmin = orgScope.isAdmin;
  const hasOrgOversight =
    isAdmin ||
    actor.role === 'team-leader' ||
    orgScope.managedTreeDeptIds.length > 0 ||
    orgScope.ledTeamIds.length > 0;

  if (!hasOrgOversight) {
    return {
      ok: false,
      response: apiError(403, 'Organizational analytics require administrator or unit leadership scope'),
    };
  }

  if (actor.role === 'team-leader' && !isAdmin && orgScope.effectiveTeamIds.length === 0 && orgScope.managedTreeDeptIds.length === 0) {
    return { ok: false, response: apiError(403, 'Team leader has no assigned team scope') };
  }

  if (departmentId && !isAdmin) {
    const deptOk = await assertHierarchyDepartmentScope(actor, departmentId);
    if (!deptOk.ok) return deptOk;
  }
  if (teamId && !isAdmin) {
    const teamDoc = await Team.findById(teamId).select('department').lean();
    if (!teamDoc) return { ok: false, response: apiError(404, 'Team not found') };
    const isTeamMatch = orgScope.effectiveTeamIds.includes(toIdString(teamId));
    if (!isTeamMatch) {
      const deptOk = await assertHierarchyDepartmentScope(actor, teamDoc.department);
      if (!deptOk.ok) {
        return { ok: false, response: apiError(403, 'Access denied outside your team/department scope') };
      }
    }
  }

  const query = { isActive: true };
  if (cycleId) query.cycle = cycleId;
  if (departmentId) {
    query.$or = [
      { 'orgSnapshot.department': departmentId },
      { 'orgSnapshot.departmentAncestors': departmentId },
    ];
  }
  if (teamId) {
    query['orgSnapshot.team'] = teamId;
  }

  if (!isAdmin) {
    const scopeFilters = [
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

  const [cycleDoc, assignments, activeDeptsCount, activeUsersCount] = await Promise.all([
    cycleId ? EvaluationCycle.findById(cycleId).lean() : null,
    EvaluationAssignment.find(query)
      .populate('cycle', 'code name status periodStart periodEnd visibilityPolicy')
      .populate('evaluatee', 'firstName lastName employeeId employeeCategory')
      .populate('template', 'templateKey name')
      .sort({ createdAt: -1 })
      .lean(),
    Department.countDocuments({ isActive: true }),
    User.countDocuments({ isActive: true }),
  ]);

  if (cycleId && !cycleDoc) {
    return { ok: false, response: apiError(404, 'EvaluationCycle not found') };
  }

  // Statistical threshold comes strictly from cycle visibilityPolicy if configured (never invented!)
  const minGroupSizeForStats =
    Number.isInteger(cycleDoc?.visibilityPolicy?.minGroupSizeForStats) &&
    cycleDoc.visibilityPolicy.minGroupSizeForStats > 0
      ? cycleDoc.visibilityPolicy.minGroupSizeForStats
      : null;

  const completion = initStatusCounts();
  const unitBuckets = new Map();
  const workflowRows = [];

  for (const a of assignments) {
    completion.total += 1;
    if (completion[a.overallStatus] !== undefined) {
      completion[a.overallStatus] += 1;
    }
    if (a.evaluateeAcknowledgment?.acknowledged) {
      completion.acknowledgedCount += 1;
    }

    const deptKey = toIdString(a.orgSnapshot?.department) || 'unassigned';
    const deptName = a.orgSnapshot?.departmentName || 'Unassigned Unit';
    if (!unitBuckets.has(deptKey)) {
      unitBuckets.set(deptKey, {
        departmentId: deptKey === 'unassigned' ? null : deptKey,
        departmentName: deptName,
        completion: initStatusCounts(),
        finalizedScores: [],
      });
    }
    const bucket = unitBuckets.get(deptKey);
    bucket.completion.total += 1;
    if (bucket.completion[a.overallStatus] !== undefined) {
      bucket.completion[a.overallStatus] += 1;
    }
    if (a.evaluateeAcknowledgment?.acknowledged) {
      bucket.completion.acknowledgedCount += 1;
    }

    const isFinalized = FINAL_SCORE_STATUSES.includes(a.overallStatus);
    const compScore = isFinalized ? a.finalScoreSummary?.compositeScore ?? null : null;
    if (compScore !== null) {
      bucket.finalizedScores.push(compScore);
    }

    const redacted = redactAssignmentForActor(a, actor, a.cycle?.visibilityPolicy || {});
    workflowRows.push({
      assignmentId: a._id,
      cycleCode: a.cycle?.code || null,
      cycleName: a.cycle?.name || null,
      employeeName: a.evaluatee
        ? `${a.evaluatee.firstName || ''} ${a.evaluatee.lastName || ''}`.trim()
        : 'Employee',
      employeeId: a.evaluatee?.employeeId || null,
      departmentName: a.orgSnapshot?.departmentName || null,
      teamName: a.orgSnapshot?.teamName || null,
      employeeCategory: a.orgSnapshot?.employeeCategory || null,
      templateKey: a.template?.templateKey || null,
      overallStatus: a.overallStatus,
      acknowledged: Boolean(a.evaluateeAcknowledgment?.acknowledged),
      compositeScore: compScore,
      performanceBand: isFinalized ? redacted.finalScoreSummary?.performanceBand ?? null : null,
      appealStatus: redacted.appeal?.status || 'none',
      calculatedAt: isFinalized ? redacted.finalScoreSummary?.calculatedAt || null : null,
    });
  }

  const unitSummaries = Array.from(unitBuckets.values()).map((b) => {
    const finalizedCount = b.finalizedScores.length;
    let avgCompositeScore = null;
    let statisticalStatus = 'no_finalized_records';

    if (finalizedCount > 0) {
      if (minGroupSizeForStats === null) {
        // Policy rule REQ-17 unconfigured -> keep unit statistical aggregates unavailable cleanly
        statisticalStatus = 'policy_unconfigured_REQ_17';
      } else if (finalizedCount < minGroupSizeForStats) {
        statisticalStatus = 'suppressed_below_threshold';
      } else {
        const sum = b.finalizedScores.reduce((acc, s) => acc + s, 0);
        avgCompositeScore = roundHalfUp(sum / finalizedCount, 2);
        statisticalStatus = 'available';
      }
    }

    return {
      departmentId: b.departmentId,
      departmentName: b.departmentName,
      completion: b.completion,
      finalizedCount,
      avgCompositeScore,
      statisticalStatus,
    };
  });

  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const startIdx = (safePage - 1) * safeLimit;
  const pagedRows = workflowRows.slice(startIdx, startIdx + safeLimit);

  return {
    ok: true,
    data: {
      scope: {
        role: actor.role,
        isAdmin,
        cycleId: cycleId || null,
        departmentId: departmentId || null,
        teamId: teamId || null,
      },
      policyDisclosures: {
        minGroupSizeForStats,
        statisticalNote:
          minGroupSizeForStats === null
            ? 'Group statistical score averages remain withheld (`null`) until ASTU HR & QA confirm REQ-17 minimum anonymity threshold.'
            : `Groups with fewer than ${minGroupSizeForStats} finalized evaluations are suppressed for anonymity (REP-05).`,
        bandsNote:
          'Performance bands render `null` unless institutional performanceBands are configured and approved (DEC-07 / REQ-04).',
      },
      systemOverview: isAdmin ? { activeDepartments: activeDeptsCount, activeUsers: activeUsersCount } : null,
      completionSummary: completion,
      unitSummaries,
      assignments: pagedRows,
      allRowsForExport: workflowRows,
      pagination: buildPaginationMeta(safePage, safeLimit, workflowRows.length),
    },
  };
}
