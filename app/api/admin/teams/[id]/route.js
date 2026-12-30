import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import Team from '@/models/Team';
import Department from '@/models/Department';
import User from '@/models/User';
import EmploymentAssignment from '@/models/EmploymentAssignment';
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

    const correlationId = getCorrelationId(request);

    const updatedTeam = await withTransaction(async (session) => {
      const opts = session ? { session } : {};
      const team = await Team.findById(id).session(session || null);
      if (!team) {
        return { error: apiError(404, 'Team not found') };
      }

      const { name, code, description, department, leader, members, isActive } = body || {};
      const prevDeptId = toIdString(team.department);
      const prevLeaderId = toIdString(team.leader);
      const targetDeptId = department ? String(department) : prevDeptId;

      if (department) {
        if (!isValidObjectId(targetDeptId)) return { error: apiError(400, 'Invalid department ID') };
        const deptDoc = await Department.findById(targetDeptId).select('_id isActive').session(session || null);
        if (!deptDoc || !deptDoc.isActive) return { error: apiError(404, 'Department not found or inactive') };
      }

      if (code) {
        const upperCode = sanitizeString(code, 20).toUpperCase();
        const conflict = await Team.findOne({ _id: { $ne: id }, code: upperCode }).select('_id').session(session || null);
        if (conflict) return { error: apiError(409, 'Team with this code already exists') };
        team.code = upperCode;
      }

      if (leader !== undefined) {
        if (leader === null || leader === '') {
          team.leader = null;
        } else {
          if (!isValidObjectId(String(leader))) return { error: apiError(400, 'Invalid leader ID') };
          const leaderDoc = await User.findById(leader).select('_id isActive department').session(session || null);
          if (!leaderDoc || !leaderDoc.isActive) return { error: apiError(404, 'Team leader user not found or inactive') };
          if (leaderDoc.department && toIdString(leaderDoc.department) !== targetDeptId) {
            return { error: apiError(422, 'Team leader must belong to the team department') };
          }
          team.leader = leader;
        }
      } else if (prevDeptId !== targetDeptId && prevLeaderId) {
        const currentLeaderDoc = await User.findById(prevLeaderId).select('department').session(session || null);
        if (currentLeaderDoc?.department && toIdString(currentLeaderDoc.department) !== targetDeptId) {
          return { error: apiError(422, 'Existing team leader belongs to a different department') };
        }
      }

      if (prevDeptId !== targetDeptId && members === undefined && Array.isArray(team.members) && team.members.length > 0) {
        const existingMembers = await User.find({ _id: { $in: team.members } })
          .select('_id department')
          .session(session || null);
        const mismatched = existingMembers.find((u) => u.department && toIdString(u.department) !== targetDeptId);
        if (mismatched) {
          return { error: apiError(422, 'Existing team members belong to a different department; reassign members first') };
        }
      }

      const prevMemberIds = new Set((team.members || []).map((m) => m.toString()));
      let nextMemberIds = null;

      if (members !== undefined) {
        if (!Array.isArray(members)) return { error: apiError(422, 'members must be an array') };
        const deduped = [];
        const seen = new Set();
        for (const m of members) {
          const mStr = String(m);
          if (!isValidObjectId(mStr)) return { error: apiError(400, `Invalid member ID: ${mStr}`) };
          if (!seen.has(mStr)) {
            seen.add(mStr);
            deduped.push(mStr);
          }
        }
        if (deduped.length > 0) {
          const foundUsers = await User.find({ _id: { $in: deduped }, isActive: true })
            .select('_id department')
            .session(session || null);
          if (foundUsers.length !== deduped.length) {
            return { error: apiError(422, 'All team members must be existing active users') };
          }
          const wrongDept = foundUsers.find((u) => u.department && toIdString(u.department) !== targetDeptId);
          if (wrongDept) {
            return { error: apiError(422, 'Team members cannot belong to a different department') };
          }
        }
        team.members = deduped;
        nextMemberIds = new Set(deduped);
      }

      if (name) team.name = sanitizeString(name, 120);
      if (description !== undefined) team.description = sanitizeString(description, 500);
      if (department) team.department = targetDeptId;
      if (typeof isActive === 'boolean') team.isActive = isActive;

      await team.save(opts);

      // Sync User.team & EmploymentAssignment history for added/removed members
      if (nextMemberIds) {
        const added = [...nextMemberIds].filter((m) => !prevMemberIds.has(m));
        const removed = [...prevMemberIds].filter((m) => !nextMemberIds.has(m));

        for (const empId of added) {
          const emp = await User.findById(empId).select('-password').session(session || null);
          if (!emp) continue;
          if (toIdString(emp.team) !== id) {
            await EmploymentAssignment.findOneAndUpdate(
              { employee: emp._id, isCurrent: true },
              { $set: { isCurrent: false, endDate: new Date() } },
              { new: true, ...opts }
            );
            await new EmploymentAssignment({
              employee: emp._id,
              department: emp.department || targetDeptId,
              team: team._id,
              position: emp.position || '',
              supervisor: emp.supervisor || null,
              employeeCategory: emp.employeeCategory,
              employmentType: emp.employmentType,
              changeType: 'team_change',
              effectiveDate: new Date(),
              isCurrent: true,
              reason: `Assigned to team ${team.name}`,
              changedBy: auth.user._id,
            }).save(opts);
            emp.team = team._id;
            if (!emp.department) emp.department = targetDeptId;
            emp.tokenVersion = (emp.tokenVersion ?? 0) + 1;
            await emp.save(opts);
          }
        }

        for (const empId of removed) {
          const emp = await User.findById(empId).select('-password').session(session || null);
          if (!emp || toIdString(emp.team) !== id) continue;
          await EmploymentAssignment.findOneAndUpdate(
            { employee: emp._id, isCurrent: true },
            { $set: { isCurrent: false, endDate: new Date() } },
            { new: true, ...opts }
          );
          await new EmploymentAssignment({
            employee: emp._id,
            department: emp.department || targetDeptId,
            team: null,
            position: emp.position || '',
            supervisor: emp.supervisor || null,
            employeeCategory: emp.employeeCategory,
            employmentType: emp.employmentType,
            changeType: 'team_change',
            effectiveDate: new Date(),
            isCurrent: true,
            reason: `Removed from team ${team.name}`,
            changedBy: auth.user._id,
          }).save(opts);
          emp.team = null;
          emp.tokenVersion = (emp.tokenVersion ?? 0) + 1;
          await emp.save(opts);
        }
      }

      if (prevLeaderId && prevLeaderId !== toIdString(team.leader)) {
        const stillMember = (team.members || []).some((m) => String(m) === prevLeaderId);
        if (!stillMember) {
          await User.findOneAndUpdate(
            { _id: prevLeaderId, team: team._id },
            { $set: { team: null }, $inc: { tokenVersion: 1 } },
            opts
          );
        }
      }

      if (team.leader) {
        await User.findByIdAndUpdate(
          team.leader,
          { $set: { team: team._id, department: targetDeptId }, $inc: { tokenVersion: 1 } },
          opts
        );
      }

      await recordAudit({
        actor: auth.user,
        action: 'TEAM_UPDATED',
        targetEntity: 'Team',
        targetId: team._id,
        summary: `Updated team ${team.name} (${team.code})`,
        changes: {
          name: team.name,
          code: team.code,
          department: targetDeptId,
          leader: toIdString(team.leader),
          memberCount: team.members.length,
          isActive: team.isActive,
        },
        correlationId,
        session,
      });

      return { team };
    });

    if (updatedTeam?.error) return updatedTeam.error;

    const populated = await Team.findById(updatedTeam.team._id)
      .populate('department', 'name code')
      .populate('leader', 'firstName lastName email employeeId')
      .populate('members', 'firstName lastName email employeeId position isActive');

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
