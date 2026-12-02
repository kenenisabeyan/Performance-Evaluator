import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Team from '@/models/Team';
import { handleApiError, requireAuth, toIdString } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const teamId = toIdString(auth.user.team);
    if (!teamId) {
      return NextResponse.json({ team: null, users: [] });
    }

    const [teamDoc, members] = await Promise.all([
      Team.findById(teamId).select('name code department isActive'),
      User.find({ team: teamId, isActive: true })
        .select('firstName lastName email phone profileImage position role isActive employeeId')
        .sort({ firstName: 1, lastName: 1 }),
    ]);

    const users = members.map((u) => ({
      _id: u._id,
      fullName: `${u.firstName} ${u.lastName}`.trim(),
      email: u.email,
      phone: u.phone || '',
      profileImage: u.profileImage,
      position: u.position,
      role: u.role,
      isActive: u.isActive,
      employeeId: u.employeeId,
    }));

    return NextResponse.json({
      team: teamDoc ? { id: teamDoc._id, name: teamDoc.name, code: teamDoc.code } : null,
      users,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
