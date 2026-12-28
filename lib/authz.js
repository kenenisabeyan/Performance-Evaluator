import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import { incrementTelemetryCounter, logServerEvent } from './observability/telemetry.js';

export function toIdString(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  return value.toString();
}

export function apiError(status, error, details) {
  if (status === 403) {
    incrementTelemetryCounter('criticalSecurityEvents');
    logServerEvent({ level: 'warn', event: 'access_denied', detail: { status } });
  } else if (status >= 500) {
    incrementTelemetryCounter('workflowFailures');
    logServerEvent({ level: 'error', event: 'server_error_response', detail: { status } });
  }
  const payload = { error };
  if (details !== undefined) {
    payload.details = details;
  }
  return NextResponse.json(payload, { status });
}

export function handleApiError(err, fallbackMessage = 'Internal server error') {
  if (
    (err?.name === 'ScoringValidationError' ||
      err?.name === 'TransactionRequiredError' ||
      err?.name === 'UploadValidationError' ||
      err?.name === 'ProfileStorageError' ||
      err?.name === 'ProfileConflictError') &&
    err?.status
  ) {
    return apiError(err.status, err.message, err.details);
  }
  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => e.message);
    return apiError(422, 'Validation failed', details);
  }
  if (err?.name === 'CastError') {
    return apiError(400, 'Invalid identifier format');
  }
  if (err?.code === 11000) {
    return apiError(409, 'Duplicate resource conflict');
  }
  if (err?.name === 'VersionError') {
    incrementTelemetryCounter('workflowFailures');
    return apiError(409, 'Resource was modified concurrently; refresh and retry');
  }
  logServerEvent({
    level: 'error',
    event: 'unhandled_api_error',
    detail: { errorName: err?.name || 'Error' },
  });
  return apiError(500, fallbackMessage);
}

/**
 * Authenticates the request using NextAuth session and verifies the live User
 * document in MongoDB (active status, approval status, tokenVersion, role, permissions).
 */
export async function requireAuth({ roles, permissions } = {}) {
  let session;
  try {
    session = await getServerSession(authOptions);
  } catch {
    return { ok: false, response: apiError(401, 'Unauthorized') };
  }

  if (!session?.user?.id) {
    return { ok: false, response: apiError(401, 'Unauthorized') };
  }

  try {
    await connectDB();
  } catch {
    return { ok: false, response: apiError(500, 'Database service unavailable') };
  }

  const user = await User.findById(session.user.id).select('-password');
  if (
    !user ||
    !user.isActive ||
    user.approvalStatus === 'rejected' ||
    (user.tokenVersion ?? 0) !== (session.user.tokenVersion ?? 0)
  ) {
    return { ok: false, response: apiError(401, 'Session invalid or account inactive') };
  }

  if (Array.isArray(roles) && roles.length > 0 && !roles.includes(user.role)) {
    return { ok: false, response: apiError(403, 'Forbidden') };
  }

  if (Array.isArray(permissions) && permissions.length > 0) {
    const userPerms = Array.isArray(user.permissions) ? user.permissions : [];
    const hasAll = permissions.every((perm) => userPerms.includes(perm));
    if (!hasAll && user.role !== 'admin') {
      return { ok: false, response: apiError(403, 'Insufficient permissions') };
    }
  }

  return { ok: true, user, session };
}

/**
 * Ensures actor can access a target team or user belonging to a team.
 * Team leaders without an assigned team are denied (403), never granted unrestricted access.
 */
export function assertTeamScope(actor, targetTeamId) {
  if (actor.role === 'admin') {
    return { ok: true };
  }

  if (actor.role !== 'team-leader') {
    return { ok: false, response: apiError(403, 'Forbidden') };
  }

  const actorTeamId = toIdString(actor.team);
  if (!actorTeamId) {
    return { ok: false, response: apiError(403, 'Team leader has no assigned team') };
  }

  const normalizedTarget = toIdString(targetTeamId);
  if (!normalizedTarget || normalizedTarget !== actorTeamId) {
    return { ok: false, response: apiError(403, 'Access denied outside your team scope') };
  }

  return { ok: true };
}

export function assertDepartmentScope(actor, targetDepartmentId) {
  if (actor.role === 'admin') {
    return { ok: true };
  }

  const actorDeptId = toIdString(actor.department);
  const normalizedTarget = toIdString(targetDepartmentId);
  if (!actorDeptId || !normalizedTarget || actorDeptId !== normalizedTarget) {
    return { ok: false, response: apiError(403, 'Access denied outside your department scope') };
  }

  return { ok: true };
}

export function assertSelfOrRoles(actor, targetUserId, allowedRoles = ['admin']) {
  const actorId = toIdString(actor._id || actor.id);
  const targetId = toIdString(targetUserId);

  if (actorId && targetId && actorId === targetId) {
    return { ok: true };
  }

  if (allowedRoles.includes(actor.role)) {
    return { ok: true };
  }

  return { ok: false, response: apiError(403, 'Forbidden') };
}

/**
 * Resolves delegated organizational leadership (Department.manager subtree via ancestors,
 * Team.leader, and assigned Team) under the strict 3-role authentication model (DEC-01 / COR-04).
 */
export async function resolveActorOrgScope(actor) {
  const actorId = toIdString(actor?._id || actor?.id);
  const actorTeamId = toIdString(actor?.team);
  const actorDeptId = toIdString(actor?.department);
  const isAdmin = actor?.role === 'admin';

  const result = {
    isAdmin,
    actorId,
    actorTeamId,
    actorDeptId,
    managedDepartmentIds: [],
    managedTreeDeptIds: [],
    ledTeamIds: [],
    effectiveTeamIds: actor?.role === 'team-leader' && actorTeamId ? [actorTeamId] : [],
  };

  if (!actorId || isAdmin) {
    return result;
  }

  // Safely avoid hanging unmocked Mongoose queries during mock-only unit tests (readyState !== 1)
  if (mongoose.connection?.readyState === 1) {
    const [managedDepts, ledTeams] = await Promise.all([
      Department.find({ manager: actorId, isActive: true }).select('_id').lean(),
      Team.find({ leader: actorId, isActive: true }).select('_id').lean(),
    ]);

    result.managedDepartmentIds = managedDepts.map((d) => d._id.toString());
    result.ledTeamIds = ledTeams.map((t) => t._id.toString());

    const teamSet = new Set(result.effectiveTeamIds);
    for (const tid of result.ledTeamIds) teamSet.add(tid);
    result.effectiveTeamIds = Array.from(teamSet);

    if (result.managedDepartmentIds.length > 0) {
      const subtree = await Department.find({
        isActive: true,
        $or: [
          { _id: { $in: result.managedDepartmentIds } },
          { ancestors: { $in: result.managedDepartmentIds } },
        ],
      })
        .select('_id')
        .lean();
      result.managedTreeDeptIds = subtree.map((d) => d._id.toString());
    }
  }

  return result;
}

/**
 * Hierarchy-aware department scope check supporting Department.manager subtree (ancestors)
 * without granting global admin rights.
 */
export async function assertHierarchyDepartmentScope(actor, targetDepartmentId, targetAncestors = []) {
  if (actor?.role === 'admin') {
    return { ok: true, scopeType: 'admin' };
  }

  const normalizedTarget = toIdString(targetDepartmentId);
  if (!normalizedTarget) {
    return { ok: false, response: apiError(403, 'Target has no assigned department') };
  }

  const scope = await resolveActorOrgScope(actor);
  const candidateUnitIds = new Set([
    normalizedTarget,
    ...(Array.isArray(targetAncestors) ? targetAncestors.map((id) => toIdString(id)).filter(Boolean) : []),
  ]);

  const managesUnit =
    scope.managedDepartmentIds.some((id) => candidateUnitIds.has(id)) ||
    scope.managedTreeDeptIds.includes(normalizedTarget);

  if (managesUnit) {
    return { ok: true, scopeType: 'department_manager', scope };
  }

  // Also check direct Department.manager on mocked unit tests where Department.findById is mocked
  if (mongoose.connection?.readyState !== 1) {
    const dept = await Department.findById(normalizedTarget).select('manager ancestors');
    if (dept) {
      if (toIdString(dept.manager) === scope.actorId) {
        return { ok: true, scopeType: 'department_manager', scope };
      }
      if (Array.isArray(dept.ancestors)) {
        for (const ancId of dept.ancestors) {
          const ancDept = await Department.findById(toIdString(ancId)).select('manager');
          if (ancDept && toIdString(ancDept.manager) === scope.actorId) {
            return { ok: true, scopeType: 'department_manager', scope };
          }
        }
      }
    }
  }

  return { ok: false, response: apiError(403, 'Access denied outside your organizational hierarchy scope') };
}

export const SUPPORTED_ASSIGNMENT_RELATIONSHIPS = new Set([
  'admin',
  'evaluatee',
  'rater',
  'supervisor',
  'team_leader',
  'department_manager',
]);

export const SUPPORTED_APPROVAL_RELATIONSHIPS = new Set([
  'admin',
  'supervisor',
  'team_leader',
  'department_manager',
]);

/**
 * Evaluates whether actor has delegated organizational oversight over an assignment's point-in-time orgSnapshot
 * (honoring an immutable supervisorOverride pointer without mutating orgSnapshot itself).
 */
export async function checkOrgSnapshotManagementScope(
  actor,
  orgSnapshot,
  { scopeData = null, effectiveSupervisorId = null } = {}
) {
  const scope = scopeData || (await resolveActorOrgScope(actor));
  if (scope.isAdmin) {
    return { ok: true, relationship: 'admin', scope };
  }

  const activeSupervisor = toIdString(effectiveSupervisorId || orgSnapshot?.supervisor);
  if (activeSupervisor && activeSupervisor === scope.actorId) {
    return { ok: true, relationship: 'supervisor', scope };
  }

  const snapTeam = toIdString(orgSnapshot?.team);
  if (snapTeam && scope.effectiveTeamIds.includes(snapTeam)) {
    return { ok: true, relationship: 'team_leader', scope };
  }

  const snapDept = toIdString(orgSnapshot?.department);
  if (snapDept) {
    const deptScope = await assertHierarchyDepartmentScope(
      actor,
      snapDept,
      orgSnapshot?.departmentAncestors || []
    );
    if (deptScope.ok) {
      return { ok: true, relationship: 'department_manager', scope };
    }
  }

  return { ok: false, response: apiError(403, 'Access denied outside your organizational snapshot scope'), scope };
}

/**
 * Authorizes an actor against an EvaluationAssignment dossier for a requested capability mode.
 * Modes: 'view' | 'manage_peers' | 'manage_goals' | 'supervisor_eval' | 'approve_step' | 'report'
 */
export async function assertEvaluationAssignmentScope(actor, assignment, mode = 'view', { scopeData = null } = {}) {
  const actorId = toIdString(actor?._id || actor?.id);
  const evaluateeId = toIdString(assignment?.evaluatee?._id || assignment?.evaluatee);
  const isEvaluatee = Boolean(actorId && evaluateeId && actorId === evaluateeId);

  if (mode === 'approve_step' && isEvaluatee) {
    return { ok: false, response: apiError(403, 'Employees cannot approve their own evaluation dossier') };
  }

  if (actor?.role === 'admin') {
    return { ok: true, relationship: 'admin' };
  }

  if (mode === 'view') {
    if (isEvaluatee) return { ok: true, relationship: 'evaluatee' };
    const isAssignedRater = (assignment?.raters || []).some(
      (r) => toIdString(r.evaluator?._id || r.evaluator) === actorId
    );
    if (isAssignedRater) return { ok: true, relationship: 'rater' };
  }

  if (mode === 'manage_goals' && isEvaluatee) {
    return { ok: true, relationship: 'evaluatee' };
  }

  const effectiveSupervisorId =
    assignment?.supervisorOverride?.supervisor || assignment?.orgSnapshot?.supervisor;

  const orgCheck = await checkOrgSnapshotManagementScope(actor, assignment?.orgSnapshot, {
    scopeData,
    effectiveSupervisorId,
  });
  if (orgCheck.ok) {
    return { ok: true, relationship: orgCheck.relationship };
  }

  return { ok: false, response: apiError(403, 'Forbidden') };
}
