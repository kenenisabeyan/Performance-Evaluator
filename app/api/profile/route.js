import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth, resolveActorOrgScope } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const [user, orgScope] = await Promise.all([
      User.findById(auth.user._id)
        .select('-password')
        .populate('department team'),
      resolveActorOrgScope(auth.user),
    ]);

    if (!user) {
      return apiError(404, 'User not found');
    }

    const hasManagedScope = Boolean(
      orgScope.isAdmin ||
        auth.user.role === 'team-leader' ||
        (orgScope.managedDepartmentIds?.length || 0) > 0 ||
        (orgScope.managedTreeDeptIds?.length || 0) > 0 ||
        (orgScope.effectiveTeamIds?.length || 0) > 0
    );

    return NextResponse.json({
      success: true,
      actorScope: {
        isAdmin: orgScope.isAdmin,
        isTeamLeader: auth.user.role === 'team-leader',
        hasManagedScope,
      },
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
        team: user.team,
        employeeId: user.employeeId,
        position: user.position,
        phone: user.phone,
        address: user.address,
        profileImage: user.profileImage,
        isActive: user.isActive,
        approvalStatus: user.approvalStatus,
        lastLogin: user.lastLogin,
        permissions: user.permissions,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
