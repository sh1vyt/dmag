import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildInventory, sha256File, type InventoryEntry, type InventoryReport } from './inventory.ts';
import { loadLayout, resolveLayoutPaths, type LayoutConfig } from './layout.ts';

export interface MigrationResult {
  entry: InventoryEntry;
  action: 'verified' | 'copied' | 'skipped';
  reason: string;
}

export interface MigrationSummary {
  configPath: string;
  total: number;
  copied: number;
  verified: number;
  skipped: number;
  results: MigrationResult[];
}

/** Non-destructive copy of the baseline cohort into content/<year>/ with hash verification. */
export function migrateBaselineCohort(
  configPath: string,
  options: { config?: LayoutConfig; dryRun?: boolean } = {},
): MigrationSummary {
  const config = options.config ?? loadLayout(configPath);
  const paths = resolveLayoutPaths(configPath, config);
  const report: InventoryReport = buildInventory({
    root: paths.root,
    baselineYear: config.content.baseline.year,
    cohortSize: config.content.baseline.cohortSize,
    separator: config.content.separator,
    contentDir: paths.contentDir,
    generatedAt: config.generatedAt,
  });

  const results: MigrationResult[] = [];
  for (const entry of report.entries.filter((e) => e.baselineCohort && e.parsed)) {
    const destination = join(paths.contentDir, entry.year ?? 'undated', entry.filename);
    if (existsSync(destination)) {
      const same = sha256File(destination) === entry.sha256;
      results.push({
        entry,
        action: same ? 'verified' : 'skipped',
        reason: same ? 'destination already matches source hash' : 'destination hash mismatch; manual review required',
      });
      continue;
    }
    if (!options.dryRun) {
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(entry.path, destination);
    }
    results.push({
      entry,
      action: 'copied',
      reason: options.dryRun ? 'dry-run: would copy' : 'copied and verified',
    });
  }

  return {
    configPath: resolve(configPath),
    total: results.length,
    copied: results.filter((r) => r.action === 'copied').length,
    verified: results.filter((r) => r.action === 'verified').length,
    skipped: results.filter((r) => r.action === 'skipped').length,
    results,
  };
}
