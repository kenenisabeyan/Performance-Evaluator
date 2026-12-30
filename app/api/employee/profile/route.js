import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import {
  markStagedAssetPendingDelete,
  ProfileConflictError,
  promoteStagedProfileAsset,
  retireProfileAssetInTransaction,
  stageProfileAsset,
  sweepMediaAssets,
  UploadValidationError,
} from '@/lib/upload';
import { sanitizeString } from '@/lib/validation';

const PROTECTED_FIELDS = [
  'role',
  'permissions',
  'isActive',
  'employeeId',
  'department',
  'team',
  'supervisor',
  'approvalStatus',
  'approvedBy',
  'approvedAt',
  'tokenVersion',
  'email',
  'position',
  'employeeCategory',
  'employmentType',
  'employmentStatus',
  'hireDate',
  'endDate',
];

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const user = await User.findById(auth.user._id)
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email position')
      .select('-password');

    if (!user) {
      return apiError(404, 'User not found');
    }

    const firstQualification = Array.isArray(user.qualifications) && user.qualifications[0] ? user.qualifications[0] : {};

    const profileData = {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      phone: user.phone || '',
      address: user.address || '',
      position: user.position || '',
      employeeCategory: user.employeeCategory || '',
      employmentType: user.employmentType || '',
      employmentStatus: user.employmentStatus || (user.isActive ? 'active' : 'inactive'),
      hireDate: user.hireDate ? user.hireDate.toISOString().slice(0, 10) : '',
      department: user.department?.name || '',
      departmentId: user.department?._id || null,
      team: user.team?.name || '',
      teamId: user.team?._id || null,
      supervisor: user.supervisor
        ? {
            id: user.supervisor._id,
            fullName: `${user.supervisor.firstName} ${user.supervisor.lastName}`.trim(),
            email: user.supervisor.email,
            position: user.supervisor.position || '',
          }
        : null,
      employeeId: user.employeeId || '',
      profileImage: user.profileImage || '/image/astuLogo.png',
      academicRank: user.academicRank || '',
      specialization: user.specialization || '',
      experience: user.experience || '',
      experienceYears: user.experienceYears ?? null,
      qualifications: user.qualifications || [],
      skills: user.skills || [],
      certifications: user.certifications || [],
      emergencyContact: user.emergencyContact || {},
      administrativeMetadata: user.administrativeMetadata || {},
      // Backward-compatible flat projections for legacy edit form
      gender: user.administrativeMetadata?.gender || '',
      dob: user.administrativeMetadata?.dateOfBirth
        ? user.administrativeMetadata.dateOfBirth.toISOString().slice(0, 10)
        : '',
      country: user.administrativeMetadata?.country || '',
      region: user.administrativeMetadata?.region || '',
      level: user.administrativeMetadata?.level || firstQualification.degree || '',
      field: firstQualification.field || '',
      instName: firstQualification.institution || '',
      emgName: user.emergencyContact?.name || '',
      emgRelation: user.emergencyContact?.relation || '',
      emgContact: user.emergencyContact?.contact || '',
      emgJob: user.emergencyContact?.occupation || '',
      isActive: user.isActive,
      approvalStatus: user.approvalStatus,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    return NextResponse.json({ success: true, user: profileData });
  } catch (error) {
    if (error instanceof UploadValidationError) {
      return apiError(error.status, error.message);
    }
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
        if (typeof value === 'string' && ['skills', 'qualifications', 'certifications', 'emergencyContact'].includes(key)) {
          try {
            input[key] = JSON.parse(value);
          } catch {
            input[key] = value;
          }
        } else {
          input[key] = value;
        }
      }
    }

    if (auth.user.role !== 'admin') {
      for (const field of PROTECTED_FIELDS) {
        if (input[field] !== undefined && input[field] !== '') {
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
    const hasPhotoUpload = Boolean(
      input.photo && typeof input.photo === 'object' && input.photo.size > 0
    );
    const wantsPhotoRemoval =
      !hasPhotoUpload && (input.removePhoto === true || input.removePhoto === 'true');
    const clientExpectedImage =
      typeof input.expectedProfileImage === 'string' && input.expectedProfileImage.trim()
        ? input.expectedProfileImage.trim()
        : typeof request.headers?.get === 'function' && request.headers.get('x-expected-profile-image')
        ? request.headers.get('x-expected-profile-image').trim()
        : null;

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

    if (typeof input.experience === 'string') {
      updateData.experience = sanitizeString(input.experience, 80);
    }
    if (typeof input.academicRank === 'string') {
      updateData.academicRank = sanitizeString(input.academicRank, 80);
    }
    if (typeof input.specialization === 'string') {
      updateData.specialization = sanitizeString(input.specialization, 120);
    }
    if (Array.isArray(input.skills)) {
      updateData.skills = input.skills.map((s) => sanitizeString(String(s), 60)).filter(Boolean).slice(0, 30);
    }
    if (Array.isArray(input.certifications)) {
      updateData.certifications = input.certifications
        .filter((c) => c?.name)
        .slice(0, 20)
        .map((c) => ({
          name: sanitizeString(c.name, 120),
          issuer: sanitizeString(c.issuer || '', 120),
          issuedDate: c.issuedDate && !Number.isNaN(new Date(c.issuedDate).getTime()) ? new Date(c.issuedDate) : undefined,
          expiryDate: c.expiryDate && !Number.isNaN(new Date(c.expiryDate).getTime()) ? new Date(c.expiryDate) : undefined,
        }));
    }

    // Structured or legacy flat emergency contact fields
    if (input.emergencyContact && typeof input.emergencyContact === 'object') {
      updateData.emergencyContact = {
        name: sanitizeString(input.emergencyContact.name || '', 120),
        relation: sanitizeString(input.emergencyContact.relation || '', 60),
        contact: sanitizeString(input.emergencyContact.contact || '', 80),
        occupation: sanitizeString(input.emergencyContact.occupation || '', 80),
      };
    } else if (input.emgName || input.emgRelation || input.emgContact || input.emgJob) {
      updateData.emergencyContact = {
        name: sanitizeString(input.emgName || '', 120),
        relation: sanitizeString(input.emgRelation || '', 60),
        contact: sanitizeString(input.emgContact || '', 80),
        occupation: sanitizeString(input.emgJob || '', 80),
      };
    }

    // Qualifications from structured or legacy flat inputs
    if (Array.isArray(input.qualifications)) {
      updateData.qualifications = input.qualifications.slice(0, 10).map((q) => ({
        degree: sanitizeString(q?.degree || '', 80),
        field: sanitizeString(q?.field || '', 120),
        institution: sanitizeString(q?.institution || '', 160),
        graduationYear: q?.graduationYear ? Number(q.graduationYear) : undefined,
      }));
    } else if (input.level || input.field || input.instName) {
      updateData.qualifications = [
        {
          degree: sanitizeString(input.level || '', 80),
          field: sanitizeString(input.field || '', 120),
          institution: sanitizeString(input.instName || '', 160),
        },
      ];
    }

    if (input.gender || input.dob || input.country || input.region || input.level) {
      const dobDate =
        input.dob && !Number.isNaN(new Date(input.dob).getTime()) ? new Date(input.dob) : undefined;
      updateData.administrativeMetadata = {
        gender: sanitizeString(input.gender || '', 30),
        dateOfBirth: dobDate,
        country: sanitizeString(input.country || '', 80),
        region: sanitizeString(input.region || '', 80),
        level: sanitizeString(input.level || '', 60),
      };
    }

    let updatedUser = null;
    let stagedResult = null;
    let retiredPrevAsset = null;

    if (hasPhotoUpload) {
      await connectDB();
      const currentSnapshot = await User.findById(auth.user._id).select('profileImage').lean();
      if (!currentSnapshot) {
        return apiError(404, 'User not found');
      }
      const expectedPrevImage = clientExpectedImage ?? (currentSnapshot.profileImage || '/image/astuLogo.png');
      if (
        clientExpectedImage &&
        clientExpectedImage !== (currentSnapshot.profileImage || '/image/astuLogo.png')
      ) {
        return apiError(409, 'Expected previous profileImage does not match current profile state');
      }

      stagedResult = await stageProfileAsset({
        file: input.photo,
        ownerUserId: auth.user._id,
      });
      updateData.profileImage = stagedResult.asset.publicRoutePath;

      const prevMatchConditions =
        !expectedPrevImage || expectedPrevImage === '/image/astuLogo.png'
          ? [
              { profileImage: '/image/astuLogo.png' },
              { profileImage: { $exists: false } },
              { profileImage: null },
            ]
          : [{ profileImage: expectedPrevImage }];

      try {
        const txResult = await withTransaction(
          async (session) => {
            const now = new Date();
            await promoteStagedProfileAsset({
              assetId: stagedResult.asset._id,
              ownerUserId: auth.user._id,
              session,
              now,
            });

            const casUser = await User.findOneAndUpdate(
              {
                _id: auth.user._id,
                $or: prevMatchConditions,
              },
              { $set: updateData },
              { session, returnDocument: 'after', runValidators: true }
            )
              .populate('department', 'name code unitType')
              .populate('team', 'name code')
              .select('-password');

            if (!casUser) {
              throw new ProfileConflictError(
                'Profile image changed concurrently; refresh and retry'
              );
            }

            const retired = await retireProfileAssetInTransaction({
              previousRoutePath: expectedPrevImage,
              ownerUserId: auth.user._id,
              session,
              now,
            });

            await recordAudit({
              actor: auth.user,
              action: 'USER_UPDATED',
              targetEntity: 'User',
              targetId: casUser._id,
              summary: `User ${casUser.employeeId || casUser._id} updated self profile`,
              changes: { updatedFields: Object.keys(updateData) },
              correlationId: getCorrelationId(request),
              session,
            });

            return { casUser, retired };
          },
          { requireTransaction: true }
        );

        updatedUser = txResult.casUser;
        retiredPrevAsset = txResult.retired;
      } catch (txError) {
        if (stagedResult?.asset?._id) {
          await markStagedAssetPendingDelete(stagedResult.asset._id, txError?.message);
          await sweepMediaAssets({
            targetAssetId: stagedResult.asset._id,
            providerResolver: () => stagedResult.provider,
          }).catch(() => {});
        }
        throw txError;
      }

      if (retiredPrevAsset?._id) {
        await sweepMediaAssets({ targetAssetId: retiredPrevAsset._id }).catch(() => {});
      }
    } else if (wantsPhotoRemoval) {
      await connectDB();
      const currentSnapshot = await User.findById(auth.user._id).select('profileImage').lean();
      if (!currentSnapshot) {
        return apiError(404, 'User not found');
      }
      const expectedPrevImage =
        clientExpectedImage ?? (currentSnapshot.profileImage || '/image/astuLogo.png');
      if (
        clientExpectedImage &&
        clientExpectedImage !== (currentSnapshot.profileImage || '/image/astuLogo.png')
      ) {
        return apiError(409, 'Expected previous profileImage does not match current profile state');
      }

      updateData.profileImage = '/image/astuLogo.png';

      const prevMatchConditions =
        !expectedPrevImage || expectedPrevImage === '/image/astuLogo.png'
          ? [
              { profileImage: '/image/astuLogo.png' },
              { profileImage: { $exists: false } },
              { profileImage: null },
            ]
          : [{ profileImage: expectedPrevImage }];

      const txResult = await withTransaction(
        async (session) => {
          const now = new Date();
          const casUser = await User.findOneAndUpdate(
            {
              _id: auth.user._id,
              $or: prevMatchConditions,
            },
            { $set: updateData },
            { session, returnDocument: 'after', runValidators: true }
          )
            .populate('department', 'name code unitType')
            .populate('team', 'name code')
            .select('-password');

          if (!casUser) {
            throw new ProfileConflictError(
              'Profile image changed concurrently; refresh and retry'
            );
          }

          const retired = await retireProfileAssetInTransaction({
            previousRoutePath: expectedPrevImage,
            ownerUserId: auth.user._id,
            session,
            now,
          });

          await recordAudit({
            actor: auth.user,
            action: 'USER_UPDATED',
            targetEntity: 'User',
            targetId: casUser._id,
            summary: `User ${casUser.employeeId || casUser._id} updated self profile (photo removed)`,
            changes: { updatedFields: Object.keys(updateData) },
            correlationId: getCorrelationId(request),
            session,
          });

          return { casUser, retired };
        },
        { requireTransaction: Boolean(expectedPrevImage && expectedPrevImage !== '/image/astuLogo.png') }
      );

      updatedUser = txResult.casUser;
      retiredPrevAsset = txResult.retired;
      if (retiredPrevAsset?._id) {
        await sweepMediaAssets({ targetAssetId: retiredPrevAsset._id }).catch(() => {});
      }
    } else {
      updatedUser = await User.findByIdAndUpdate(
        auth.user._id,
        { $set: updateData },
        { returnDocument: 'after', runValidators: true }
      )
        .populate('department', 'name code unitType')
        .populate('team', 'name code')
        .select('-password');

      if (!updatedUser) {
        return apiError(404, 'User not found');
      }

      await recordAudit({
        actor: auth.user,
        action: 'USER_UPDATED',
        targetEntity: 'User',
        targetId: updatedUser._id,
        summary: `User ${updatedUser.employeeId || updatedUser._id} updated self profile`,
        changes: { updatedFields: Object.keys(updateData) },
        correlationId: getCorrelationId(request),
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      user: updatedUser,
    });
  } catch (error) {
    if (error instanceof UploadValidationError) {
      return apiError(error.status, error.message);
    }
    return handleApiError(error);
  }
}
