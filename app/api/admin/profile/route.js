import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { sanitizeString } from '@/lib/validation';

export async function GET() {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();
    const user = await User.findById(auth.user._id)
      .select('-password')
      .populate('department team');

    if (!user) {
      return apiError(404, 'User not found');
    }

    return NextResponse.json({
      success: true,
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

export async function PUT(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const protectedFields = ['role', 'permissions', 'isActive', 'password', 'employeeId', 'tokenVersion', 'approvalStatus'];
    for (const field of protectedFields) {
      if (body?.[field] !== undefined) {
        return apiError(403, `Forbidden: cannot modify protected field "${field}" via profile endpoint`);
      }
    }

    const updateData = {};
    if (body?.firstName !== undefined) {
      const firstName = sanitizeString(body.firstName, 80);
      if (!firstName) return apiError(422, 'firstName cannot be empty');
      updateData.firstName = firstName;
    }
    if (body?.lastName !== undefined) {
      const lastName = sanitizeString(body.lastName, 80);
      if (!lastName) return apiError(422, 'lastName cannot be empty');
      updateData.lastName = lastName;
    }
    if (body?.phone !== undefined) updateData.phone = sanitizeString(body.phone, 40);
    if (body?.address !== undefined) updateData.address = sanitizeString(body.address, 200);
    if (body?.profileImage !== undefined) {
      const img = sanitizeString(body.profileImage, 300);
      if (img && !img.startsWith('/image/') && !img.startsWith('/api/uploads/profiles/')) {
        return apiError(422, 'Invalid profile image path');
      }
      updateData.profileImage = img;
    }

    await connectDB();

    const updatedUser = await User.findByIdAndUpdate(
      auth.user._id,
      { $set: updateData },
      { returnDocument: 'after', runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return apiError(404, 'User not found');
    }

    await recordAudit({
      actor: auth.user,
      action: 'USER_UPDATED',
      targetEntity: 'User',
      targetId: updatedUser._id,
      summary: `Admin updated own profile (${updatedUser.employeeId || updatedUser._id})`,
      changes: { updatedFields: Object.keys(updateData) },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      user: updatedUser,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
