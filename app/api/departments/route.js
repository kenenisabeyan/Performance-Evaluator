import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

// GET all departments (authenticated users)
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const isActive = searchParams.get('isActive');

    const query = {};
    if (isActive === 'true' || isActive === 'false') {
      query.isActive = isActive === 'true';
    }

    const departments = await Department.find(query)
      .populate('manager', 'firstName lastName email')
      .populate('employees', 'firstName lastName email employeeId')
      .sort({ name: 1 });

    return NextResponse.json(departments);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new department (admin only)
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
    const manager = body?.manager;

    if (!name || !code) {
      return apiError(400, 'Department name and code are required');
    }

    await connectDB();

    const existingDept = await Department.findOne({
      $or: [{ name }, { code }],
    }).select('_id');

    if (existingDept) {
      return apiError(409, 'Department with this name or code already exists');
    }

    if (manager) {
      if (!isValidObjectId(String(manager))) return apiError(400, 'Invalid manager ID');
      const managerExists = await User.findById(manager).select('_id');
      if (!managerExists) {
        return apiError(404, 'Manager not found');
      }
    }

    const department = new Department({
      name,
      code,
      description,
      manager,
    });

    await department.save();

    const populatedDept = await Department.findById(department._id).populate(
      'manager',
      'firstName lastName email'
    );

    return NextResponse.json(populatedDept, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
