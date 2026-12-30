import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import User from '@/models/User';
import {
  apiError,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import {
  buildPaginationMeta,
  parsePaginationParams,
  redactEvaluationForActor,
} from '@/lib/evaluation/privacy';

/**
 * Read-only Legacy Pre-Cycle Archive endpoint (COR-05, COR-14).
 * Explicitly isolates { schemaVersion: { $ne: 2 } } records (missing, null, or 1).
 */
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePaginationParams(searchParams);

    const query = {
      schemaVersion: { $ne: 2 },
      isActive: true,
    };

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);

    if (actor.role === 'employee' && orgScope.managedTreeDeptIds.length === 0 && orgScope.ledTeamIds.length === 0) {
      query.$or = [
        { evaluator: actor._id },
        { evaluatee: actor._id, status: 'approved' },
      ];
    } else if (!orgScope.isAdmin) {
      const orClauses = [
        ...(orgScope.effectiveTeamIds.length > 0 ? [{ team: { $in: orgScope.effectiveTeamIds } }] : []),
        ...(orgScope.managedTreeDeptIds.length > 0
          ? [{ department: { $in: orgScope.managedTreeDeptIds } }]
          : []),
      ];

      if (orClauses.length === 0) {
        return apiError(403, 'No organizational scope assigned');
      }

      const unitUsers = await User.find({ $or: orClauses }).select('_id').lean();
      const memberIds = unitUsers.map((u) => u._id);
      query.evaluatee = { $in: memberIds };
    }

    const [docs, total] = await Promise.all([
      Evaluation.find(query)
        .populate('task', 'title description category')
        .populate('evaluator', 'firstName lastName email employeeId')
        .populate('evaluatee', 'firstName lastName email employeeId')
        .populate('reviewedBy', 'firstName lastName email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Evaluation.countDocuments(query),
    ]);

    const items = docs
      .filter((ev) => {
        const isEvaluator = toIdString(ev.evaluator?._id || ev.evaluator) === orgScope.actorId;
        if (ev.status === 'draft' && !isEvaluator) {
          return false;
        }
        if (orgScope.isAdmin) return true;
        const isEvaluatee = toIdString(ev.evaluatee?._id || ev.evaluatee) === orgScope.actorId;
        if (isEvaluatee && !isEvaluator) {
          return ev.status === 'approved';
        }
        return true;
      })
      .map((ev) => redactEvaluationForActor(ev, actor, { peerAnonymity: 'anonymous' }));

    return NextResponse.json({
      items,
      pagination: buildPaginationMeta(page, limit, total),
      legacyWarning: 'Pre-Phase 04 un-cycled records (read-only archive; excluded from Phase 04 scoring)',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
