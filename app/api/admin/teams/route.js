import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Team from '@/models/Team';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { parsePagination } from '@/lib/pagination';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const department = searchParams.get('department');
    const isActive = searchParams.get('isActive');
    const { page, limit, skip } = parsePagination(searchParams, { defaultLimit: 50, maxLimit: 200 });

    const query = {};
    if (isActive === 'true' || isActive === 'false') {
      query.isActive = isActive === 'true';
    } else {
      query.isActive = true;
    }

    if (auth.user.role === 'team-leader') {
      const teamId = toIdString(auth.user.team);
      if (!teamId) {
        return apiError(403, 'Team leader has no assigned team');
      }
      query._id = teamId;
    } else if (department) {
      if (!isValidObjectId(department)) return apiError(400, 'Invalid department ID');
      query.department = department;
    }

    const [teams, total] = await Promise.all([
      Team.find(query)
        .populate('department', 'name code unitType')
        .populate('leader', 'firstName lastName email employeeId')
        .populate('members', 'firstName lastName email employeeId position isActive')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
      Team.countDocuments(query),
    ]);

    return NextResponse.json({
      success: true,
      teams,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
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

    const name = sanitizeString(body?.name, 120);
    const code = sanitizeString(body?.code, 20).toUpperCase();
    const description = sanitizeString(body?.description, 500);
    const department = body?.department;
    const leader = body?.leader || null;
    const members = Array.isArray(body?.members) ? body.members : [];

    if (!name || !code || !department) {
      return apiError(400, 'Team name, code, and department are required');
    }

    if (!isValidObjectId(String(department))) {
      return apiError(400, 'Invalid department ID');
    }

    await connectDB();

    const deptDoc = await Department.findById(department).select('_id isActive');
    if (!deptDoc || !deptDoc.isActive) {
      return apiError(404, 'Department not found or inactive');
    }

    const existingTeam = await Team.findOne({ code }).select('_id');
    if (existingTeam) {
      return apiError(409, 'Team with this code already exists');
    }

    if (leader) {
      if (!isValidObjectId(String(leader))) return apiError(400, 'Invalid leader ID');
      const leaderDoc = await User.findById(leader).select('_id isActive department');
      if (!leaderDoc || !leaderDoc.isActive) {
        return apiError(404, 'Team leader user not found or inactive');
      }
      if (leaderDoc.department && toIdString(leaderDoc.department) !== String(department)) {
        return apiError(422, 'Team leader must belong to the team department');
      }
    }

    const dedupedMembers = [];
    const seenMembers = new Set();
    for (const memberId of members) {
      const mStr = String(memberId);
      if (!isValidObjectId(mStr)) return apiError(400, `Invalid member ID: ${mStr}`);
      if (!seenMembers.has(mStr)) {
        seenMembers.add(mStr);
        dedupedMembers.push(mStr);
      }
    }

    if (dedupedMembers.length > 0) {
      const foundUsers = await User.find({ _id: { $in: dedupedMembers }, isActive: true }).select('_id department');
      if (foundUsers.length !== dedupedMembers.length) {
        return apiError(422, 'All team members must be existing active users');
      }
      const wrongDept = foundUsers.find((u) => u.department && toIdString(u.department) !== String(department));
      if (wrongDept) {
        return apiError(422, 'Team members cannot belong to a different department');
      }
    }

    const newTeam = new Team({
      name,
      code,
      description,
      department,
      leader: leader || undefined,
      members: dedupedMembers,
      isActive: true,
    });

    await newTeam.save();

    if (dedupedMembers.length > 0) {
      await User.updateMany(
        { _id: { $in: dedupedMembers } },
        { $set: { team: newTeam._id, department }, $inc: { tokenVersion: 1 } }
      );
    }

    if (leader && !seenMembers.has(String(leader))) {
      await User.findByIdAndUpdate(
        leader,
        { $set: { team: newTeam._id, department }, $inc: { tokenVersion: 1 } }
      );
    }

    await recordAudit({
      actor: auth.user,
      action: 'TEAM_CREATED',
      targetEntity: 'Team',
      targetId: newTeam._id,
      summary: `Created team ${name} (${code})`,
      changes: { name, code, department: String(department), leader, memberCount: dedupedMembers.length },
      correlationId: getCorrelationId(request),
    });

    const populated = await Team.findById(newTeam._id)
      .populate('department', 'name code')
      .populate('leader', 'firstName lastName email employeeId')
      .populate('members', 'firstName lastName email employeeId');

    return NextResponse.json({ success: true, team: populated }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
