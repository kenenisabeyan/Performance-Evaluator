import { NextResponse } from 'next/server';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { sanitizeString } from '@/lib/validation';

const PROTECTED_FIELDS = [
  'role',
  'permissions',
  'isActive',
  'employeeId',
  'department',
  'team',
  'approvalStatus',
  'approvedBy',
  'approvedAt',
  'tokenVersion',
  'email',
  'position',
];

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const user = await User.findById(auth.user._id)
      .populate('department', 'name')
      .populate('team', 'name')
      .select('-password');

    if (!user) {
      return apiError(404, 'User not found');
    }

    const profileData = {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      phone: user.phone || '',
      address: user.address || '',
      position: user.position || '',
      department: user.department?.name || '',
      team: user.team?.name || '',
      employeeId: user.employeeId || '',
      profileImage: user.profileImage || '/image/astuLogo.png',
      isActive: user.isActive,
      approvalStatus: user.approvalStatus,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    return NextResponse.json({ success: true, user: profileData });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const contentType = request.headers.get('content-type') || '';
    let input = {};

    if (contentType.includes('application/json')) {
      try {
        input = (await request.json()) || {};
      } catch {
        return apiError(400, 'Invalid JSON request body');
      }
    } else {
      const formData = await request.formData();
      for (const [key, value] of formData.entries()) {
        input[key] = value;
      }
    }

    // Reject attempts by non-admins to elevate privileges or alter administrative fields
    if (auth.user.role !== 'admin') {
      for (const field of PROTECTED_FIELDS) {
        if (input[field] !== undefined && input[field] !== '') {
          // Allow unchanged email/department echoed back from legacy edit form only if identical
          if (field === 'email' && String(input.email).toLowerCase() === auth.user.email) {
            continue;
          }
          if (field === 'position' && String(input.position) === (auth.user.position || '')) {
            continue;
          }
          if (field === 'department') {
            continue;
          }
          return apiError(403, `Forbidden: cannot modify protected field "${field}"`);
        }
      }
    }

    if (input.password !== undefined && String(input.password) !== '') {
      return apiError(400, 'Use /api/auth/change-password to change your password');
    }

    const updateData = {};

    if (typeof input.firstName === 'string' && input.firstName.trim()) {
      updateData.firstName = sanitizeString(input.firstName, 80);
    }
    if (typeof input.lastName === 'string' && input.lastName.trim()) {
      updateData.lastName = sanitizeString(input.lastName, 80);
    }
    if (!updateData.firstName && !updateData.lastName && typeof input.fullName === 'string' && input.fullName.trim()) {
      const parts = sanitizeString(input.fullName, 160).split(/\s+/).filter(Boolean);
      if (parts.length > 0) {
        updateData.firstName = parts[0];
        if (parts.length > 1) {
          updateData.lastName = parts.slice(1).join(' ');
        }
      }
    }

    if (typeof input.phone === 'string') {
      updateData.phone = sanitizeString(input.phone, 40);
    }
    if (typeof input.address === 'string') {
      updateData.address = sanitizeString(input.address, 200);
    } else if (typeof input.country === 'string' || typeof input.region === 'string') {
      const combined = `${sanitizeString(input.country || '', 80)} ${sanitizeString(input.region || '', 80)}`.trim();
      if (combined) updateData.address = combined;
    }

    const updatedUser = await User.findByIdAndUpdate(
      auth.user._id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return apiError(404, 'User not found');
    }

    return NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      user: updatedUser,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
