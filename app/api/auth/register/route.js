import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import bcrypt from 'bcryptjs';

export async function POST(request) {
  try {
    const { firstName, lastName, email, password, role } = await request.json();

    if (!firstName || !lastName || !email || !password) {
      return NextResponse.json({ 
        error: 'Missing required fields: firstName, lastName, email, password' 
      }, { status: 400 });
    }

    await connectDB();

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return NextResponse.json({ error: 'User with this email already exists' }, { status: 400 });
    }

    // Generate employee ID
    const employeeCount = await User.countDocuments();
    const employeeId = `EMP${String(employeeCount + 1).padStart(3, '0')}`;

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Set default permissions based on role
    let permissions = ['evaluate_self', 'evaluate_peer'];

    // Create new user
    const newUser = new User({
      firstName,
      lastName,
      email: email.toLowerCase(),
      password: hashedPassword,
      role: 'employee', // Always force 'employee' for public registration
      position: 'Employee', // Default position
      employeeId: employeeId,
      isActive: false, // Must be approved by admin
      permissions: permissions,
    });

    await newUser.save();

    return NextResponse.json({
      success: true,
      message: 'Registration successful. Account pending admin approval.'
    }, { status: 201 });

  } catch (error) {
    console.error('Public registration error:', error);
    return NextResponse.json({ 
      error: 'Internal server error',
    }, { status: 500 });
  }
}
