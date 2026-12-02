import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid department ID');
    }

    await connectDB();

    const department = await Department.findById(id).populate(
      'employees',
      'firstName lastName email employeeId position role'
    );

    if (!department) {
      return apiError(404, 'Department not found');
    }

    return NextResponse.json({
      success: true,
      department,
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
      return apiError(400, 'Invalid department ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { name, code, description, isActive } = body || {};

    await connectDB();

    const department = await Department.findById(id);
    if (!department) {
      return apiError(404, 'Department not found');
    }

    if (name || code) {
      const existingDept = await Department.findOne({
        $and: [
          { _id: { $ne: id } },
          { $or: [{ name: name || department.name }, { code: code ? String(code).toUpperCase() : department.code }] },
        ],
      }).select('_id');

      if (existingDept) {
        return apiError(409, 'Department with this name or code already exists');
      }
    }

    const updateData = {};
    if (name) updateData.name = sanitizeString(name, 120);
    if (code) updateData.code = sanitizeString(code, 20).toUpperCase();
    if (description !== undefined) updateData.description = sanitizeString(description, 500);
    if (typeof isActive === 'boolean') updateData.isActive = isActive;

    const updatedDepartment = await Department.findByIdAndUpdate(id, { $set: updateData }, { new: true, runValidators: true });

    return NextResponse.json({
      success: true,
      message: 'Department updated successfully',
      department: updatedDepartment,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid department ID');
    }

    await connectDB();

    const department = await Department.findById(id).select('_id');
    if (!department) {
      return apiError(404, 'Department not found');
    }

    const employeeCount = await User.countDocuments({ department: id });
    if (employeeCount > 0) {
      return apiError(400, `Cannot delete department. It has ${employeeCount} employee(s) assigned.`);
    }

    await Department.findByIdAndUpdate(id, { $set: { isActive: false } });

    return NextResponse.json({
      success: true,
      message: 'Department deactivated successfully',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
