import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { incrementTelemetryCounter, logServerEvent } from './observability/telemetry.js';

dotenv.config({ quiet: true });

let cached = global.mongoose;
let listenersAttached = false;

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null };
}

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('disconnected', () => {
    cached.conn = null;
    cached.promise = null;
    incrementTelemetryCounter('dbDisconnects');
    logServerEvent({ level: 'warn', event: 'db_disconnected' });
  });

  mongoose.connection.on('reconnected', () => {
    cached.conn = mongoose;
    incrementTelemetryCounter('dbReconnects');
    logServerEvent({ level: 'info', event: 'db_reconnected' });
  });

  mongoose.connection.on('error', (err) => {
    if (mongoose.connection.readyState !== 1) {
      cached.conn = null;
      cached.promise = null;
    }
    logServerEvent({
      level: 'error',
      event: 'db_connection_error',
      detail: { errorName: err?.name || 'MongoError' },
    });
  });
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
  attachConnectionListeners();

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // Clear stale cache after unexpected disconnect or failed handshake so reconnects recover
  if (mongoose.connection.readyState !== 1 && mongoose.connection.readyState !== 2) {
    cached.conn = null;
    cached.promise = null;
  }

  const uri = process.env.MONGODB_URI || process.env.STAGING_MONGODB_URI;
  if (!uri) {
    throw new Error('Please define MONGODB_URI in the runtime environment');
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, getMongoConnectOptions())
      .then((m) => m)
      .catch((err) => {
        cached.conn = null;
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

export class TransactionRequiredError extends Error {
  constructor(message = 'Replica-set transaction guarantees are required for this operation') {
    super(message);
    this.name = 'TransactionRequiredError';
    this.status = 503;
  }
}

/**
 * Executes multi-document operations inside a MongoDB transaction when supported
 * (replica set / Atlas). On standalone MongoDB instances (error code 20), falls
 * back to direct sequential execution ONLY when `requireTransaction` is false.
 * Critical MediaAsset lifecycle operations must pass `{ requireTransaction: true }`
 * and fail closed with HTTP 503 when replica-set transactions are unavailable.
 */
export async function withTransaction(workFn, { requireTransaction = false } = {}) {
  await connectDB();

  if (mongoose.connection.readyState !== 1) {
    if (requireTransaction) {
      throw new TransactionRequiredError('Database connection unavailable for required transaction');
    }
    return workFn(null, { isTransactional: false });
  }

  const topologyType = mongoose.connection.client?.topology?.description?.type;
  if (topologyType === 'Single') {
    if (requireTransaction) {
      let hasReplicaSet = false;
      try {
        const hello = await mongoose.connection.db.admin().command({ hello: 1 });
        hasReplicaSet = Boolean(hello?.setName);
      } catch {
        hasReplicaSet = false;
      }
      if (!hasReplicaSet) {
        throw new TransactionRequiredError(
          'Replica-set transaction unavailable on standalone MongoDB; failing closed'
        );
      }
    } else {
      return workFn(null, { isTransactional: false });
    }
  }

  let session = null;
  try {
    session = await mongoose.startSession();
  } catch (err) {
    if (requireTransaction) {
      throw new TransactionRequiredError(
        `Failed to acquire MongoDB transaction session: ${err?.message || 'unknown error'}`
      );
    }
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
      if (requireTransaction) {
        throw new TransactionRequiredError(
          'Replica-set transaction unsupported on current MongoDB topology; failing closed'
        );
      }
      return workFn(null, { isTransactional: false });
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export default connectDB;
