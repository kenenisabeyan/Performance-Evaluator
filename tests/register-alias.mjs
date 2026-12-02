import { register } from 'node:module';

// Provide dummy env defaults for tests so lib/mongodb.js never reads real secrets
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/astu_test_mock';
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || 'test-only-nextauth-secret';

register('./loader.mjs', import.meta.url);
