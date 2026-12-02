import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';

const UUID_FILE_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { filename } = await params;
    if (typeof filename !== 'string' || !UUID_FILE_REGEX.test(filename)) {
      return apiError(400, 'Invalid image filename');
    }

    const ext = filename.split('.').pop().toLowerCase();
    const contentType = MIME_BY_EXT[ext];
    if (!contentType) {
      return apiError(400, 'Unsupported image type');
    }

    const uploadRoot = path.resolve(process.cwd(), 'public', 'uploads', 'profiles');
    const resolvedPath = path.resolve(uploadRoot, filename);
    if (!resolvedPath.startsWith(`${uploadRoot}${path.sep}`)) {
      return apiError(403, 'Invalid file path');
    }

    let fileBuffer;
    try {
      fileBuffer = await fs.readFile(resolvedPath);
    } catch {
      return apiError(404, 'Image not found');
    }

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(fileBuffer.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
