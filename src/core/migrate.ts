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
