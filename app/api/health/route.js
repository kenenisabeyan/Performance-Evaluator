import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import MediaAsset from '@/models/MediaAsset';
import { requireAuth } from '@/lib/authz';
import { getS3ConfigStatus } from '@/lib/storage/s3ObjectStorage';
import { getEmailConfigStatus } from '@/lib/notifications/emailAdapter';
import { getRateLimitBackendStatus } from '@/lib/rateLimit';
import { getObservabilitySnapshot } from '@/lib/observability/telemetry';

function hasValidHealthToken(request) {
  const configuredToken = String(process.env.HEALTH_CHECK_TOKEN || '').trim();
  const providedToken = String(request?.headers?.get?.('x-health-token') || '').trim();
  if (!configuredToken || !providedToken) return false;

  const expectedBuf = Buffer.from(configuredToken, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function GET(request) {
  const checkedAt = new Date().toISOString();
  const searchParams = request?.url ? new URL(request.url).searchParams : null;
  const probeMode = searchParams?.get('probe') || '';
  const detailMode = searchParams?.get('detail') || '';

  if (probeMode === 'live') {
    return NextResponse.json({ status: 'ok', timestamp: checkedAt }, { status: 200 });
  }

  const tokenAuthorized = hasValidHealthToken(request);
  const wantsFullDetail = detailMode === 'full' || tokenAuthorized;

  let roleAuth = null;
  if (detailMode === 'full' && !tokenAuthorized) {
    roleAuth = await requireAuth({ roles: ['admin'] });
    if (!roleAuth.ok) {
      return roleAuth.response;
    }
  }

  let dbStatus = 'disconnected';
  let pingOk = false;
  let replicaSet = false;

  try {
    await connectDB();
    const readyState = mongoose.connection.readyState;
    if (readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.admin().ping();
      pingOk = true;
      dbStatus = 'connected';
      if (wantsFullDetail) {
        try {
          const hello = await mongoose.connection.db.admin().command({ hello: 1 });
          replicaSet = Boolean(hello?.setName);
        } catch {
          replicaSet = false;
        }
      }
    } else {
      dbStatus = readyState === 2 ? 'connecting' : 'disconnected';
    }
  } catch {
    dbStatus = 'error';
    pingOk = false;
  }

  if (!wantsFullDetail) {
    return NextResponse.json(
      {
        status: pingOk ? 'ok' : 'degraded',
        timestamp: checkedAt,
      },
      { status: pingOk ? 200 : 503 }
    );
  }

  const s3Status = getS3ConfigStatus();
  const emailStatus = getEmailConfigStatus();
  const rateLimitStatus = getRateLimitBackendStatus();

  const storageProvider = process.env.EVIDENCE_STORAGE_PROVIDER || 'local_private';
  const profileStorageProvider = process.env.PROFILE_STORAGE_PROVIDER || 'local_private';
  const avMode = process.env.EVIDENCE_AV_MODE || 'unconfigured_dev_stub';
  const telemetry = getObservabilitySnapshot();

  let mediaAssetsSummary = {
    available: false,
    stagingCount: 0,
    pendingDeleteCount: 0,
    reclaimedCount: 0,
    deletedCount: 0,
    oldestPendingAgeSeconds: null,
    lastSweep: telemetry.lastMediaSweep,
  };

  if (pingOk) {
    try {
      const [stagingCount, pendingDeleteCount, reclaimedCount, deletedCount, oldestPending] =
        await Promise.all([
          MediaAsset.countDocuments({ status: 'staging' }),
          MediaAsset.countDocuments({ status: 'pending_delete' }),
          MediaAsset.countDocuments({ status: 'reclaimed' }),
          MediaAsset.countDocuments({ status: 'deleted' }),
          MediaAsset.findOne({ status: { $in: ['pending_delete', 'reclaimed'] } })
            .sort({ updatedAt: 1 })
            .select('updatedAt')
            .lean(),
        ]);
      const oldestAge =
        oldestPending?.updatedAt
          ? Math.max(0, Math.floor((Date.now() - new Date(oldestPending.updatedAt).getTime()) / 1000))
          : null;
      mediaAssetsSummary = {
        available: true,
        stagingCount,
        pendingDeleteCount,
        reclaimedCount,
        deletedCount,
        oldestPendingAgeSeconds: oldestAge,
        lastSweep: telemetry.lastMediaSweep,
      };
    } catch {
      mediaAssetsSummary.available = false;
    }
  }

  const payload = {
    status: pingOk ? 'ok' : 'degraded',
    timestamp: checkedAt,
    database: {
      state: dbStatus,
      pingOk,
      replicaSet,
      autoIndexDisabled:
        process.env.NODE_ENV === 'production' || process.env.MONGOOSE_AUTO_INDEX === 'false',
    },
    infrastructure: {
      deploymentTarget: process.env.DEPLOYMENT_TARGET || null,
      evidenceStorageProvider: storageProvider,
      profileStorageProvider,
      objectStorageConfigured: s3Status.configured,
      avMode,
      emailDelivery: emailStatus.mode,
      rateLimiter: rateLimitStatus.mode,
      redisStrictMode: rateLimitStatus.strictMode,
      redisAtomicMode: rateLimitStatus.atomicMode,
      hstsEnabled: String(process.env.ENABLE_HSTS || '').toLowerCase() === 'true',
    },
    observability: {
      uptimeSeconds: telemetry.uptimeSeconds,
      counters: telemetry.counters,
      mediaAssets: mediaAssetsSummary,
    },
  };

  return NextResponse.json(payload, { status: pingOk ? 200 : 503 });
}
