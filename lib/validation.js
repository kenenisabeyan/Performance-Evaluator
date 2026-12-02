import mongoose from 'mongoose';

export function isValidObjectId(id) {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Enforces baseline password complexity for new registrations and password updates.
 * Existing seeded/migrated passwords are not retroactively invalidated.
 */
export function validatePasswordStrength(password) {
  if (typeof password !== 'string') {
    return { valid: false, message: 'Password must be a string' };
  }
  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password must not exceed 128 characters' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      message: 'Password must include uppercase, lowercase, and numeric characters',
    };
  }
  return { valid: true };
}

export function sanitizeString(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const VALID_ROLES = ['admin', 'team-leader', 'employee'];

export const VALID_EMPLOYEE_CATEGORIES = [
  'academic',
  'administrative',
  'technical',
  'management',
  'other',
];

export const VALID_EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'temporary',
];

export const VALID_EMPLOYMENT_STATUSES = [
  'active',
  'on_leave',
  'suspended',
  'terminated',
  'retired',
  'inactive',
];

export const VALID_UNIT_TYPES = [
  'university',
  'college',
  'school',
  'institute',
  'faculty',
  'directorate',
  'department',
  'administrative_office',
  'section',
  'team',
];

export const VALID_PERMISSIONS = [
  'create_task',
  'edit_task',
  'delete_task',
  'evaluate_peer',
  'evaluate_self',
  'manage_users',
  'manage_departments',
  'approve_results',
  'view_reports',
];

export function getDefaultPermissionsForRole(role) {
  switch (role) {
    case 'admin':
      return ['manage_users', 'manage_departments', 'approve_results', 'view_reports'];
    case 'team-leader':
      return ['create_task', 'edit_task', 'evaluate_peer', 'evaluate_self', 'view_reports'];
    case 'employee':
      return ['evaluate_self', 'evaluate_peer'];
    default:
      return ['evaluate_self'];
  }
}
