import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();
    
    const departments = await Department.find({ isActive: true })
      .populate('employees', 'firstName lastName email employeeId position');

    return NextResponse.json({
      success: true,
      departments: departments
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

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
    const description = typeof body?.description === 'string' ? body.description.trim() : '';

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

    const newDepartment = new Department({
      name,
      code,
      description,
      isActive: true,
    });

    await newDepartment.save();

    return NextResponse.json(
      {
        success: true,
        message: 'Department created successfully',
        department: newDepartment,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
