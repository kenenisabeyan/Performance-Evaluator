import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import AuditLog from '@/models/AuditLog';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import {
  isValidObjectId,
  sanitizeString,
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_STATUSES,
  VALID_EMPLOYMENT_TYPES,
  VALID_PERMISSIONS,
  VALID_ROLES,
} from '@/lib/validation';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid employee ID');
    }

    await connectDB();

    const employee = await User.findById(id)
      .select('-password')
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email employeeId position')
      .populate('approvedBy', 'firstName lastName email')
      .populate('rejectedBy', 'firstName lastName email');

    if (!employee) {
      return apiError(404, 'Employee not found');
    }

    const [assignments, auditLogs] = await Promise.all([
      EmploymentAssignment.find({ employee: id })
        .populate('department', 'name code unitType')
        .populate('team', 'name code')
        .populate('supervisor', 'firstName lastName email employeeId')
        .populate('changedBy', 'firstName lastName email')
        .sort({ effectiveDate: -1, createdAt: -1 })
        .limit(50),
      AuditLog.find({ targetEntity: 'User', targetId: id })
        .populate('actor', 'firstName lastName email role')
        .sort({ createdAt: -1 })
        .limit(30),
    ]);

    return NextResponse.json({
      success: true,
      employee,
      assignments,
      auditLogs,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid employee ID');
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
      return apiError(400, 'Password cannot be modified through this endpoint');
    }
    if (body.employeeId !== undefined) {
      return apiError(400, 'Employee identifier cannot be altered once assigned');
    }

    const allowedKeys = new Set([
      'firstName',
      'lastName',
      'phone',
      'address',
      'position',
      'employeeCategory',
      'employmentType',
      'employmentStatus',
      'hireDate',
      'endDate',
      'academicRank',
      'specialization',
      'experience',
      'experienceYears',
      'qualifications',
      'skills',
      'certifications',
      'emergencyContact',
      'administrativeMetadata',
      'role',
      'permissions',
      'isActive',
    ]);

    const disallowed = Object.keys(body).filter((k) => !allowedKeys.has(k));
    if (disallowed.length > 0) {
      return apiError(400, `Disallowed or protected fields: ${disallowed.join(', ')}`);
    }

    await connectDB();

    const target = await User.findById(id).select('-password');
    if (!target) {
      return apiError(404, 'Employee not found');
    }

    const updateData = {};
    let shouldBumpTokenVersion = false;
    const prevEmploymentStatus = target.employmentStatus;

    if (body.firstName !== undefined) {
      const fn = sanitizeString(body.firstName, 80);
      if (!fn) return apiError(422, 'firstName cannot be empty');
      updateData.firstName = fn;
    }
    if (body.lastName !== undefined) {
      const ln = sanitizeString(body.lastName, 80);
      if (!ln) return apiError(422, 'lastName cannot be empty');
      updateData.lastName = ln;
    }
    if (body.phone !== undefined) updateData.phone = sanitizeString(body.phone, 40);
    if (body.address !== undefined) updateData.address = sanitizeString(body.address, 200);
    if (body.position !== undefined) updateData.position = sanitizeString(body.position, 100);
    if (body.academicRank !== undefined) updateData.academicRank = sanitizeString(body.academicRank, 80);
    if (body.specialization !== undefined) updateData.specialization = sanitizeString(body.specialization, 120);
    if (body.experience !== undefined) updateData.experience = sanitizeString(body.experience, 80);
    if (body.experienceYears !== undefined && body.experienceYears !== null && body.experienceYears !== '') {
      const yrs = Number(body.experienceYears);
      if (!Number.isFinite(yrs) || yrs < 0 || yrs > 80) {
        return apiError(422, 'experienceYears must be between 0 and 80');
      }
      updateData.experienceYears = yrs;
    }

    if (body.employeeCategory !== undefined) {
      if (body.employeeCategory === '' || body.employeeCategory === null) {
        updateData.employeeCategory = undefined;
      } else {
        if (!VALID_EMPLOYEE_CATEGORIES.includes(body.employeeCategory)) {
          return apiError(422, 'Invalid employeeCategory');
        }
        updateData.employeeCategory = body.employeeCategory;
      }
    }

    if (body.employmentType !== undefined) {
      if (body.employmentType === '' || body.employmentType === null) {
        updateData.employmentType = undefined;
      } else {
        if (!VALID_EMPLOYMENT_TYPES.includes(body.employmentType)) {
          return apiError(422, 'Invalid employmentType');
        }
        updateData.employmentType = body.employmentType;
      }
    }

    if (body.employmentStatus !== undefined) {
      if (!VALID_EMPLOYMENT_STATUSES.includes(body.employmentStatus)) {
        return apiError(422, 'Invalid employmentStatus');
      }
      if (id === auth.user._id.toString() && ['terminated', 'retired', 'suspended', 'inactive'].includes(body.employmentStatus)) {
        return apiError(400, 'Cannot suspend or terminate your own active administrator session');
      }
      updateData.employmentStatus = body.employmentStatus;
      // Terminated, retired, or suspended employment must also deactivate login access
      if (['terminated', 'retired', 'suspended', 'inactive'].includes(body.employmentStatus)) {
        updateData.isActive = false;
        shouldBumpTokenVersion = true;
      }
    }

    if (body.hireDate !== undefined) {
      if (!body.hireDate) updateData.hireDate = null;
      else {
        const d = new Date(body.hireDate);
        if (Number.isNaN(d.getTime())) return apiError(400, 'Invalid hireDate');
        updateData.hireDate = d;
      }
    }

    if (body.endDate !== undefined) {
      if (!body.endDate) updateData.endDate = null;
      else {
        const d = new Date(body.endDate);
        if (Number.isNaN(d.getTime())) return apiError(400, 'Invalid endDate');
        updateData.endDate = d;
      }
    }

    const effectiveHire = updateData.hireDate !== undefined ? updateData.hireDate : target.hireDate;
    const effectiveEnd = updateData.endDate !== undefined ? updateData.endDate : target.endDate;
    if (effectiveHire && effectiveEnd && effectiveEnd < effectiveHire) {
      return apiError(422, 'Employment endDate cannot precede hireDate');
    }

    if (Array.isArray(body.skills)) {
      updateData.skills = body.skills.map((s) => sanitizeString(String(s), 60)).filter(Boolean).slice(0, 30);
    }

    if (Array.isArray(body.qualifications)) {
      updateData.qualifications = body.qualifications.slice(0, 20).map((q) => ({
        degree: sanitizeString(q?.degree || '', 80),
        field: sanitizeString(q?.field || '', 120),
        institution: sanitizeString(q?.institution || '', 160),
        graduationYear: q?.graduationYear ? Number(q.graduationYear) : undefined,
      }));
    }

    if (Array.isArray(body.certifications)) {
      updateData.certifications = body.certifications
        .filter((c) => c?.name)
        .slice(0, 20)
        .map((c) => ({
          name: sanitizeString(c.name, 120),
          issuer: sanitizeString(c.issuer || '', 120),
          issuedDate: c.issuedDate && !Number.isNaN(new Date(c.issuedDate).getTime()) ? new Date(c.issuedDate) : undefined,
          expiryDate: c.expiryDate && !Number.isNaN(new Date(c.expiryDate).getTime()) ? new Date(c.expiryDate) : undefined,
        }));
    }

    if (body.emergencyContact && typeof body.emergencyContact === 'object') {
      updateData.emergencyContact = {
        name: sanitizeString(body.emergencyContact.name || '', 120),
        relation: sanitizeString(body.emergencyContact.relation || '', 60),
        contact: sanitizeString(body.emergencyContact.contact || '', 80),
        occupation: sanitizeString(body.emergencyContact.occupation || '', 80),
      };
    }

    if (body.administrativeMetadata && typeof body.administrativeMetadata === 'object') {
      const dob = body.administrativeMetadata.dateOfBirth;
      updateData.administrativeMetadata = {
        gender: sanitizeString(body.administrativeMetadata.gender || '', 30),
        dateOfBirth: dob && !Number.isNaN(new Date(dob).getTime()) ? new Date(dob) : undefined,
        country: sanitizeString(body.administrativeMetadata.country || '', 80),
        region: sanitizeString(body.administrativeMetadata.region || '', 80),
        level: sanitizeString(body.administrativeMetadata.level || '', 60),
      };
    }

    if (body.role !== undefined) {
      if (!VALID_ROLES.includes(body.role)) return apiError(422, 'Invalid role');
      if (id === auth.user._id.toString() && body.role !== 'admin') {
        return apiError(400, 'Cannot demote your own admin account');
      }
      if (body.role !== target.role) shouldBumpTokenVersion = true;
      updateData.role = body.role;
    }

    if (body.permissions !== undefined) {
      if (!Array.isArray(body.permissions)) return apiError(422, 'permissions must be an array');
      const invalid = body.permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalid.length > 0) return apiError(422, `Invalid permissions: ${invalid.join(', ')}`);
      updateData.permissions = body.permissions;
      shouldBumpTokenVersion = true;
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') return apiError(422, 'isActive must be boolean');
      if (id === auth.user._id.toString() && body.isActive === false) {
        return apiError(400, 'Cannot deactivate your own account');
      }
      const resultingEmpStatus = updateData.employmentStatus || target.employmentStatus;
      if (body.isActive && ['terminated', 'retired', 'suspended'].includes(resultingEmpStatus)) {
        return apiError(422, `Cannot activate login account while employmentStatus is "${resultingEmpStatus}"`);
      }
      updateData.isActive = body.isActive;
      if (body.isActive && target.approvalStatus !== 'approved') {
        updateData.approvalStatus = 'approved';
        updateData.approvedBy = auth.user._id;
        updateData.approvedAt = new Date();
      }
      if (!body.isActive) shouldBumpTokenVersion = true;
    }

    if (shouldBumpTokenVersion) {
      updateData.tokenVersion = (target.tokenVersion ?? 0) + 1;
    }

    const updated = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    )
      .select('-password')
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email employeeId');

    const auditAction =
      updateData.employmentStatus && updateData.employmentStatus !== prevEmploymentStatus
        ? 'EMPLOYMENT_STATUS_CHANGED'
        : updateData.role && updateData.role !== target.role
        ? 'ROLE_CHANGED'
        : 'USER_UPDATED';

    await recordAudit({
      actor: auth.user,
      action: auditAction,
      targetEntity: 'User',
      targetId: updated._id,
      summary: `Admin updated HR profile for ${updated.employeeId || updated._id}`,
      changes: { updatedFields: Object.keys(updateData), employmentStatus: updated.employmentStatus },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'Employee record updated successfully',
      employee: updated,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
