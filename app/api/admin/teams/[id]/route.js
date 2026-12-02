import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Team from '@/models/Team';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, assertTeamScope, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid team ID');
    }

    if (auth.user.role === 'team-leader') {
      const scope = assertTeamScope(auth.user, id);
      if (!scope.ok) return scope.response;
    }

    await connectDB();

    const team = await Team.findById(id)
      .populate('department', 'name code unitType')
      .populate('leader', 'firstName lastName email employeeId')
      .populate('members', 'firstName lastName email employeeId position isActive');

    if (!team) {
      return apiError(404, 'Team not found');
    }

    return NextResponse.json({ success: true, team });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid team ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    await connectDB();

    const team = await Team.findById(id);
    if (!team) {
      return apiError(404, 'Team not found');
    }

    const { name, code, description, department, leader, members, isActive } = body || {};
    const targetDeptId = department ? String(department) : toIdString(team.department);

    if (department) {
      if (!isValidObjectId(targetDeptId)) return apiError(400, 'Invalid department ID');
      const deptDoc = await Department.findById(targetDeptId).select('_id isActive');
      if (!deptDoc || !deptDoc.isActive) return apiError(404, 'Department not found or inactive');
    }

    if (code) {
      const upperCode = sanitizeString(code, 20).toUpperCase();
      const conflict = await Team.findOne({ _id: { $ne: id }, code: upperCode }).select('_id');
      if (conflict) return apiError(409, 'Team with this code already exists');
      team.code = upperCode;
    }

    if (leader !== undefined) {
      if (leader === null || leader === '') {
        team.leader = null;
      } else {
        if (!isValidObjectId(String(leader))) return apiError(400, 'Invalid leader ID');
        const leaderDoc = await User.findById(leader).select('_id isActive department');
        if (!leaderDoc || !leaderDoc.isActive) return apiError(404, 'Team leader user not found or inactive');
        if (leaderDoc.department && toIdString(leaderDoc.department) !== targetDeptId) {
          return apiError(422, 'Team leader must belong to the team department');
        }
        team.leader = leader;
      }
    }

    if (members !== undefined) {
      if (!Array.isArray(members)) return apiError(422, 'members must be an array');
      const deduped = [];
      const seen = new Set();
      for (const m of members) {
        const mStr = String(m);
        if (!isValidObjectId(mStr)) return apiError(400, `Invalid member ID: ${mStr}`);
        if (!seen.has(mStr)) {
          seen.add(mStr);
          deduped.push(mStr);
        }
      }
      if (deduped.length > 0) {
        const foundUsers = await User.find({ _id: { $in: deduped }, isActive: true }).select('_id department');
        if (foundUsers.length !== deduped.length) {
          return apiError(422, 'All team members must be existing active users');
        }
        const wrongDept = foundUsers.find((u) => u.department && toIdString(u.department) !== targetDeptId);
        if (wrongDept) {
          return apiError(422, 'Team members cannot belong to a different department');
        }
      }
      team.members = deduped;
    }

    if (name) team.name = sanitizeString(name, 120);
    if (description !== undefined) team.description = sanitizeString(description, 500);
    if (department) team.department = targetDeptId;
    if (typeof isActive === 'boolean') team.isActive = isActive;

    await team.save();

    await recordAudit({
      actor: auth.user,
      action: 'TEAM_UPDATED',
      targetEntity: 'Team',
      targetId: team._id,
      summary: `Updated team ${team.name} (${team.code})`,
      changes: { name: team.name, code: team.code, department: targetDeptId, isActive: team.isActive },
      correlationId: getCorrelationId(request),
    });

    const populated = await Team.findById(team._id)
      .populate('department', 'name code')
      .populate('leader', 'firstName lastName email employeeId')
      .populate('members', 'firstName lastName email employeeId');

    return NextResponse.json({ success: true, team: populated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid team ID');
    }

    await connectDB();

    const team = await Team.findById(id).select('_id name code');
    if (!team) {
      return apiError(404, 'Team not found');
    }

    await Team.findByIdAndUpdate(id, {
      $set: { isActive: false, effectiveTo: new Date() },
    });

    await recordAudit({
      actor: auth.user,
      action: 'TEAM_DEACTIVATED',
      targetEntity: 'Team',
      targetId: team._id,
      summary: `Deactivated team ${team.name} (${team.code})`,
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({ success: true, message: 'Team deactivated successfully' });
  } catch (error) {
    return handleApiError(error);
  }
}
