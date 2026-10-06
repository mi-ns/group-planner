import { spawnSync } from 'node:child_process';

// The production database is connected through Vercel's Turso integration.
// Preview builds never migrate the production database.
if (process.env.VERCEL_ENV === 'production') {
  await import('./migrate.mjs');
}
const build = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], { stdio: 'inherit', env: process.env });
if (build.error) throw build.error;
process.exit(build.status ?? 1);
