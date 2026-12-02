import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB

const ALLOWED_MIME_MAP = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function detectImageExtension(buffer) {
  if (!buffer || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export class UploadValidationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Validates image size, MIME type, and magic-byte header, then stores the file
 * under public/uploads/profiles using a random UUID filename (never user-supplied paths).
 */
export async function saveProfileImage(file) {
  if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
    return null;
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new UploadValidationError(422, 'Profile image must be 2MB or smaller');
  }

  const expectedExt = ALLOWED_MIME_MAP[file.type];
  if (!expectedExt) {
    throw new UploadValidationError(422, 'Only JPEG, PNG, and WEBP images are allowed');
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const detectedExt = detectImageExtension(buffer);
  if (!detectedExt || detectedExt !== expectedExt) {
    throw new UploadValidationError(422, 'Image file content does not match declared image type');
  }

  const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'profiles');
  await fs.mkdir(uploadDir, { recursive: true });

  const safeFilename = `${crypto.randomUUID()}.${detectedExt}`;
  const destination = path.join(uploadDir, safeFilename);
  await fs.writeFile(destination, buffer);

  return `/api/uploads/profiles/${safeFilename}`;
}
