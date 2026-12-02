import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';

export function toIdString(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  return value.toString();
}

export function apiError(status, error, details) {
  const payload = { error };
  if (details !== undefined) {
    payload.details = details;
  }
  return NextResponse.json(payload, { status });
}

export function handleApiError(err, fallbackMessage = 'Internal server error') {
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
