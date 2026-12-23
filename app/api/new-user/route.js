import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import connectDB, { withTransaction } from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import {
  markStagedAssetPendingDelete,
  promoteStagedProfileAsset,
  stageProfileAsset,
  sweepMediaAssets,
  UploadValidationError,
} from '@/lib/upload';
import {
  escapeRegex,
  getDefaultPermissionsForRole,
  isValidEmail,
  isValidObjectId,
  sanitizeString,
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_STATUSES,
  VALID_EMPLOYMENT_TYPES,
  VALID_ROLES,
  validatePasswordStrength,
} from '@/lib/validation';

async function generateUniqueEmployeeId() {
  const count = await User.countDocuments();
  const baseCandidate = `EMP${String(count + 1).padStart(3, '0')}`;
  const exists = await User.exists({ employeeId: baseCandidate });
  if (!exists) return baseCandidate;
  return `EMP${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const formData = await request.formData();

    const rawFirstName = sanitizeString(formData.get('firstName'), 80);
    const rawLastName = sanitizeString(formData.get('lastName'), 80);
    const rawFullName = sanitizeString(formData.get('fullName'), 160);
    const fullName = rawFullName || `${rawFirstName} ${rawLastName}`.trim();
    const email = sanitizeString(formData.get('email'), 160).toLowerCase();
    const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
    const phone = sanitizeString(formData.get('phone'), 40);
    const addressInput = sanitizeString(formData.get('address'), 200);
    const country = sanitizeString(formData.get('country'), 80);
    const region = sanitizeString(formData.get('region'), 80);
    const position = sanitizeString(formData.get('position'), 100);
    const role = sanitizeString(formData.get('role'), 40);
    const department = sanitizeString(formData.get('department'), 100);
    const team = sanitizeString(formData.get('team'), 100);
    const customEmployeeId = sanitizeString(formData.get('employeeId'), 40);

    // Structured optional enterprise HR fields
    const employeeCategory = sanitizeString(formData.get('employeeCategory'), 40) || undefined;
    const employmentType = sanitizeString(formData.get('employmentType'), 40) || undefined;
    const employmentStatus = sanitizeString(formData.get('employmentStatus'), 40) || undefined;
    const hireDateRaw = sanitizeString(formData.get('hireDate'), 40);
    const supervisorId = sanitizeString(formData.get('supervisor'), 40) || undefined;
    const academicRank = sanitizeString(formData.get('academicRank'), 80) || undefined;
    const specialization = sanitizeString(formData.get('specialization'), 120) || undefined;
    const experience = sanitizeString(formData.get('experience'), 80) || undefined;

    // Legacy flat fields mapped cleanly to structured subdocuments
    const gender = sanitizeString(formData.get('gender'), 30) || undefined;
    const dobRaw = sanitizeString(formData.get('dob'), 40);
    const level = sanitizeString(formData.get('level'), 60) || undefined;
    const field = sanitizeString(formData.get('field'), 120) || undefined;
    const instName = sanitizeString(formData.get('instName'), 160) || undefined;
    const emgName = sanitizeString(formData.get('emgName'), 120) || undefined;
    const emgRelation = sanitizeString(formData.get('emgRelation'), 60) || undefined;
    const emgContact = sanitizeString(formData.get('emgContact'), 80) || undefined;
    const emgJob = sanitizeString(formData.get('emgJob'), 80) || undefined;

    if (!fullName || !email || !password || !role || !position) {
      return apiError(400, 'Missing required fields: fullName, email, password, role, position');
    }

    if (!isValidEmail(email)) {
      return apiError(422, 'Invalid email format');
    }

    if (!VALID_ROLES.includes(role)) {
      return apiError(422, 'Invalid role specified');
    }

    if (employeeCategory && !VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return apiError(422, 'Invalid employeeCategory');
    }
    if (employmentType && !VALID_EMPLOYMENT_TYPES.includes(employmentType)) {
      return apiError(422, 'Invalid employmentType');
    }
    if (employmentStatus && !VALID_EMPLOYMENT_STATUSES.includes(employmentStatus)) {
      return apiError(422, 'Invalid employmentStatus');
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError(422, pwCheck.message);
    }

    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const firstName = rawFirstName || nameParts[0];
    const lastName = rawLastName || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'Staff');

    await connectDB();

    const existingUser = await User.findOne({ email }).select('_id');
    if (existingUser) {
      return apiError(409, 'User with this email already exists');
    }

    if (customEmployeeId) {
      const existingEmpId = await User.findOne({ employeeId: customEmployeeId }).select('_id');
      if (existingEmpId) {
        return apiError(409, 'Employee ID already exists');
      }
    }

    let resolvedDepartment = null;
    if (department) {
      const deptQuery = [
        { code: department.toUpperCase() },
        { name: new RegExp(`^${escapeRegex(department)}$`, 'i') },
      ];
      if (isValidObjectId(department)) {
        deptQuery.push({ _id: department });
      }
      resolvedDepartment = await Department.findOne({ $or: deptQuery });
      if (!resolvedDepartment || !resolvedDepartment.isActive) {
        return apiError(404, 'Organizational unit not found or inactive');
      }
    }

    let resolvedTeam = null;
    if (team) {
      const teamQuery = [
        { code: team.toUpperCase() },
        { name: new RegExp(`^${escapeRegex(team)}$`, 'i') },
      ];
      if (isValidObjectId(team)) {
        teamQuery.push({ _id: team });
      }
      resolvedTeam = await Team.findOne({ $or: teamQuery });
      if (!resolvedTeam || !resolvedTeam.isActive) {
        return apiError(404, 'Team not found or inactive');
      }
    }

    if (supervisorId) {
      if (!isValidObjectId(supervisorId)) return apiError(400, 'Invalid supervisor ID');
      const supDoc = await User.findById(supervisorId).select('_id isActive');
      if (!supDoc || !supDoc.isActive) {
        return apiError(404, 'Supervisor user not found or inactive');
      }
    }

    const isActiveFlag = formData.get('isActive') === 'true';
    const photo = formData.get('photo');
    const allocatedUserId = new mongoose.Types.ObjectId();
    let stagedResult = null;
    let profileImagePath;
    if (photo && typeof photo === 'object' && photo.size > 0) {
      stagedResult = await stageProfileAsset({
        file: photo,
        ownerUserId: allocatedUserId,
      });
      profileImagePath = stagedResult.asset.publicRoutePath;
    }
    const permissions = getDefaultPermissionsForRole(role);
    const hireDate = hireDateRaw && !Number.isNaN(new Date(hireDateRaw).getTime()) ? new Date(hireDateRaw) : undefined;
    const dateOfBirth = dobRaw && !Number.isNaN(new Date(dobRaw).getTime()) ? new Date(dobRaw) : undefined;

    const qualifications =
      field || instName || level
        ? [{ degree: level || '', field: field || '', institution: instName || '' }]
        : [];

    const emergencyContact =
      emgName || emgRelation || emgContact || emgJob
        ? { name: emgName, relation: emgRelation, contact: emgContact, occupation: emgJob }
        : undefined;

    const administrativeMetadata =
      gender || dateOfBirth || country || region || level
        ? { gender, dateOfBirth, country, region, level }
        : undefined;

    const correlationId = getCorrelationId(request);

    let newUser;
    try {
      newUser = await withTransaction(
        async (session) => {
          const opts = session ? { session } : {};
          const now = new Date();
          let created = null;

          if (stagedResult) {
            await promoteStagedProfileAsset({
              assetId: stagedResult.asset._id,
              ownerUserId: allocatedUserId,
              session,
              now,
            });
          }

          for (let attempt = 0; attempt < 3; attempt++) {
            const employeeId = customEmployeeId || (await generateUniqueEmployeeId());
            try {
              const candidate = new User({
                _id: allocatedUserId,
                firstName,
                lastName,
                email,
                password, // Hashed exactly once by User pre('save')
                role,
                position,
                phone,
                address: addressInput || `${country} ${region}`.trim(),
                profileImage: profileImagePath || undefined,
                employeeId,
                employeeCategory,
                employmentType,
                employmentStatus: employmentStatus || (isActiveFlag ? 'active' : 'inactive'),
                hireDate,
                supervisor: supervisorId,
                academicRank,
                specialization,
                experience,
                qualifications,
                emergencyContact,
                administrativeMetadata,
                isActive: isActiveFlag,
                approvalStatus: isActiveFlag ? 'approved' : 'pending',
                approvedBy: isActiveFlag ? auth.user._id : undefined,
                approvedAt: isActiveFlag ? new Date() : undefined,
                permissions,
                department: resolvedDepartment?._id,
                team: resolvedTeam?._id,
              });
              created = await candidate.save(opts);
              break;
            } catch (err) {
              if (err?.code === 11000 && !customEmployeeId && err?.keyPattern?.employeeId && attempt < 2) {
                continue;
              }
              throw err;
            }
          }

          if (resolvedDepartment) {
            await Department.findByIdAndUpdate(
              resolvedDepartment._id,
              { $addToSet: { employees: created._id } },
              opts
            );

            const initialAssignment = new EmploymentAssignment({
              employee: created._id,
              department: resolvedDepartment._id,
              team: resolvedTeam?._id || null,
              position,
              supervisor: supervisorId || null,
              employeeCategory,
              employmentType,
              changeType: 'initial',
              effectiveDate: hireDate || new Date(),
              isCurrent: true,
              reason: 'Initial onboarding assignment',
              changedBy: auth.user._id,
            });
            await initialAssignment.save(opts);
          }

          if (resolvedTeam) {
            await Team.findByIdAndUpdate(
              resolvedTeam._id,
              { $addToSet: { members: created._id } },
              opts
            );
          }

          await recordAudit({
            actor: auth.user,
            action: 'USER_CREATED',
            targetEntity: 'User',
            targetId: created._id,
            summary: `Admin onboarded user ${created.employeeId} (${created.role})`,
            changes: {
              employeeId: created.employeeId,
              role: created.role,
              department: resolvedDepartment?._id?.toString() || null,
              team: resolvedTeam?._id?.toString() || null,
            },
            correlationId,
            session,
          });

          return created;
        },
        { requireTransaction: Boolean(stagedResult) }
      );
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

    return NextResponse.json(
      {
        success: true,
        message: 'User registered successfully',
        user: {
          id: newUser._id.toString(),
          _id: newUser._id.toString(),
          employeeId: newUser.employeeId,
          fullName: newUser.fullName,
          email: newUser.email,
          role: newUser.role,
          position: newUser.position,
          employeeCategory: newUser.employeeCategory,
          employmentType: newUser.employmentType,
          isActive: newUser.isActive,
          approvalStatus: newUser.approvalStatus,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof UploadValidationError) {
      return apiError(error.status, error.message);
    }
    return handleApiError(error);
  }
}
