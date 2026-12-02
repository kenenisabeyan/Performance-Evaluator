import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { handleApiError, requireAuth, toIdString } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const teamId = toIdString(auth.user.team);
    if (!teamId) {
      return NextResponse.json({ users: [] });
    }

    const members = await User.find({ team: teamId, isActive: true })
      .select('firstName lastName email profileImage position role')
      .sort({ firstName: 1, lastName: 1 });

    const users = members.map((u) => ({
      _id: u._id,
      fullName: `${u.firstName} ${u.lastName}`.trim(),
      email: u.email,
      profileImage: u.profileImage,
      position: u.position,
      role: u.role,
    }));

    return NextResponse.json({ users });
  } catch (error) {
    return handleApiError(error);
  }
}
