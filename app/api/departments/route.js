import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { parsePagination } from '@/lib/pagination';
import { isValidObjectId, sanitizeString, VALID_UNIT_TYPES } from '@/lib/validation';

// GET organizational units (authenticated users; minimal directory projection)
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const isActive = searchParams.get('isActive');
    const { limit, skip } = parsePagination(searchParams, { defaultLimit: 50, maxLimit: 200 });

    const query = {};
    if (isActive === 'true' || isActive === 'false') {
      query.isActive = isActive === 'true';
    } else {
      query.isActive = true;
    }

    const departments = await Department.find(query)
      .select('name code unitType parentUnit description isActive manager')
      .populate('parentUnit', 'name code unitType')
      .populate('manager', 'firstName lastName')
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit);

    return NextResponse.json(departments);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new organizational unit (admin only)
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
      return apiError(422, 'Invalid unitType');
    }

    await connectDB();

    const existingDept = await Department.findOne({
      $or: [{ name }, { code }],
    }).select('_id');

    if (existingDept) {
      return apiError(409, 'Department with this name or code already exists');
    }

    if (parentUnit) {
      if (!isValidObjectId(String(parentUnit))) return apiError(400, 'Invalid parentUnit ID');
      const parentDoc = await Department.findById(parentUnit).select('_id isActive');
      if (!parentDoc || !parentDoc.isActive) {
        return apiError(404, 'Parent unit not found or inactive');
      }
    }

    if (manager) {
      if (!isValidObjectId(String(manager))) return apiError(400, 'Invalid manager ID');
      const managerExists = await User.findById(manager).select('_id isActive');
      if (!managerExists || !managerExists.isActive) {
        return apiError(404, 'Manager not found or inactive');
      }
    }

    const department = new Department({
      name,
      code,
      unitType,
      parentUnit: parentUnit || null,
      description,
      manager: manager || undefined,
    });

    await department.save();

    await recordAudit({
      actor: auth.user,
      action: 'DEPARTMENT_CREATED',
      targetEntity: 'Department',
      targetId: department._id,
      summary: `Created ${unitType} ${name} (${code})`,
      changes: { name, code, unitType, parentUnit, manager },
      correlationId: getCorrelationId(request),
    });

    const populatedDept = await Department.findById(department._id)
      .populate('parentUnit', 'name code unitType')
      .populate('manager', 'firstName lastName email');

    return NextResponse.json(populatedDept, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
