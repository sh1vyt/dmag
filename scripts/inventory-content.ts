#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { loadLayout, resolveLayoutPaths, LayoutError } from '../src/core/layout.ts';
import { buildInventory, renderInventoryMarkdown, type InventoryReport } from '../src/core/inventory.ts';

export interface InventoryCliOptions {
  configPath?: string;
  writeReport?: boolean;
  json?: boolean;
}

