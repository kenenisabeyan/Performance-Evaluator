import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { parsePagination } from '@/lib/pagination';
import { isValidObjectId, sanitizeString, VALID_UNIT_TYPES } from '@/lib/validation';

export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get('includeInactive') === 'true';
    const unitType = searchParams.get('unitType');
    const parentUnit = searchParams.get('parentUnit');
    const { page, limit, skip } = parsePagination(searchParams, { defaultLimit: 50, maxLimit: 200 });

    const query = includeInactive ? {} : { isActive: true };
    if (unitType) {
      if (!VALID_UNIT_TYPES.includes(unitType)) return apiError(400, 'Invalid unitType');
      query.unitType = unitType;
    }
    if (parentUnit) {
      if (parentUnit === 'root') query.parentUnit = null;
      else if (!isValidObjectId(parentUnit)) return apiError(400, 'Invalid parentUnit ID');
      else query.parentUnit = parentUnit;
    }

    const [departments, total] = await Promise.all([
      Department.find(query)
        .populate('parentUnit', 'name code unitType')
        .populate('manager', 'firstName lastName email employeeId')
        .populate('employees', 'firstName lastName email employeeId position')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
      Department.countDocuments(query),
    ]);

    return NextResponse.json({
      success: true,
      departments,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const name = sanitizeString(body?.name, 120);
    const code = sanitizeString(body?.code, 20).toUpperCase();
    const description = sanitizeString(body?.description, 500);
    const unitType = body?.unitType ? sanitizeString(body.unitType, 40) : 'department';
    const parentUnit = body?.parentUnit || null;
    const manager = body?.manager || null;

    if (!name || !code) {
      return apiError(400, 'Department name and code are required');
    }

    if (!VALID_UNIT_TYPES.includes(unitType)) {
      return apiError(422, 'Invalid organizational unitType');
    }

    await connectDB();

    const existingDept = await Department.findOne({
      $or: [{ name }, { code }],
    }).select('_id');

    if (existingDept) {
      return apiError(409, 'Department with this name or code already exists');
    }

    if (parentUnit) {
      if (!isValidObjectId(String(parentUnit))) {
        return apiError(400, 'Invalid parentUnit ID');
      }
      const parentDoc = await Department.findById(parentUnit).select('_id isActive');
      if (!parentDoc || !parentDoc.isActive) {
        return apiError(404, 'Parent organizational unit not found or inactive');
      }
    }

    if (manager) {
      if (!isValidObjectId(String(manager))) {
        return apiError(400, 'Invalid manager ID');
      }
      const mgrDoc = await User.findById(manager).select('_id isActive');
      if (!mgrDoc || !mgrDoc.isActive) {
        return apiError(404, 'Manager user not found or inactive');
      }
    }

    const newDepartment = new Department({
      name,
      code,
      unitType,
      parentUnit: parentUnit || null,
      manager: manager || undefined,
      description,
      isActive: true,
    });

    await newDepartment.save();

    await recordAudit({
      actor: auth.user,
      action: 'DEPARTMENT_CREATED',
      targetEntity: 'Department',
      targetId: newDepartment._id,
      summary: `Created ${unitType} ${name} (${code})`,
      changes: { name, code, unitType, parentUnit, manager },
      correlationId: getCorrelationId(request),
    });

    const populated = await Department.findById(newDepartment._id)
      .populate('parentUnit', 'name code unitType')
      .populate('manager', 'firstName lastName email employeeId');

    return NextResponse.json(
      {
        success: true,
        message: 'Department created successfully',
        department: populated,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
