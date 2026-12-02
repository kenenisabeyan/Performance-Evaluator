import mongoose from 'mongoose';
import connectDB from '../lib/mongodb.js';
import { runPhase02Migration } from '../lib/migrations/phase02.js';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const dryRun = !apply;

  console.log(`[Phase 02 Migration] Mode: ${dryRun ? 'DRY-RUN (no writes)' : 'APPLY'}`);
  await connectDB();

  const report = await runPhase02Migration({ dryRun });
  console.log(JSON.stringify(report, null, 2));

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('[Phase 02 Migration] Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
