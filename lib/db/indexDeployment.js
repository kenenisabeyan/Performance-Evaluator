import AuditLog from '../../models/AuditLog.js';
import Department from '../../models/Department.js';
import EmploymentAssignment from '../../models/EmploymentAssignment.js';
import Evaluation from '../../models/Evaluation.js';
import EvaluationAppeal from '../../models/EvaluationAppeal.js';
import EvaluationAssignment from '../../models/EvaluationAssignment.js';
import EvaluationCycle from '../../models/EvaluationCycle.js';
import EvaluationEvidence from '../../models/EvaluationEvidence.js';
import EvaluationTemplate from '../../models/EvaluationTemplate.js';
import MediaAsset from '../../models/MediaAsset.js';
import Notification from '../../models/Notification.js';
import PasswordResetToken from '../../models/PasswordResetToken.js';
import Task from '../../models/Task.js';
import Team from '../../models/Team.js';
import User from '../../models/User.js';

export const ALL_SCHEMA_MODELS = [
  AuditLog,
  Department,
  EmploymentAssignment,
  Evaluation,
  EvaluationAppeal,
  EvaluationAssignment,
  EvaluationCycle,
  EvaluationEvidence,
  EvaluationTemplate,
  MediaAsset,
  Notification,
  PasswordResetToken,
  Task,
  Team,
  User,
];

function canonicalizeObject(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(canonicalizeObject);
  if (typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      out[k] = canonicalizeObject(value[k]);
    }
    return out;
  }
  return value;
}

export function serializeIndexKey(keySpec) {
  return JSON.stringify(Object.entries(keySpec || {}));
}

export function extractComparableIndexOptions(opts = {}) {
  return {
    unique: Boolean(opts.unique),
    sparse: Boolean(opts.sparse),
    expireAfterSeconds:
      opts.expireAfterSeconds !== undefined && opts.expireAfterSeconds !== null
        ? Number(opts.expireAfterSeconds)
        : null,
    partialFilterExpression: opts.partialFilterExpression
      ? canonicalizeObject(opts.partialFilterExpression)
      : null,
  };
}

export function optionsEqual(declaredOpts, liveOpts) {
  const a = extractComparableIndexOptions(declaredOpts);
  const b = extractComparableIndexOptions(liveOpts);
  return (
    a.unique === b.unique &&
    a.sparse === b.sparse &&
    a.expireAfterSeconds === b.expireAfterSeconds &&
    JSON.stringify(a.partialFilterExpression) === JSON.stringify(b.partialFilterExpression)
  );
}

/**
 * Guards against accidentally targeting a production MongoDB Atlas cluster when running
 * staging index deployment tools.
 */
export function isLikelyProductionAtlasUri(uri) {
  const raw = String(uri || '').trim().toLowerCase();
  if (!raw) return false;
  return raw.startsWith('mongodb+srv://') || raw.includes('.mongodb.net');
}

export function collectDeclaredSchemaIndexes(models = ALL_SCHEMA_MODELS) {
  const collections = [];
  let totalDeclaredIndexes = 0;

  for (const model of models) {
    const collectionName = model.collection.collectionName;
    const modelName = model.modelName;
    const declared = model.schema.indexes().map(([key, options]) => ({
      modelName,
      collectionName,
      key,
      keySignature: serializeIndexKey(key),
      options: options ? { ...options } : {},
    }));
    totalDeclaredIndexes += declared.length;
    collections.push({
      modelName,
      collectionName,
      declaredCount: declared.length,
      declared,
    });
  }

  return {
    totalModels: models.length,
    totalDeclaredIndexes,
    collections,
  };
}

export async function inspectDatabaseIndexes(db, models = ALL_SCHEMA_MODELS) {
  if (!db) {
    throw new Error('Connected MongoDB Db instance is required');
  }

  const schemaSummary = collectDeclaredSchemaIndexes(models);
  const existingCollectionDocs = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingNames = new Set(existingCollectionDocs.map((c) => c.name));

  let totalPresent = 0;
  let totalMissing = 0;
  let totalMismatched = 0;
  let totalExtraLegacy = 0;
  const collections = [];

  for (const entry of schemaSummary.collections) {
    const collectionExists = existingNames.has(entry.collectionName);
    const liveIndexes = collectionExists ? await db.collection(entry.collectionName).indexes() : [];
    const nonIdLiveIndexes = liveIndexes.filter((idx) => idx.name !== '_id_');

    const matchedLiveNames = new Set();
    const presentIndexes = [];
    const missingIndexes = [];
    const mismatchedIndexes = [];

    for (const decl of entry.declared) {
      const sameKeyCandidates = nonIdLiveIndexes.filter(
        (live) => serializeIndexKey(live.key) === decl.keySignature
      );

      const exactMatch = sameKeyCandidates.find((live) => optionsEqual(decl.options, live));
      if (exactMatch) {
        matchedLiveNames.add(exactMatch.name);
        presentIndexes.push({
          key: decl.key,
          liveName: exactMatch.name,
          options: extractComparableIndexOptions(decl.options),
        });
      } else if (sameKeyCandidates.length > 0) {
        for (const c of sameKeyCandidates) {
          matchedLiveNames.add(c.name);
        }
        mismatchedIndexes.push({
          key: decl.key,
          declaredOptions: extractComparableIndexOptions(decl.options),
          liveCandidates: sameKeyCandidates.map((c) => ({
            name: c.name,
            options: extractComparableIndexOptions(c),
          })),
        });
      } else {
        missingIndexes.push(decl);
      }
    }

    const extraLegacyIndexes = nonIdLiveIndexes
      .filter((live) => !matchedLiveNames.has(live.name))
      .map((live) => ({
        name: live.name,
        key: live.key,
        options: extractComparableIndexOptions(live),
      }));

    totalPresent += presentIndexes.length;
    totalMissing += missingIndexes.length;
    totalMismatched += mismatchedIndexes.length;
    totalExtraLegacy += extraLegacyIndexes.length;

    collections.push({
      modelName: entry.modelName,
      collectionName: entry.collectionName,
      collectionExists,
      declaredCount: entry.declaredCount,
      presentCount: presentIndexes.length,
      missingCount: missingIndexes.length,
      mismatchedCount: mismatchedIndexes.length,
      extraLegacyCount: extraLegacyIndexes.length,
      presentIndexes,
      missingIndexes,
      mismatchedIndexes,
      extraLegacyIndexes,
    });
  }

  return {
    totalModels: schemaSummary.totalModels,
    totalDeclaredIndexes: schemaSummary.totalDeclaredIndexes,
    totalPresent,
    totalMissing,
    totalMismatched,
    totalExtraLegacy,
    parityVerified:
      totalPresent === schemaSummary.totalDeclaredIndexes &&
      totalMissing === 0 &&
      totalMismatched === 0,
    collections,
  };
}

function buildAdditiveCreateOptions(options = {}) {
  const out = {};
  if (options.name) out.name = options.name;
  if (options.unique) out.unique = true;
  if (options.sparse) out.sparse = true;
  if (options.expireAfterSeconds !== undefined && options.expireAfterSeconds !== null) {
    out.expireAfterSeconds = Number(options.expireAfterSeconds);
  }
  if (options.partialFilterExpression) {
    out.partialFilterExpression = options.partialFilterExpression;
  }
  return out;
}

/**
 * Safely deploys missing schema-declared indexes additively via `collection.createIndex()`.
 * NEVER executes `syncIndexes()` or `dropIndex()`, leaving legacy/extra indexes untouched.
 */
export async function deployDeclaredIndexesAdditively(
  db,
  { models = ALL_SCHEMA_MODELS, dryRun = true } = {}
) {
  const before = await inspectDatabaseIndexes(db, models);
  const createdIndexes = [];

  if (!dryRun) {
    for (const collReport of before.collections) {
      if (collReport.missingIndexes.length === 0) continue;
      const coll = db.collection(collReport.collectionName);
      for (const decl of collReport.missingIndexes) {
        const createOpts = buildAdditiveCreateOptions(decl.options);
        const createdName = await coll.createIndex(decl.key, createOpts);
        createdIndexes.push({
          modelName: collReport.modelName,
          collectionName: collReport.collectionName,
          indexName: createdName,
          key: decl.key,
          options: createOpts,
        });
      }
    }
  }

  const after = dryRun ? before : await inspectDatabaseIndexes(db, models);
  return {
    dryRun,
    createdCount: createdIndexes.length,
    createdIndexes,
    before,
    after,
  };
}
