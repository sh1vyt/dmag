#!/usr/bin/env node
import { migrateBaselineCohort } from '../src/core/migrate.ts';

const dryRun = process.argv.includes('--dry-run');
const configPath = process.argv.find((arg) => arg.startsWith('--config='))?.slice('--config='.length)
  ?? 'config/repository-layout.json';

try {
  const summary = migrateBaselineCohort(configPath, { dryRun });
  process.stdout.write(
    `migrate-content: total=${summary.total} copied=${summary.copied} verified=${summary.verified} skipped=${summary.skipped}${dryRun ? ' (dry-run)' : ''}\n`,
  );
  if (summary.skipped > 0) {
    process.exitCode = 1;
  }
} catch (cause) {
  process.stderr.write(`migrate-content: ${(cause as Error).message}\n`);
  process.exitCode = 1;
}
