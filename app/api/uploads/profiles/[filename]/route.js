import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { readProfileImage } from '@/lib/upload';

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
    const expectedMime = MIME_BY_EXT[ext];
    if (!expectedMime) {
      return apiError(400, 'Unsupported image type');
    }

    const result = await readProfileImage({ filename });
    if (!result || !result.buffer) {
      return apiError(404, 'Image not found');
    }

    return new NextResponse(result.buffer, {
      status: 200,
      headers: {
        'Content-Type': result.mimeType || expectedMime,
        'Content-Length': String(result.buffer.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
