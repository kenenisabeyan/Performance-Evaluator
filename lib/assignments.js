import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { withTransaction } from '@/lib/mongodb';
import { recordAudit } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import { toIdString } from '@/lib/authz';

export class DomainError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Atomically (when replica set is available) updates an employee's organizational
 * assignment, closes the previous current EmploymentAssignment record without
 * destroying history, creates a new EmploymentAssignment record, synchronizes
 * Department/Team membership arrays, and records an AuditLog entry.
 */
export async function applyEmployeeAssignmentChange({
  employeeId,
  departmentId,
  teamId,
  position,
  supervisorId,
  employeeCategory,
  employmentType,
  changeType,
  effectiveDate,
  reason,
  actor,
  correlationId,
}) {
  if (!isValidObjectId(String(employeeId))) {
    throw new DomainError(400, 'Invalid employee ID');
  }

  return withTransaction(async (session) => {
    const opts = session ? { session } : {};

    const employee = await User.findById(employeeId).select('-password').session(session || null);
    if (!employee) {
      throw new DomainError(404, 'Employee not found');
    }

    const prevDepartmentId = toIdString(employee.department);
    const prevTeamId = toIdString(employee.team);
    const prevPosition = employee.position || '';
    const prevSupervisorId = toIdString(employee.supervisor);

    const nextDepartmentId =
      departmentId !== undefined ? (departmentId ? String(departmentId) : null) : prevDepartmentId;
    const nextTeamId =
      teamId !== undefined ? (teamId ? String(teamId) : null) : prevTeamId;
    const nextSupervisorId =
      supervisorId !== undefined ? (supervisorId ? String(supervisorId) : null) : prevSupervisorId;
    const nextPosition =
      position !== undefined ? sanitizeString(position, 100) : prevPosition;

    if (!nextDepartmentId) {
      throw new DomainError(400, 'Target department is required for organizational assignment');
    }

    if (!isValidObjectId(nextDepartmentId)) {
      throw new DomainError(400, 'Invalid department ID');
    }
    const deptDoc = await Department.findById(nextDepartmentId).session(session || null);
    if (!deptDoc || !deptDoc.isActive) {
      throw new DomainError(404, 'Target organizational unit not found or inactive');
    }

    let teamDoc = null;
    if (nextTeamId) {
      if (!isValidObjectId(nextTeamId)) {
        throw new DomainError(400, 'Invalid team ID');
      }
      teamDoc = await Team.findById(nextTeamId).session(session || null);
      if (!teamDoc || !teamDoc.isActive) {
        throw new DomainError(404, 'Target team not found or inactive');
      }
      if (toIdString(teamDoc.department) !== nextDepartmentId) {
        throw new DomainError(422, 'Target team does not belong to the assigned department');
      }
    }

    if (nextSupervisorId) {
      if (!isValidObjectId(nextSupervisorId)) {
        throw new DomainError(400, 'Invalid supervisor ID');
      }
      if (nextSupervisorId === toIdString(employee._id)) {
        throw new DomainError(422, 'An employee cannot be their own supervisor');
      }
      const supervisorDoc = await User.findById(nextSupervisorId)
        .select('_id isActive role')
        .session(session || null);
      if (!supervisorDoc || !supervisorDoc.isActive) {
        throw new DomainError(404, 'Target supervisor not found or inactive');
      }
    }

    const effDate = effectiveDate ? new Date(effectiveDate) : new Date();
    if (Number.isNaN(effDate.getTime())) {
      throw new DomainError(400, 'Invalid effectiveDate');
    }

    // Close existing current assignment cleanly without erasing historical records
    await EmploymentAssignment.findOneAndUpdate(
      { employee: employee._id, isCurrent: true },
      { $set: { isCurrent: false, endDate: effDate } },
      { new: true, ...opts }
    );

    const resolvedChangeType =
      changeType ||
      (prevDepartmentId && prevDepartmentId !== nextDepartmentId
        ? 'department_transfer'
        : prevTeamId !== nextTeamId
        ? 'team_change'
        : prevSupervisorId !== nextSupervisorId
        ? 'supervisor_change'
        : prevPosition !== nextPosition
        ? 'position_change'
        : 'initial');

    const newAssignment = new EmploymentAssignment({
      employee: employee._id,
      department: nextDepartmentId,
      team: nextTeamId || null,
      position: nextPosition,
      supervisor: nextSupervisorId || null,
      employeeCategory: employeeCategory || employee.employeeCategory,
      employmentType: employmentType || employee.employmentType,
      changeType: resolvedChangeType,
      effectiveDate: effDate,
      endDate: null,
      isCurrent: true,
      reason: sanitizeString(reason || '', 500),
      changedBy: actor._id,
    });
    await newAssignment.save(opts);

    // Update User current assignment pointers
    employee.department = nextDepartmentId;
    employee.team = nextTeamId || null;
    employee.position = nextPosition;
    employee.supervisor = nextSupervisorId || null;
    if (employeeCategory) employee.employeeCategory = employeeCategory;
    if (employmentType) employee.employmentType = employmentType;
    if (prevDepartmentId !== nextDepartmentId || prevTeamId !== nextTeamId) {
      employee.tokenVersion = (employee.tokenVersion ?? 0) + 1;
    }
    await employee.save(opts);

    // Sync Department.employees
    if (prevDepartmentId && prevDepartmentId !== nextDepartmentId) {
      await Department.findByIdAndUpdate(
        prevDepartmentId,
        { $pull: { employees: employee._id } },
        opts
      );
    }
    await Department.findByIdAndUpdate(
      nextDepartmentId,
      { $addToSet: { employees: employee._id } },
      opts
    );

    // Sync Team.members
    if (prevTeamId && prevTeamId !== nextTeamId) {
      await Team.findByIdAndUpdate(
        prevTeamId,
        { $pull: { members: employee._id } },
        opts
      );
    }
    if (nextTeamId) {
      await Team.findByIdAndUpdate(
        nextTeamId,
        { $addToSet: { members: employee._id } },
        opts
      );
    }

    const auditAction =
      resolvedChangeType === 'department_transfer'
        ? 'DEPARTMENT_TRANSFER'
        : resolvedChangeType === 'team_change'
        ? 'TEAM_ASSIGNMENT_CHANGED'
        : resolvedChangeType === 'supervisor_change'
        ? 'SUPERVISOR_CHANGED'
        : 'USER_UPDATED';

    await recordAudit({
      actor,
      action: auditAction,
      targetEntity: 'EmploymentAssignment',
      targetId: newAssignment._id,
      summary: `Employee ${employee.employeeId || employee._id} assignment changed (${resolvedChangeType})`,
      changes: {
        before: {
          department: prevDepartmentId,
          team: prevTeamId,
          position: prevPosition,
          supervisor: prevSupervisorId,
        },
        after: {
          department: nextDepartmentId,
          team: nextTeamId,
          position: nextPosition,
          supervisor: nextSupervisorId,
          effectiveDate: effDate.toISOString(),
        },
      },
      correlationId,
      session,
    });

    return { employee, assignment: newAssignment };
  });
}
