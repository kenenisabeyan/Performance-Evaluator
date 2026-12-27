/**
 * Strictly READ-ONLY database restore target authorization, parity, & integrity verifier
 * (Phase F / G-05 / IAT-03).
 *
 * Security & Governance Guarantees:
 *  - Explicit target classification (`isolated_restore`, `staging`, `production`) with ZERO implicit fallback to `MONGODB_URI`.
 *  - Rejects generic boolean overrides (`RESTORE_VERIFY_ALLOW_ATLAS=true` alone cannot authorize Atlas or production).
 *  - Rejects staging/production URI collisions, reused staging authorization refs, invalid backup refs, and unexpected DB names.
 *  - Performs strictly read-only inspection (`autoIndex: false`, `autoCreate: false`, `readPreference: 'secondaryPreferred'`).
 *  - Emits only PII-free aggregate counts, sanitized target metadata, and redacted errors.
 */
import { isLikelyProductionAtlasUri, isValidAuthorizationRef } from '../config/deploymentEnv.js';
import { ALL_SCHEMA_MODELS, inspectDatabaseIndexes } from './indexDeployment.js';

export const ALLOWED_RESTORE_TARGETS = new Set(['isolated_restore', 'staging', 'production']);
const ISOLATED_DB_NAME_PATTERN = /(restore|backup|snap|snapshot|drill|verify|recovery|test)/i;
const FORBIDDEN_LIVE_DB_NAME_PATTERN = /^(prod|production|live|astu_prod|astu_production)$/i;

export function redactSensitiveText(input) {
  let out = String(input || '');
  // Strip MongoDB or HTTP URIs with optional credentials and query params
  out = out.replace(/mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, '[REDACTED_MONGO_URI]');
  out = out.replace(/https?:\/\/[^\s'"]+/gi, '[REDACTED_URL]');
  // Strip any leftover user:pass@host patterns
  out = out.replace(/[^\s:@/'"]+:[^\s:@/'"]+@[^\s'"]+/g, '[REDACTED_CREDENTIALS]');
  // Strip email-like PII patterns
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  return out;
}

export function extractSanitizedMongoDescriptor(rawUri) {
  const uri = String(rawUri || '').trim();
  if (!uri) {
    return { valid: false, error: 'URI_MISSING' };
  }
  const match = /^((?:mongodb(?:\+srv)?)):\/\/([^/?#]+)([^?#]*)/i.exec(uri);
  if (!match) {
    return { valid: false, error: 'URI_INVALID_FORMAT' };
  }
  const scheme = match[1].toLowerCase();
  const authority = match[2] || '';
  const pathPart = (match[3] || '').replace(/^\/+/, '');
  const dbName = pathPart.split('/')[0] || '';
  const hostPart = authority.includes('@') ? authority.split('@').slice(1).join('@') : authority;
  const normalizedHosts = hostPart
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');

  return {
    valid: Boolean(dbName && normalizedHosts),
    scheme,
    dbName,
    normalizedHosts,
    isAtlas: isLikelyProductionAtlasUri(uri),
  };
}

/**
 * Classifies and authorizes a restore verification target fail-closed before opening any DB socket.
 */
export function classifyAndAuthorizeRestoreTarget({
  target: requestedTarget = 'isolated_restore',
  backupRef = '',
  env = process.env,
} = {}) {
  const target = String(requestedTarget || '').trim().toLowerCase();
  if (!ALLOWED_RESTORE_TARGETS.has(target)) {
    return {
      ok: false,
      code: 'RESTORE_TARGET_INVALID',
      message: `Invalid restore target "${redactSensitiveText(target)}". Expected isolated_restore, staging, or production.`,
    };
  }

  const normalizedBackupRef = String(backupRef || env.RESTORE_BACKUP_REF || '').trim();
  if (!isValidAuthorizationRef(normalizedBackupRef)) {
    return {
      ok: false,
      code: 'RESTORE_BACKUP_REF_REQUIRED',
      message:
        'A valid non-placeholder backup identifier (--backup-ref or RESTORE_BACKUP_REF, >= 6 chars) is required.',
    };
  }

  const prodUriRaw = String(env.MONGODB_URI || '').trim();
  const stgUriRaw = String(env.STAGING_MONGODB_URI || '').trim();
  const restoreUriRaw = String(env.RESTORE_VERIFY_URI || '').trim();
  const prodDesc = prodUriRaw ? extractSanitizedMongoDescriptor(prodUriRaw) : null;
  const stgDesc = stgUriRaw ? extractSanitizedMongoDescriptor(stgUriRaw) : null;

  if (target === 'isolated_restore') {
    if (!restoreUriRaw) {
      return {
        ok: false,
        code: 'RESTORE_URI_REQUIRED',
        message:
          'Target isolated_restore requires explicit RESTORE_VERIFY_URI (fallback to MONGODB_URI or STAGING_MONGODB_URI is prohibited).',
      };
    }

    const restoreDesc = extractSanitizedMongoDescriptor(restoreUriRaw);
    if (!restoreDesc.valid) {
      return {
        ok: false,
        code: 'RESTORE_URI_INVALID',
        message: 'RESTORE_VERIFY_URI must be a valid MongoDB URI including a target database name.',
      };
    }

    if (
      (prodUriRaw && restoreUriRaw === prodUriRaw) ||
      (stgUriRaw && restoreUriRaw === stgUriRaw) ||
      (prodDesc?.valid &&
        restoreDesc.normalizedHosts === prodDesc.normalizedHosts &&
        restoreDesc.dbName.toLowerCase() === prodDesc.dbName.toLowerCase()) ||
      (stgDesc?.valid &&
        restoreDesc.normalizedHosts === stgDesc.normalizedHosts &&
        restoreDesc.dbName.toLowerCase() === stgDesc.dbName.toLowerCase())
    ) {
      return {
        ok: false,
        code: 'RESTORE_TARGET_COLLISION',
        message:
          'RESTORE_VERIFY_URI collides with live production or staging database endpoints/names.',
      };
    }

    if (
      FORBIDDEN_LIVE_DB_NAME_PATTERN.test(restoreDesc.dbName) ||
      !ISOLATED_DB_NAME_PATTERN.test(restoreDesc.dbName)
    ) {
      return {
        ok: false,
        code: 'RESTORE_UNEXPECTED_DB_NAME',
        message: `Isolated restore database name "${restoreDesc.dbName}" must explicitly denote an isolated restore/backup/drill/test target.`,
      };
    }

    if (restoreDesc.isAtlas) {
      // Generic RESTORE_VERIFY_ALLOW_ATLAS=true alone MUST NOT bypass isolated Atlas authorization
      const isolatedAuthGranted =
        String(env.RESTORE_ISOLATED_TARGET_AUTHORIZED || '').trim().toLowerCase() === 'true';
      const isolatedAuthRef = String(env.RESTORE_AUTHORIZATION_REF || '').trim();
      const stagingAuthRef = String(env.STAGING_AUTHORIZATION_REF || '').trim();

      if (!isolatedAuthGranted || !isValidAuthorizationRef(isolatedAuthRef)) {
        return {
          ok: false,
          code: 'RESTORE_ATLAS_ISOLATED_AUTH_REQUIRED',
          message:
            'Atlas isolated restore targets require explicit RESTORE_ISOLATED_TARGET_AUTHORIZED=true and valid RESTORE_AUTHORIZATION_REF (boolean RESTORE_VERIFY_ALLOW_ATLAS alone is rejected).',
        };
      }
      if (stagingAuthRef && isolatedAuthRef.toLowerCase() === stagingAuthRef.toLowerCase()) {
        return {
          ok: false,
          code: 'RESTORE_AUTH_REF_REUSE_PROHIBITED',
          message: 'RESTORE_AUTHORIZATION_REF cannot reuse STAGING_AUTHORIZATION_REF.',
        };
      }
      if (prodDesc?.valid && restoreDesc.normalizedHosts === prodDesc.normalizedHosts) {
        return {
          ok: false,
          code: 'RESTORE_ATLAS_SAME_CLUSTER_PROHIBITED',
          message: 'Isolated restore target cannot share the same Atlas cluster hosts as MONGODB_URI.',
        };
      }
    }

    return {
      ok: true,
      targetClassification: 'isolated_restore',
      backupRef: normalizedBackupRef,
      authorizationRef: String(env.RESTORE_AUTHORIZATION_REF || '').trim() || null,
      uri: restoreUriRaw,
      sanitizedTarget: {
        classification: 'isolated_restore',
        scheme: restoreDesc.scheme,
        dbName: restoreDesc.dbName,
        isAtlas: restoreDesc.isAtlas,
      },
    };
  }

  if (target === 'staging') {
    if (!stgUriRaw) {
      return {
        ok: false,
        code: 'RESTORE_STAGING_URI_MISSING',
        message: 'Target staging requires explicit STAGING_MONGODB_URI.',
      };
    }
    const stgCheck = extractSanitizedMongoDescriptor(stgUriRaw);
    if (!stgCheck.valid) {
      return {
        ok: false,
        code: 'RESTORE_URI_INVALID',
        message: 'STAGING_MONGODB_URI must be a valid MongoDB URI with a database name.',
      };
    }
    if (stgCheck.isAtlas) {
      return {
        ok: false,
        code: 'RESTORE_STAGING_ATLAS_PROHIBITED',
        message: 'Staging verification target cannot point to MongoDB Atlas (DEC-02 / SBR-A1).',
      };
    }
    if (
      (prodUriRaw && stgUriRaw === prodUriRaw) ||
      (prodDesc?.valid &&
        stgCheck.normalizedHosts === prodDesc.normalizedHosts &&
        stgCheck.dbName.toLowerCase() === prodDesc.dbName.toLowerCase())
    ) {
      return {
        ok: false,
        code: 'RESTORE_TARGET_COLLISION',
        message: 'STAGING_MONGODB_URI collides with production MONGODB_URI.',
      };
    }

    const stgAuthGranted =
      String(env.STAGING_DEPLOYMENT_AUTHORIZED || '').trim().toLowerCase() === 'true';
    const stgAuthRef = String(env.STAGING_AUTHORIZATION_REF || '').trim();
    if (!stgAuthGranted || !isValidAuthorizationRef(stgAuthRef)) {
      return {
        ok: false,
        code: 'RESTORE_STAGING_AUTH_REQUIRED',
        message:
          'Staging verification requires STAGING_DEPLOYMENT_AUTHORIZED=true and valid STAGING_AUTHORIZATION_REF.',
      };
    }

    return {
      ok: true,
      targetClassification: 'staging',
      backupRef: normalizedBackupRef,
      authorizationRef: stgAuthRef,
      uri: stgUriRaw,
      sanitizedTarget: {
        classification: 'staging',
        scheme: stgCheck.scheme,
        dbName: stgCheck.dbName,
        isAtlas: false,
      },
    };
  }

  // target === 'production' (strictly read-only audit with dedicated prod read-only authorization)
  if (!prodUriRaw) {
    return {
      ok: false,
      code: 'RESTORE_PROD_URI_MISSING',
      message: 'Target production requires explicit MONGODB_URI.',
    };
  }
  const prodCheck = extractSanitizedMongoDescriptor(prodUriRaw);
  if (!prodCheck.valid) {
    return {
      ok: false,
      code: 'RESTORE_URI_INVALID',
      message: 'MONGODB_URI must be a valid MongoDB URI with a database name.',
    };
  }
  if (
    (stgUriRaw && stgUriRaw === prodUriRaw) ||
    (stgDesc?.valid &&
      prodCheck.normalizedHosts === stgDesc.normalizedHosts &&
      prodCheck.dbName.toLowerCase() === stgDesc.dbName.toLowerCase())
  ) {
    return {
      ok: false,
      code: 'RESTORE_TARGET_COLLISION',
      message: 'Production MONGODB_URI collides with STAGING_MONGODB_URI.',
    };
  }

  const auditGranted =
    String(env.PRODUCTION_READONLY_AUDIT_AUTHORIZED || '').trim().toLowerCase() === 'true';
  const auditRef = String(env.PRODUCTION_READONLY_AUDIT_REF || '').trim();
  const dbApproved =
    String(env.PRODUCTION_DB_ACCESS_APPROVED || '').trim().toLowerCase() === 'true';
  const stagingRef = String(env.STAGING_AUTHORIZATION_REF || '').trim();

  if (!auditGranted || !isValidAuthorizationRef(auditRef) || !dbApproved) {
    return {
      ok: false,
      code: 'RESTORE_PROD_AUDIT_AUTH_REQUIRED',
      message:
        'Production read-only audit requires PRODUCTION_READONLY_AUDIT_AUTHORIZED=true, valid PRODUCTION_READONLY_AUDIT_REF, and PRODUCTION_DB_ACCESS_APPROVED=true (RESTORE_VERIFY_ALLOW_ATLAS or staging flags are never sufficient).',
    };
  }
  if (stagingRef && auditRef.toLowerCase() === stagingRef.toLowerCase()) {
    return {
      ok: false,
      code: 'RESTORE_STAGING_AUTH_CANNOT_AUTHORIZE_PROD',
      message:
        'STAGING_AUTHORIZATION_REF cannot be reused as PRODUCTION_READONLY_AUDIT_REF.',
    };
  }

  return {
    ok: true,
    targetClassification: 'production',
    backupRef: normalizedBackupRef,
    authorizationRef: auditRef,
    uri: prodUriRaw,
    sanitizedTarget: {
      classification: 'production',
      scheme: prodCheck.scheme,
      dbName: prodCheck.dbName,
      isAtlas: prodCheck.isAtlas,
    },
  };
}

async function countOrphans(db, existingCols, collectionName, localField, foreignCollection) {
  if (!existingCols.has(collectionName)) return 0;

  const rows = await db
    .collection(collectionName)
    .aggregate([
      { $match: { [localField]: { $exists: true, $ne: null } } },
      {
        $lookup: {
          from: foreignCollection,
          localField,
          foreignField: '_id',
          as: '_refDoc',
        },
      },
      { $match: { _refDoc: { $size: 0 } } },
      { $count: 'orphanCount' },
    ])
    .toArray();

  return Number(rows[0]?.orphanCount || 0);
}

export async function verifyRestoreIntegrity(
  db,
  {
    models = ALL_SCHEMA_MODELS,
    backupRef = null,
    targetClassification = 'isolated_restore',
    sanitizedTarget = null,
    authorizationRef = null,
    requireCoreData = true,
  } = {}
) {
  if (!db) {
    throw new Error('Connected MongoDB Db instance is required');
  }

  const hello = await db.admin().command({ hello: 1 });
  const replicaSet = Boolean(hello?.setName);
  const isWritablePrimary = Boolean(hello?.isWritablePrimary);
  const indexParity = await inspectDatabaseIndexes(db, models);

  const existingCols = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name)
  );

  const missingCollections = indexParity.collections
    .filter((c) => !c.collectionExists)
    .map((c) => c.collectionName);

  const mismatchedIndexSummaries = [];
  for (const col of indexParity.collections) {
    for (const m of col.mismatchedIndexes) {
      mismatchedIndexSummaries.push({
        collection: col.collectionName,
        key: m.key,
        declaredOptions: m.declaredOptions,
        liveCandidateCount: m.liveCandidates.length,
      });
    }
  }

  const collectionCounts = {};
  for (const model of models) {
    const colName = model.collection.collectionName;
    collectionCounts[colName] = existingCols.has(colName)
      ? await db.collection(colName).countDocuments()
      : 0;
  }

  let legacyV1Evaluations = 0;
  let modernV2Evaluations = 0;
  let unexpectedSchemaVersions = 0;
  let v2MissingRequiredLinks = 0;
  if (existingCols.has('evaluations')) {
    [
      legacyV1Evaluations,
      modernV2Evaluations,
      unexpectedSchemaVersions,
      v2MissingRequiredLinks,
    ] = await Promise.all([
      db.collection('evaluations').countDocuments({
        $or: [{ schemaVersion: { $exists: false } }, { schemaVersion: 1 }, { schemaVersion: null }],
      }),
      db.collection('evaluations').countDocuments({ schemaVersion: 2 }),
      db.collection('evaluations').countDocuments({
        schemaVersion: { $exists: true, $nin: [1, 2, null] },
      }),
      db.collection('evaluations').countDocuments({
        schemaVersion: 2,
        $or: [
          { evaluationCycle: { $exists: false } },
          { evaluationCycle: null },
          { evaluationAssignment: { $exists: false } },
          { evaluationAssignment: null },
        ],
      }),
    ]);
  }

  const invalidUserRoles = existingCols.has('users')
    ? await db.collection('users').countDocuments({
        role: { $nin: ['admin', 'team-leader', 'employee'] },
      })
    : 0;

  const [
    employmentAssignmentMissingEmployee,
    employmentAssignmentMissingDept,
    evaluationAssignmentMissingCycle,
    evaluationAssignmentMissingEvaluatee,
    evaluationMissingCycle,
    evaluationMissingAssignment,
    duplicateCurrentAssignmentsResult,
  ] = await Promise.all([
    countOrphans(db, existingCols, 'employmentassignments', 'employee', 'users'),
    countOrphans(db, existingCols, 'employmentassignments', 'department', 'departments'),
    countOrphans(db, existingCols, 'evaluationassignments', 'cycle', 'evaluationcycles'),
    countOrphans(db, existingCols, 'evaluationassignments', 'evaluatee', 'users'),
    countOrphans(db, existingCols, 'evaluations', 'evaluationCycle', 'evaluationcycles'),
    countOrphans(db, existingCols, 'evaluations', 'evaluationAssignment', 'evaluationassignments'),
    existingCols.has('employmentassignments')
      ? db
          .collection('employmentassignments')
          .aggregate([
            { $match: { isCurrent: true } },
            { $group: { _id: '$employee', activeCount: { $sum: 1 } } },
            { $match: { activeCount: { $gt: 1 } } },
            { $count: 'duplicateEmployees' },
          ])
          .toArray()
      : Promise.resolve([]),
  ]);

  const duplicateCurrentAssignments = Number(
    duplicateCurrentAssignmentsResult[0]?.duplicateEmployees || 0
  );

  const orphanCounts = {
    employmentAssignmentMissingEmployee,
    employmentAssignmentMissingDept,
    evaluationAssignmentMissingCycle,
    evaluationAssignmentMissingEvaluatee,
    evaluationMissingCycle,
    evaluationMissingAssignment,
  };
  const totalOrphans = Object.values(orphanCounts).reduce((sum, n) => sum + n, 0);

  const missingCriticalData = [];
  if (requireCoreData) {
    if ((collectionCounts.users || 0) === 0) missingCriticalData.push('users_empty');
    if ((collectionCounts.departments || 0) === 0) missingCriticalData.push('departments_empty');
  }

  const schemaCompatibilityVerified =
    unexpectedSchemaVersions === 0 && v2MissingRequiredLinks === 0 && invalidUserRoles === 0;
  const requiredCollectionsPresent = missingCollections.length === 0;
  const criticalDataPresent = missingCriticalData.length === 0;

  const checks = {
    replicaSetVerified: replicaSet,
    requiredCollectionsPresent,
    indexesVerified: indexParity.parityVerified,
    zeroOrphans: totalOrphans === 0,
    uniqueCurrentAssignments: duplicateCurrentAssignments === 0,
    schemaCompatibilityVerified,
    criticalDataPresent,
  };

  const ok = Object.values(checks).every(Boolean);

  return {
    ok,
    backupRef,
    targetClassification,
    sanitizedTarget: sanitizedTarget || {
      classification: targetClassification,
      dbName: db.databaseName,
    },
    authorizationRef: authorizationRef || null,
    verifiedAt: new Date().toISOString(),
    topology: {
      replicaSet,
      replicaSetName: hello?.setName || null,
      isWritablePrimary,
    },
    checks,
    indexParity: {
      totalModels: indexParity.totalModels,
      totalDeclaredIndexes: indexParity.totalDeclaredIndexes,
      totalPresent: indexParity.totalPresent,
      totalMissing: indexParity.totalMissing,
      totalMismatched: indexParity.totalMismatched,
      totalExtraLegacy: indexParity.totalExtraLegacy,
      parityVerified: indexParity.parityVerified,
      missingCollections,
      mismatchedIndexes: mismatchedIndexSummaries,
    },
    dataIntegrity: {
      collectionCounts,
      evaluationSchemaBreakdown: {
        legacyV1: legacyV1Evaluations,
        modernV2: modernV2Evaluations,
        unexpectedSchemaVersions,
        v2MissingRequiredLinks,
      },
      invalidUserRoles,
      orphanCounts,
      totalOrphans,
      duplicateCurrentAssignments,
      missingCriticalData,
    },
    summary: {
      status: ok ? 'PASS' : 'FAIL',
      failedChecks: Object.entries(checks)
        .filter(([, passed]) => !passed)
        .map(([name]) => name),
      piiRedacted: true,
    },
  };
}
