import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { apiError, handleApiError } from '@/lib/authz';
import {
  getDefaultPermissionsForRole,
  isValidEmail,
  sanitizeString,
  validatePasswordStrength,
} from '@/lib/validation';
import {
  checkDistributedRateLimit,
  getAccountRateLimitKey,
  getClientKey,
  resolveRateLimitMax,
} from '@/lib/rateLimit';

const REGISTER_WINDOW_MS = 15 * 60 * 1000;

async function generateUniqueEmployeeId() {
  const count = await User.countDocuments();
  const baseCandidate = `EMP${String(count + 1).padStart(3, '0')}`;
  const exists = await User.exists({ employeeId: baseCandidate });
  if (!exists) return baseCandidate;

  // Fallback to collision-free suffix for concurrent registrations
  return `EMP${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export async function POST(request) {
  try {
    const ipRate = await checkDistributedRateLimit(getClientKey(request, 'auth:register'), {
      windowMs: REGISTER_WINDOW_MS,
      max: resolveRateLimitMax(
        process.env.AUTH_REGISTER_IP_MAX_ATTEMPTS ?? process.env.AUTH_REGISTER_MAX_ATTEMPTS,
        30
      ),
    });
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(ipRate.retryAfterSeconds) } }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const firstName = sanitizeString(body?.firstName, 80);
    const lastName = sanitizeString(body?.lastName, 80);
    const email = sanitizeString(body?.email, 160).toLowerCase();
    const password = typeof body?.password === 'string' ? body.password : '';
    const requestedRole = body?.role;

    if (!firstName || !lastName || !email || !password) {
      return apiError(400, 'Missing required fields: firstName, lastName, email, password');
    }

    if (!isValidEmail(email)) {
      return apiError(422, 'Invalid email format');
    }

    // Apply SHA-256 normalized-email throttle before role/DB checks to preserve anti-enumeration
    const accountRate = await checkDistributedRateLimit(
      getAccountRateLimitKey('auth:register', email),
      {
        windowMs: REGISTER_WINDOW_MS,
        max: resolveRateLimitMax(
          process.env.AUTH_REGISTER_ACCOUNT_MAX_ATTEMPTS ?? process.env.AUTH_REGISTER_MAX_ATTEMPTS,
          5
        ),
      }
    );
    if (!accountRate.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(accountRate.retryAfterSeconds) } }
      );
    }

    if (requestedRole !== undefined && requestedRole !== null && requestedRole !== 'employee') {
      return apiError(403, 'Unauthorized role assignment during registration');
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError(422, pwCheck.message);
    }

    await connectDB();

    const existingUser = await User.findOne({ email }).select('_id');
    if (existingUser) {
      return apiError(409, 'User with this email already exists');
    }

    // Retry only on employeeId collision; email duplicate always yields 409
    let createdUser = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const employeeId = await generateUniqueEmployeeId();
      try {
        const newUser = new User({
          firstName,
          lastName,
          email,
          password, // Hashed exactly once by User pre('save') hook
          role: 'employee',
          position: 'Employee',
          employeeId,
          isActive: false,
          approvalStatus: 'pending',
          permissions: getDefaultPermissionsForRole('employee'),
        });
        createdUser = await newUser.save();
        break;
      } catch (err) {
        if (err?.code === 11000 && err?.keyPattern?.employeeId && attempt < 2) {
          continue;
        }
        if (err?.code === 11000) {
          return apiError(409, 'User with this email or employee ID already exists');
        }
        throw err;
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Registration successful. Account pending admin approval.',
        user: {
          id: createdUser._id.toString(),
          employeeId: createdUser.employeeId,
          email: createdUser.email,
          role: createdUser.role,
          isActive: createdUser.isActive,
          approvalStatus: createdUser.approvalStatus,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
