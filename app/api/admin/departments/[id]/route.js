import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Department from '@/models/Department';
import Team from '@/models/Team';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { isValidObjectId, sanitizeString, VALID_UNIT_TYPES } from '@/lib/validation';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid department ID');
    }

    await connectDB();

    const [department, subordinateUnits] = await Promise.all([
      Department.findById(id)
        .populate('parentUnit', 'name code unitType')
        .populate('manager', 'firstName lastName email employeeId')
        .populate('employees', 'firstName lastName email employeeId position role isActive'),
      Department.find({ parentUnit: id })
        .select('name code unitType isActive manager')
        .populate('manager', 'firstName lastName email'),
    ]);

    if (!department) {
      return apiError(404, 'Department not found');
    }

    return NextResponse.json({
      success: true,
      department,
      subordinateUnits,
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

    const { name, code, description, isActive, unitType, parentUnit, manager } = body || {};

    await connectDB();

    const department = await Department.findById(id);
    if (!department) {
      return apiError(404, 'Department not found');
    }

    if (name || code) {
      const existingDept = await Department.findOne({
        $and: [
          { _id: { $ne: id } },
          {
            $or: [
              { name: name ? sanitizeString(name, 120) : department.name },
              { code: code ? sanitizeString(code, 20).toUpperCase() : department.code },
            ],
          },
        ],
      }).select('_id');

      if (existingDept) {
        return apiError(409, 'Department with this name or code already exists');
      }
    }

    if (unitType !== undefined && !VALID_UNIT_TYPES.includes(unitType)) {
      return apiError(422, 'Invalid organizational unitType');
    }

    if (parentUnit !== undefined && parentUnit !== null && parentUnit !== '') {
      const parentIdStr = String(parentUnit);
      if (!isValidObjectId(parentIdStr)) {
        return apiError(400, 'Invalid parentUnit ID');
      }
      if (parentIdStr === id) {
        return apiError(422, 'An organizational unit cannot be its own parent');
      }
      const parentDoc = await Department.findById(parentIdStr).select('_id ancestors isActive');
      if (!parentDoc) {
        return apiError(404, 'Parent organizational unit not found');
      }
      if (!parentDoc.isActive) {
        return apiError(422, 'Cannot assign an inactive organizational unit as parent');
      }
      const parentAncestors = (parentDoc.ancestors || []).map((a) => a.toString());
      if (parentAncestors.includes(id)) {
        return apiError(422, 'Circular organizational hierarchy detected');
      }
    }

    if (manager !== undefined && manager !== null && manager !== '') {
      if (!isValidObjectId(String(manager))) {
        return apiError(400, 'Invalid manager ID');
      }
      const mgrDoc = await User.findById(manager).select('_id isActive');
      if (!mgrDoc || !mgrDoc.isActive) {
        return apiError(404, 'Manager user not found or inactive');
      }
    }

    const prevState = {
      name: department.name,
      code: department.code,
      unitType: department.unitType,
      parentUnit: toIdString(department.parentUnit),
      manager: toIdString(department.manager),
      isActive: department.isActive,
    };

    if (name) department.name = sanitizeString(name, 120);
    if (code) department.code = sanitizeString(code, 20).toUpperCase();
    if (description !== undefined) department.description = sanitizeString(description, 500);
    if (unitType !== undefined) department.unitType = unitType;
    if (parentUnit !== undefined) department.parentUnit = parentUnit || null;
    if (manager !== undefined) department.manager = manager || null;
    if (typeof isActive === 'boolean') {
      if (isActive === false && department.isActive !== false) {
        const [activeEmpCount, activeChildrenCount, activeTeamsCount] = await Promise.all([
          User.countDocuments({ department: id, isActive: true }),
          Department.countDocuments({ parentUnit: id, isActive: true }),
          Team.countDocuments({ department: id, isActive: true }),
        ]);
        if (activeEmpCount > 0) {
          return apiError(400, `Cannot deactivate department. It has ${activeEmpCount} active employee(s) assigned.`);
        }
        if (activeChildrenCount > 0) {
          return apiError(400, `Cannot deactivate organizational unit with ${activeChildrenCount} active child unit(s).`);
        }
        if (activeTeamsCount > 0) {
          return apiError(400, `Cannot deactivate organizational unit with ${activeTeamsCount} active team(s).`);
        }
        department.effectiveTo = new Date();
      } else if (isActive === true && department.isActive === false) {
        department.effectiveTo = null;
      }
      department.isActive = isActive;
    }

    await department.save();

    // Cascade-recompute ancestors for any descendants when parentUnit changes
    if (prevState.parentUnit !== toIdString(department.parentUnit)) {
      const descendants = await Department.find({ ancestors: department._id }).select('_id parentUnit');
      if (descendants.length > 0) {
        const allDepts = await Department.find({}).select('_id parentUnit');
        const parentMap = new Map(allDepts.map((d) => [d._id.toString(), toIdString(d.parentUnit)]));
        for (const desc of descendants) {
          const chain = [];
          let curr = parentMap.get(desc._id.toString());
          const guard = new Set();
          while (curr && !guard.has(curr)) {
            guard.add(curr);
            chain.unshift(curr);
            curr = parentMap.get(curr);
          }
          await Department.updateOne({ _id: desc._id }, { $set: { ancestors: chain } });
        }
      }
    }

    await recordAudit({
      actor: auth.user,
      action: 'DEPARTMENT_UPDATED',
      targetEntity: 'Department',
      targetId: department._id,
      summary: `Updated organizational unit ${department.name} (${department.code})`,
      changes: {
        before: prevState,
        after: {
          name: department.name,
          code: department.code,
          unitType: department.unitType,
          parentUnit: toIdString(department.parentUnit),
          manager: toIdString(department.manager),
          isActive: department.isActive,
        },
      },
      correlationId: getCorrelationId(request),
    });

    const populated = await Department.findById(department._id)
      .populate('parentUnit', 'name code unitType')
      .populate('manager', 'firstName lastName email employeeId');

    return NextResponse.json({
      success: true,
      message: 'Department updated successfully',
      department: populated,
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

    const department = await Department.findById(id).select('_id name code');
    if (!department) {
      return apiError(404, 'Department not found');
    }

    const employeeCount = await User.countDocuments({ department: id, isActive: true });
    if (employeeCount > 0) {
      return apiError(400, `Cannot delete department. It has ${employeeCount} active employee(s) assigned.`);
    }

    const activeChildrenCount = await Department.countDocuments({ parentUnit: id, isActive: true });
    if (activeChildrenCount > 0) {
      return apiError(400, `Cannot deactivate organizational unit with ${activeChildrenCount} active child unit(s).`);
    }

    const activeTeamsCount = await Team.countDocuments({ department: id, isActive: true });
    if (activeTeamsCount > 0) {
      return apiError(400, `Cannot deactivate organizational unit with ${activeTeamsCount} active team(s).`);
    }

    await Department.findByIdAndUpdate(id, {
      $set: { isActive: false, effectiveTo: new Date() },
    });

    await recordAudit({
      actor: auth.user,
      action: 'DEPARTMENT_DEACTIVATED',
      targetEntity: 'Department',
      targetId: department._id,
      summary: `Deactivated organizational unit ${department.name} (${department.code})`,
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'Department deactivated successfully',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
