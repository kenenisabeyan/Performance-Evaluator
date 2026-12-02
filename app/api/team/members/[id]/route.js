import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { apiError, assertTeamScope, handleApiError, requireAuth } from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';

// GET team member non-private profile & assignment history (admin or scoped team-leader)
export async function GET(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid member ID');
    }

    await connectDB();

    // Exclude sensitive private fields (DOB, emergencyContact, password, tokenVersion)
    const member = await User.findById(id)
      .select(
        'firstName lastName email phone position employeeId employeeCategory employmentType employmentStatus academicRank specialization experience qualifications skills department team supervisor profileImage isActive hireDate'
      )
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email employeeId position');

    if (!member) {
      return apiError(404, 'Team member not found');
    }

    if (auth.user.role === 'team-leader') {
      const scope = assertTeamScope(auth.user, member.team);
      if (!scope.ok) return scope.response;
    }

    const assignments = await EmploymentAssignment.find({ employee: id })
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email position')
      .sort({ effectiveDate: -1, createdAt: -1 })
      .limit(20);

    return NextResponse.json({
      success: true,
      member,
      assignments,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
