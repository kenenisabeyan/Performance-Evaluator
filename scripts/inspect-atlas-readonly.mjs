/**
 * Strictly READ-ONLY MongoDB Atlas / database inspection tool for DEC-02 / REQ-18.
 * - Never prints credentials, passwords, or full MONGODB_URI strings.
 * - Performs zero writes, zero index builds, zero migrations, and zero schemaVersion changes.
 * - Requires explicit ATLAS_INSPECT_CONFIRMED=true before opening a database connection.
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

if (process.env.ATLAS_INSPECT_CONFIRMED !== 'true') {
  console.error(
    'BLOCKED: Set ATLAS_INSPECT_CONFIRMED=true after ICT/DBA confirms network/allowlist authorization.'
  );
  process.exit(2);
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not defined in .env.local or .env');
  process.exit(2);
}

function redactKeysSample(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const redacted = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k === '_id') {
      redacted._id = '[ObjectId]';
    } else if (Array.isArray(v)) {
      redacted[k] = `[Array(len=${v.length})]`;
    } else if (v instanceof Date) {
      redacted[k] = '[Date]';
    } else if (v && typeof v === 'object') {
      redacted[k] = v._bsontype === 'ObjectId' ? '[ObjectId]' : `[Object(${Object.keys(v).join(',')})]`;
    } else if (['status', 'evaluationType', 'schemaVersion', 'category', 'priority', 'isActive'].includes(k)) {
      redacted[k] = v;
    } else {
      redacted[k] = `<${typeof v}>`;
    }
  }
  return redacted;
}

try {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: false,
    readPreference: 'secondaryPreferred',
  });

  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  const report = {
    inspectedAt: new Date().toISOString(),
    collectionCount: collections.length,
    collections: {},
  };

  for (const targetName of ['evaluations', 'tasks', 'users', 'departments', 'teams', 'auditlogs']) {
    if (!collections.some((c) => c.name === targetName)) continue;
    const coll = db.collection(targetName);
    const total = await coll.countDocuments();
    const indexes = await coll.indexes();
    const summary = { total, indexNames: indexes.map((i) => i.name) };

    if (targetName === 'evaluations' || targetName === 'tasks') {
      const [statusDist, schemaDist, sampleDoc] = await Promise.all([
        coll.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray(),
        coll.aggregate([{ $group: { _id: '$schemaVersion', count: { $sum: 1 } } }]).toArray(),
        coll.findOne({}, { sort: { _id: 1 } }),
      ]);
      summary.statusDistribution = statusDist;
      summary.schemaVersionDistribution = schemaDist;
      summary.redactedStructureSample = redactKeysSample(sampleDoc);
    }

    report.collections[targetName] = summary;
  }

  console.log(JSON.stringify(report, null, 2));
} catch (err) {
  console.error('ATLAS_INSPECTION_FAILED:', err?.name || 'Error', err?.message || err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
