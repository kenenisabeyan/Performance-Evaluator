import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Task from '@/models/Task';
import User from '@/models/User';
import Team from '@/models/Team';
import Department from '@/models/Department';
import { apiError, assertTeamScope, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { parsePagination } from '@/lib/pagination';
import { escapeRegex, isValidObjectId, sanitizeString } from '@/lib/validation';

const ALLOWED_TASK_SORT_FIELDS = new Set(['createdAt', 'dueDate', 'title', 'status', 'priority']);

// GET tasks based on user role, team scope, and permissions
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const category = searchParams.get('category');
    const priority = searchParams.get('priority');
    const assignedTo = searchParams.get('assignedTo');
    const team = searchParams.get('team');
    const department = searchParams.get('department');
    const searchRaw = searchParams.get('search') ?? searchParams.get('q') ?? '';
    const searchTerm = sanitizeString(searchRaw, 100);
    const paginated = searchParams.get('paginated') === 'true';
    const sortByRaw = searchParams.get('sortBy') || 'createdAt';
    const sortOrderRaw = searchParams.get('sortOrder') || 'desc';
    const sortBy = ALLOWED_TASK_SORT_FIELDS.has(sortByRaw) ? sortByRaw : 'createdAt';
    const sortOrder = sortOrderRaw === 'asc' ? 1 : -1;

    const { page, limit, skip } = parsePagination(searchParams, {
      defaultLimit: paginated ? 10 : 100,
      maxLimit: 200,
    });

    const query = { isActive: true };

    if (status) {
      if (!['pending', 'in_progress', 'completed', 'cancelled'].includes(status)) {
        return apiError(400, 'Invalid task status');
      }
      query.status = status;
    }
    if (category) {
      if (!['self_evaluation', 'peer_evaluation', 'other'].includes(category)) {
        return apiError(400, 'Invalid task category');
      }
      query.category = category;
    }
    if (priority) {
      if (!['low', 'medium', 'high', 'urgent'].includes(priority)) {
        return apiError(400, 'Invalid task priority');
      }
      query.priority = priority;
    }
    if (assignedTo) {
      if (!isValidObjectId(assignedTo)) return apiError(400, 'Invalid assignedTo ID');
      query.assignedTo = assignedTo;
    }
    if (team) {
      if (!isValidObjectId(team)) return apiError(400, 'Invalid team ID');
      query.team = team;
    }
    if (department) {
      if (!isValidObjectId(department)) return apiError(400, 'Invalid department ID');
      query.department = department;
    }

    const actor = auth.user;
    if (actor.role === 'employee') {
      const actorTeamId = toIdString(actor.team);
      if (team && (!actorTeamId || team !== actorTeamId)) {
        return apiError(403, 'Access denied outside your team scope');
      }
      // Employees may view their own tasks OR peer_evaluation criteria for teammates in the same team
      if (category === 'peer_evaluation' && assignedTo && assignedTo !== toIdString(actor._id)) {
        if (!actorTeamId) return apiError(403, 'Forbidden');
        const target = await User.findById(assignedTo).select('team');
        if (!target || toIdString(target.team) !== actorTeamId) {
          return apiError(403, 'Cannot view tasks outside your team');
        }
        query.team = actorTeamId;
      } else {
        query.assignedTo = actor._id;
      }
    } else if (actor.role === 'team-leader') {
      const actorTeamId = toIdString(actor.team);
      if (!actorTeamId) {
        return apiError(403, 'Team leader has no assigned team');
      }
      if (team && team !== actorTeamId) {
        return apiError(403, 'Access denied outside your team scope');
      }
      const actorDeptId = toIdString(actor.department);
      if (department && actorDeptId && department !== actorDeptId) {
        return apiError(403, 'Access denied outside your department scope');
      }
      query.team = actorTeamId;
    }

    if (searchTerm) {
      const rx = new RegExp(escapeRegex(searchTerm), 'i');
      const userSearchFilter = {
        $or: [
          { firstName: rx },
          { lastName: rx },
          { email: rx },
          { employeeId: rx },
        ],
      };
      if (actor.role === 'team-leader') {
        userSearchFilter.team = query.team;
      } else if (actor.role === 'employee') {
        userSearchFilter._id = query.assignedTo;
      } else if (query.team) {
        userSearchFilter.team = query.team;
      }

      const matchingAssignees = await User.find(userSearchFilter).select('_id').limit(50).lean();
      const searchClauses = [
        { title: rx },
        { description: rx },
        { category: rx },
        { priority: rx },
        { status: rx },
        { 'evaluationCriteria.criterion': rx },
      ];
      if (matchingAssignees.length > 0) {
        searchClauses.push({ assignedTo: { $in: matchingAssignees.map((u) => u._id) } });
      }
      query.$or = searchClauses;
    }

    const baseFind = Task.find(query)
      .populate('assignedTo', 'firstName lastName email employeeId')
      .populate('assignedBy', 'firstName lastName email')
      .populate('team', 'name code')
      .populate('department', 'name code')
      .sort({ [sortBy]: sortOrder });

    if (paginated) {
      const [tasks, total] = await Promise.all([
        baseFind.skip(skip).limit(limit),
        Task.countDocuments(query),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      return NextResponse.json({
        items: tasks,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1,
        },
      });
    }

    const tasks = await baseFind.limit(limit);
    return NextResponse.json(tasks);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new task (admin or team-leader within their team)
export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const {
      title,
      description,
      assignedTo,
      team,
      department,
      priority,
      category,
      dueDate,
      evaluationCriteria,
    } = body || {};

    if (!sanitizeString(title, 200) || !sanitizeString(description, 2000)) {
      return apiError(400, 'Title and description are required');
    }

    if (!assignedTo || !isValidObjectId(String(assignedTo))) {
      return apiError(400, 'Valid assignedTo user ID is required');
    }

    if (!['self_evaluation', 'peer_evaluation', 'other'].includes(category)) {
      return apiError(422, 'Invalid task category');
    }

    await connectDB();

    const assignedUser = await User.findById(assignedTo).select('_id team department');
    if (!assignedUser) {
      return apiError(404, 'Assigned user not found');
    }

    if (auth.user.role === 'team-leader') {
      const scope = assertTeamScope(auth.user, assignedUser.team);
      if (!scope.ok) return scope.response;
      if (team && String(team) !== toIdString(auth.user.team)) {
        return apiError(403, 'Access denied outside your team scope');
      }
      if (department && toIdString(auth.user.department) && String(department) !== toIdString(auth.user.department)) {
        return apiError(403, 'Access denied outside your department scope');
      }
    }

    if (team) {
      if (!isValidObjectId(String(team))) return apiError(400, 'Invalid team ID');
      const teamExists = await Team.findById(team).select('_id');
      if (!teamExists) return apiError(404, 'Team not found');
    }

    if (department) {
      if (!isValidObjectId(String(department))) return apiError(400, 'Invalid department ID');
      const deptExists = await Department.findById(department).select('_id');
      if (!deptExists) return apiError(404, 'Department not found');
    }

    const scopedTeam =
      auth.user.role === 'team-leader' ? auth.user.team : team || assignedUser.team;
    const scopedDepartment =
      auth.user.role === 'team-leader'
        ? auth.user.department || assignedUser.department
        : department || assignedUser.department;

    const task = new Task({
      title: sanitizeString(title, 200),
      description: sanitizeString(description, 2000),
      assignedTo: assignedUser._id,
      assignedBy: auth.user._id, // Derived from authenticated session
      team: scopedTeam,
      department: scopedDepartment,
      priority,
      category,
      dueDate,
      evaluationCriteria,
    });

    await task.save();

    const populatedTask = await Task.findById(task._id)
      .populate('assignedTo', 'firstName lastName email employeeId')
      .populate('assignedBy', 'firstName lastName email')
      .populate('team', 'name code')
      .populate('department', 'name code');

    return NextResponse.json(populatedTask, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
