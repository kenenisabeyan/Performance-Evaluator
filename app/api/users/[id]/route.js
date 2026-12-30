import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { apiError, assertSelfOrRoles, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { retireProfileAssetInTransaction, sweepMediaAssets } from '@/lib/upload';
import {
  isValidObjectId,
  sanitizeString,
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_STATUSES,
  VALID_EMPLOYMENT_TYPES,
  VALID_PERMISSIONS,
  VALID_ROLES,
} from '@/lib/validation';

// GET user by ID (self or admin)
export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid user ID');
    }

    const ownership = assertSelfOrRoles(auth.user, id, ['admin']);
    if (!ownership.ok) return ownership.response;

    await connectDB();

    const user = await User.findById(id)
      .populate('department', 'name code')
      .populate('team', 'name code')
      .select('-password');

    if (!user) {
      return apiError(404, 'User not found');
    }

    return NextResponse.json(user);
  } catch (error) {
    return handleApiError(error);
  }
}

// PUT update user (admin only, strictly whitelisted fields, no direct password writes)
export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid user ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'Invalid request payload');
    }

    if (body.password !== undefined) {
      return apiError(400, 'Password cannot be updated through this endpoint');
    }

    const allowedKeys = new Set([
      'firstName',
      'lastName',
      'position',
      'phone',
      'address',
      'department',
      'team',
      'supervisor',
      'employeeCategory',
      'employmentType',
      'employmentStatus',
      'role',
      'isActive',
      'permissions',
    ]);

    const disallowedKeys = Object.keys(body).filter((key) => !allowedKeys.has(key));
    if (disallowedKeys.length > 0) {
      return apiError(400, `Disallowed or protected fields: ${disallowedKeys.join(', ')}`);
    }

    await connectDB();

    const targetUser = await User.findById(id).select('-password');
    if (!targetUser) {
      return apiError(404, 'User not found');
    }

    const updateData = {};
    let shouldBumpTokenVersion = false;

    if (body.firstName !== undefined) {
      const firstName = sanitizeString(body.firstName, 80);
      if (!firstName) return apiError(422, 'firstName cannot be empty');
      updateData.firstName = firstName;
    }
    if (body.lastName !== undefined) {
      const lastName = sanitizeString(body.lastName, 80);
      if (!lastName) return apiError(422, 'lastName cannot be empty');
      updateData.lastName = lastName;
    }
    if (body.position !== undefined) {
      updateData.position = sanitizeString(body.position, 100);
    }
    if (body.phone !== undefined) {
      updateData.phone = sanitizeString(body.phone, 40);
    }
    if (body.address !== undefined) {
      updateData.address = sanitizeString(body.address, 200);
    }

    if (body.department !== undefined) {
      if (body.department === null || body.department === '') {
        updateData.department = null;
      } else {
        if (!isValidObjectId(body.department)) return apiError(400, 'Invalid department ID');
        const deptExists = await Department.findById(body.department).select('_id isActive');
        if (!deptExists || !deptExists.isActive) return apiError(404, 'Department not found or inactive');
        updateData.department = body.department;
      }
      shouldBumpTokenVersion = true;
    }

    const resultingDepartmentId =
      updateData.department !== undefined ? updateData.department : toIdString(targetUser.department);

    if (body.team !== undefined) {
      if (body.team === null || body.team === '') {
        updateData.team = null;
      } else {
        if (!isValidObjectId(body.team)) return apiError(400, 'Invalid team ID');
        const teamExists = await Team.findById(body.team).select('_id isActive department');
        if (!teamExists || !teamExists.isActive) return apiError(404, 'Team not found or inactive');
        if (resultingDepartmentId && toIdString(teamExists.department) !== String(resultingDepartmentId)) {
          return apiError(422, 'Team does not belong to the employee department');
        }
        updateData.team = body.team;
      }
      shouldBumpTokenVersion = true;
    }

    if (body.role !== undefined) {
      if (!VALID_ROLES.includes(body.role)) {
        return apiError(422, 'Invalid role');
      }
      if (id === auth.user._id.toString() && body.role !== 'admin') {
        return apiError(400, 'Cannot demote your own admin account');
      }
      if (body.role !== targetUser.role) {
        shouldBumpTokenVersion = true;
      }
      updateData.role = body.role;
    }

    if (body.permissions !== undefined) {
      if (!Array.isArray(body.permissions)) {
        return apiError(422, 'Permissions must be an array');
      }
      const invalidPerms = body.permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalidPerms.length > 0) {
        return apiError(422, `Invalid permissions: ${invalidPerms.join(', ')}`);
      }
      updateData.permissions = body.permissions;
      shouldBumpTokenVersion = true;
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        return apiError(422, 'isActive must be a boolean');
      }
      if (id === auth.user._id.toString() && body.isActive === false) {
        return apiError(400, 'Cannot deactivate your own account');
      }
      const resultingEmpStatus = body.employmentStatus !== undefined ? body.employmentStatus : targetUser.employmentStatus;
      if (body.isActive && ['terminated', 'retired', 'suspended'].includes(resultingEmpStatus)) {
        return apiError(422, `Cannot activate login account while employmentStatus is "${resultingEmpStatus}"`);
      }
      updateData.isActive = body.isActive;
      if (body.isActive && targetUser.approvalStatus === 'pending') {
        updateData.approvalStatus = 'approved';
        updateData.approvedBy = auth.user._id;
        updateData.approvedAt = new Date();
      }
      if (!body.isActive) {
        shouldBumpTokenVersion = true;
      }
    }

    if (body.supervisor !== undefined) {
      if (body.supervisor === null || body.supervisor === '') {
        updateData.supervisor = null;
      } else {
        if (!isValidObjectId(body.supervisor)) return apiError(400, 'Invalid supervisor ID');
        if (String(body.supervisor) === id) return apiError(422, 'Employee cannot be their own supervisor');
        const supExists = await User.findById(body.supervisor).select('_id isActive');
        if (!supExists || !supExists.isActive) return apiError(404, 'Supervisor not found or inactive');
        updateData.supervisor = body.supervisor;
      }
    }

    if (body.employeeCategory !== undefined) {
      if (!VALID_EMPLOYEE_CATEGORIES.includes(body.employeeCategory)) {
        return apiError(422, 'Invalid employeeCategory');
      }
      updateData.employeeCategory = body.employeeCategory;
    }

    if (body.employmentType !== undefined) {
      if (!VALID_EMPLOYMENT_TYPES.includes(body.employmentType)) {
        return apiError(422, 'Invalid employmentType');
      }
      updateData.employmentType = body.employmentType;
    }

    if (body.employmentStatus !== undefined) {
      if (!VALID_EMPLOYMENT_STATUSES.includes(body.employmentStatus)) {
        return apiError(422, 'Invalid employmentStatus');
      }
      if (id === auth.user._id.toString() && ['terminated', 'retired', 'suspended', 'inactive'].includes(body.employmentStatus)) {
        return apiError(400, 'Cannot suspend or terminate your own active administrator session');
      }
      updateData.employmentStatus = body.employmentStatus;
      if (['terminated', 'retired', 'suspended', 'inactive'].includes(body.employmentStatus)) {
        updateData.isActive = false;
        shouldBumpTokenVersion = true;
      }
    }

    if (shouldBumpTokenVersion) {
      updateData.tokenVersion = (targetUser.tokenVersion ?? 0) + 1;
    }

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    const prevDeptStr = toIdString(targetUser.department);
    const nextDeptStr = toIdString(updatedUser.department);
    const prevTeamStr = toIdString(targetUser.team);
    const nextTeamStr = toIdString(updatedUser.team);

    if (prevDeptStr !== nextDeptStr) {
      if (prevDeptStr) {
        await Department.findByIdAndUpdate(prevDeptStr, { $pull: { employees: updatedUser._id } });
      }
      if (nextDeptStr) {
        await Department.findByIdAndUpdate(nextDeptStr, { $addToSet: { employees: updatedUser._id } });
      }
    }
    if (prevTeamStr !== nextTeamStr) {
      if (prevTeamStr) {
        await Team.findByIdAndUpdate(prevTeamStr, { $pull: { members: updatedUser._id } });
      }
      if (nextTeamStr) {
        await Team.findByIdAndUpdate(nextTeamStr, { $addToSet: { members: updatedUser._id } });
      }
    }
    if ((prevDeptStr !== nextDeptStr || prevTeamStr !== nextTeamStr) && nextDeptStr) {
      await EmploymentAssignment.findOneAndUpdate(
        { employee: updatedUser._id, isCurrent: true },
        { $set: { isCurrent: false, endDate: new Date() } }
      );
      await EmploymentAssignment.create({
        employee: updatedUser._id,
        department: nextDeptStr,
        team: nextTeamStr || null,
        position: updatedUser.position || '',
        supervisor: updatedUser.supervisor || null,
        employeeCategory: updatedUser.employeeCategory,
        employmentType: updatedUser.employmentType,
        changeType: prevDeptStr !== nextDeptStr ? 'department_transfer' : 'team_change',
        effectiveDate: new Date(),
        isCurrent: true,
        reason: 'Updated via admin user management',
        changedBy: auth.user._id,
      });
    }

    await recordAudit({
      actor: auth.user,
      action: 'USER_UPDATED',
      targetEntity: 'User',
      targetId: updatedUser._id,
      summary: `Admin updated user ${updatedUser.employeeId || updatedUser._id}`,
      changes: { updatedFields: Object.keys(updateData) },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'User updated successfully',
      user: updatedUser,
    });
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
      return apiError(400, 'Invalid user ID');
    }

    if (id === auth.user._id.toString()) {
      return apiError(400, 'Cannot delete your own account');
    }

    await connectDB();

    const txResult = await withTransaction(
      async (session) => {
        const deletedUser = await User.findByIdAndDelete(id, { session });
        if (!deletedUser) {
          return { notFound: true };
        }

        if (deletedUser.department) {
          await Department.findByIdAndUpdate(
            deletedUser.department,
            { $pull: { employees: deletedUser._id } },
            { session }
          );
        }
        if (deletedUser.team) {
          await Team.findByIdAndUpdate(
            deletedUser.team,
            { $pull: { members: deletedUser._id } },
            { session }
          );
        }

        const retired = await retireProfileAssetInTransaction({
          previousRoutePath: deletedUser.profileImage,
          ownerUserId: deletedUser._id,
          session,
          now: new Date(),
        });

        await recordAudit({
          actor: auth.user,
          action: 'USER_STATUS_CHANGED',
          targetEntity: 'User',
          targetId: deletedUser._id,
          summary: `Deleted user record ${deletedUser.employeeId || deletedUser._id}`,
          correlationId: getCorrelationId(request),
          session,
        });

        return { notFound: false, retired };
      },
      { requireTransaction: true }
    );

    if (txResult.notFound) {
      return apiError(404, 'User not found');
    }

    if (txResult.retired?._id) {
      await sweepMediaAssets({ targetAssetId: txResult.retired._id }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: 'User deleted successfully',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
