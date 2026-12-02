import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { toIdString } from '@/lib/authz';

/**
 * Idempotent, non-destructive Phase 02 data migration.
 * - Defaults to dryRun=true (no writes).
 * - Never deletes users, drops collections, or alters password hashes.
 * - Reports orphaned references cleanly instead of silently discarding data.
 */
export async function runPhase02Migration({ dryRun = true } = {}) {
  const report = {
    dryRun,
    departmentsChecked: 0,
    departmentsUpdated: 0,
    teamsChecked: 0,
    teamsUpdated: 0,
    usersChecked: 0,
    usersUpdated: 0,
    assignmentsCreated: 0,
    issues: [],
  };

  const departments = await Department.find({});
  const deptIds = new Set(departments.map((d) => d._id.toString()));
  report.departmentsChecked = departments.length;

  for (const dept of departments) {
    let dirty = false;
    if (!dept.unitType) {
      dept.unitType = 'department';
      dirty = true;
    }
    if (dept.parentUnit === undefined) {
      dept.parentUnit = null;
      dirty = true;
    }
    if (!Array.isArray(dept.ancestors)) {
      dept.ancestors = [];
      dirty = true;
    }
    if (dirty) {
      report.departmentsUpdated += 1;
      if (!dryRun) {
        await dept.save();
      }
    }
  }

  const teams = await Team.find({});
  const teamMap = new Map(teams.map((t) => [t._id.toString(), t]));
  report.teamsChecked = teams.length;

  for (const team of teams) {
    const deptId = toIdString(team.department);
    if (!deptId || !deptIds.has(deptId)) {
      report.issues.push({
        entity: 'Team',
        id: team._id.toString(),
        reason: `Team ${team.code} references missing Department ${deptId}`,
      });
    }
  }

  const users = await User.find({}).select('-password');
  report.usersChecked = users.length;

  for (const user of users) {
    const deptId = toIdString(user.department);
    const teamId = toIdString(user.team);

    if (deptId && !deptIds.has(deptId)) {
      report.issues.push({
        entity: 'User',
        id: user._id.toString(),
        reason: `User ${user.employeeId || user._id} references missing Department ${deptId}`,
      });
    }
    if (teamId && !teamMap.has(teamId)) {
      report.issues.push({
        entity: 'User',
        id: user._id.toString(),
        reason: `User ${user.employeeId || user._id} references missing Team ${teamId}`,
      });
    }

    const userUpdates = {};
    if (!user.employmentStatus) {
      userUpdates.employmentStatus = user.isActive ? 'active' : 'inactive';
    }
    if (!user.approvalStatus) {
      userUpdates.approvalStatus = user.isActive ? 'approved' : 'pending';
    }
    if (user.tokenVersion === undefined || user.tokenVersion === null) {
      userUpdates.tokenVersion = 0;
    }

    if (Object.keys(userUpdates).length > 0) {
      report.usersUpdated += 1;
      if (!dryRun) {
        await User.updateOne({ _id: user._id }, { $set: userUpdates });
      }
    }

    // Sync Department.employees and Team.members idempotently
    if (deptId && deptIds.has(deptId) && !dryRun) {
      await Department.updateOne({ _id: deptId }, { $addToSet: { employees: user._id } });
    }
    if (teamId && teamMap.has(teamId) && !dryRun) {
      await Team.updateOne({ _id: teamId }, { $addToSet: { members: user._id } });
    }

    // Backfill initial EmploymentAssignment only when user has a valid department and no current assignment
    if (deptId && deptIds.has(deptId)) {
      const existingCurrent = await EmploymentAssignment.findOne({
        employee: user._id,
        isCurrent: true,
      }).select('_id');

      if (!existingCurrent) {
        report.assignmentsCreated += 1;
        if (!dryRun) {
          await EmploymentAssignment.create({
            employee: user._id,
            department: deptId,
            team: teamId && teamMap.has(teamId) ? teamId : null,
            position: user.position || '',
            supervisor: user.supervisor || null,
            employeeCategory: user.employeeCategory,
            employmentType: user.employmentType,
            changeType: 'initial',
            effectiveDate: user.hireDate || user.createdAt || new Date(),
            endDate: null,
            isCurrent: true,
            reason: 'Phase 02 initial assignment backfill',
          });
        }
      }
    }
  }

  // Deduplicate existing Team.members if needed
  for (const team of teams) {
    const rawMembers = (team.members || []).map((m) => m.toString());
    const uniqueMembers = Array.from(new Set(rawMembers));
    if (uniqueMembers.length !== rawMembers.length) {
      report.teamsUpdated += 1;
      if (!dryRun) {
        team.members = uniqueMembers;
        await team.save();
      }
    }
  }

  return report;
}
