/**
 * Strictly READ-ONLY database restore parity & referential integrity verifier (Phase F / G-05 / IAT-03).
 * Verifies restored MongoDB databases for:
 *  - Replica-set topology (hello.setName)
 *  - 75/75 declared schema index parity across 15 models
 *  - Legacy v1 ({ schemaVersion: { $ne: 2 } }) vs v2 evaluation isolation counts
 *  - Zero referential-integrity orphans (EmploymentAssignment, EvaluationAssignment, Evaluation)
 *  - Zero duplicate active EmploymentAssignment records (isCurrent: true per employee <= 1)
 * Emits strictly aggregated non-PII counts; never prints names, emails, tokens, or URIs.
 */
import { ALL_SCHEMA_MODELS, inspectDatabaseIndexes } from './indexDeployment.js';

async function countOrphans(db, collectionName, localField, foreignCollection) {
  const existing = await db.listCollections({ name: collectionName }, { nameOnly: true }).toArray();
  if (existing.length === 0) return 0;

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

export async function verifyRestoreIntegrity(db, { models = ALL_SCHEMA_MODELS } = {}) {
  if (!db) {
    throw new Error('Connected MongoDB Db instance is required');
  }

  const hello = await db.admin().command({ hello: 1 });
  const replicaSet = Boolean(hello?.setName);
  const indexParity = await inspectDatabaseIndexes(db, models);

  const existingCols = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name)
  );

  const collectionCounts = {};
  for (const model of models) {
    const colName = model.collection.collectionName;
    collectionCounts[colName] = existingCols.has(colName)
      ? await db.collection(colName).countDocuments()
      : 0;
  }

  let legacyV1Evaluations = 0;
  let modernV2Evaluations = 0;
  if (existingCols.has('evaluations')) {
    [legacyV1Evaluations, modernV2Evaluations] = await Promise.all([
      db.collection('evaluations').countDocuments({ schemaVersion: { $ne: 2 } }),
      db.collection('evaluations').countDocuments({ schemaVersion: 2 }),
    ]);
  }

  const [
    employmentAssignmentMissingEmployee,
    employmentAssignmentMissingDept,
    evaluationAssignmentMissingCycle,
    evaluationAssignmentMissingEvaluatee,
    evaluationMissingCycle,
    evaluationMissingAssignment,
    duplicateCurrentAssignmentsResult,
  ] = await Promise.all([
    countOrphans(db, 'employmentassignments', 'employee', 'users'),
    countOrphans(db, 'employmentassignments', 'department', 'departments'),
    countOrphans(db, 'evaluationassignments', 'cycle', 'evaluationcycles'),
    countOrphans(db, 'evaluationassignments', 'evaluatee', 'users'),
    countOrphans(db, 'evaluations', 'evaluationCycle', 'evaluationcycles'),
    countOrphans(db, 'evaluations', 'evaluationAssignment', 'evaluationassignments'),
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

  const checks = {
    replicaSetVerified: replicaSet,
    indexesVerified: indexParity.parityVerified,
    zeroOrphans: totalOrphans === 0,
    uniqueCurrentAssignments: duplicateCurrentAssignments === 0,
  };

  const ok =
    checks.replicaSetVerified &&
    checks.indexesVerified &&
    checks.zeroOrphans &&
    checks.uniqueCurrentAssignments;

  return {
    ok,
    verifiedAt: new Date().toISOString(),
    replicaSet,
    replicaSetName: hello?.setName || null,
    checks,
    indexParity: {
      totalModels: indexParity.totalModels,
      totalDeclaredIndexes: indexParity.totalDeclaredIndexes,
      totalPresent: indexParity.totalPresent,
      totalMissing: indexParity.totalMissing,
      totalMismatched: indexParity.totalMismatched,
      totalExtraLegacy: indexParity.totalExtraLegacy,
      parityVerified: indexParity.parityVerified,
    },
    collectionCounts,
    evaluationSchemaBreakdown: {
      legacyV1: legacyV1Evaluations,
      modernV2: modernV2Evaluations,
    },
    orphanCounts,
    totalOrphans,
    duplicateCurrentAssignments,
  };
}
