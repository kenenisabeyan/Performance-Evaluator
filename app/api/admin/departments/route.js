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

    const body = await request.json();
    const { name, code, description } = body;

    if (!name || !code) {
      return NextResponse.json({ 
        error: 'Department name and code are required' 
      }, { status: 400 });
    }

    await connectDB();

    // Check if department already exists
    const existingDept = await Department.findOne({ 
      $or: [{ name: name }, { code: code }] 
    });
    
    if (existingDept) {
      return NextResponse.json({ 
        error: 'Department with this name or code already exists' 
      }, { status: 400 });
    }

    // Create new department
    const newDepartment = new Department({
      name,
      code,
      description: description || '',
      isActive: true
    });

    await newDepartment.save();

    return NextResponse.json({
      success: true,
      message: 'Department created successfully',
      department: newDepartment
    });

  } catch (error) {
    console.error('Department creation error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
