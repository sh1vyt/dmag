import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildInventory, sha256File, type InventoryEntry, type InventoryReport } from './inventory.ts';
import { loadLayout, resolveLayoutPaths, type LayoutConfig } from './layout.ts';

export interface MigrationResult {
  entry: InventoryEntry;
  action: 'verified' | 'copied' | 'skipped';
  reason: string;
}

