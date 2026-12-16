import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error('Please define MONGODB_URI in .env.local (Atlas mongodb+srv URI)');
}

let cached = global.mongoose;

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null };
}

export function getMongoConnectOptions() {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    bufferCommands: false,
    serverSelectionTimeoutMS: 15000,
    family: 4,
    // Production deployments must not unexpectedly build or rebuild indexes automatically
    autoIndex: isProduction ? false : process.env.MONGOOSE_AUTO_INDEX !== 'false',
  };
}

async function connectDB() {
  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, getMongoConnectOptions()).then((m) => m);
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

/**
 * Executes multi-document operations inside a MongoDB transaction when supported
 * (replica set / Atlas). On standalone MongoDB instances (error code 20), falls
 * back to direct sequential execution without masking application errors.
 */
export async function withTransaction(workFn) {
  await connectDB();

  if (mongoose.connection.readyState !== 1) {
    return workFn(null, { isTransactional: false });
  }

  const topologyType = mongoose.connection.client?.topology?.description?.type;
  if (topologyType === 'Single') {
    return workFn(null, { isTransactional: false });
  }

  let session = null;
  try {
    session = await mongoose.startSession();
  } catch {
    return workFn(null, { isTransactional: false });
  }

  let result;
  try {
    await session.withTransaction(async () => {
      result = await workFn(session, { isTransactional: true });
    });
    return result;
  } catch (err) {
    const isStandaloneTxUnsupported =
      err?.code === 20 ||
      /Transaction numbers are only allowed on a replica set member or mongos/i.test(
        err?.message || ''
      );

    if (isStandaloneTxUnsupported) {
      return workFn(null, { isTransactional: false });
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export default connectDB;
