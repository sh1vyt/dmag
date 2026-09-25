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

export function runInventory(argv: string[] = [], options: InventoryCliOptions = {}): {
  code: number;
  report?: InventoryReport;
  output?: string;
  error?: string;
} {
  const configPath = resolve(options.configPath ?? 'config/repository-layout.json');
  const writeReport = options.writeReport ?? !argv.includes('--no-write');
  const json = options.json ?? argv.includes('--json');

  try {
    const config = loadLayout(configPath);
    const paths = resolveLayoutPaths(configPath, config);
    for (const dir of [paths.contentDir, paths.coreDir, paths.scriptsDir, paths.testsDir, paths.docsDir]) {
      mkdirSync(dir, { recursive: true });
    }
    mkdirSync(resolve(paths.contentDir, config.content.baseline.year), { recursive: true });

    const report = buildInventory({
      root: paths.root,
      baselineYear: config.content.baseline.year,
      cohortSize: config.content.baseline.cohortSize,
      separator: config.content.separator,
      contentDir: paths.contentDir,
      generatedAt: config.generatedAt,
      hashAlgorithm: config.inventory.hashAlgorithm,
    });

    const markdown = renderInventoryMarkdown(report);
    if (writeReport) {
      mkdirSync(dirname(paths.inventoryFile), { recursive: true });
      writeFileSync(paths.inventoryFile, markdown, 'utf8');
    }

    const output = json ? JSON.stringify(report, null, 2) : markdown;
    if (!argv.includes('--quiet')) {
      process.stdout.write(output + '\n');
    }
    return { code: 0, report, output };
  } catch (cause) {
    const error = cause instanceof LayoutError || cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`inventory-content: ${error}\n`);
    return { code: 1, error };
  }
}

if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1]).replace(/\\/g, '/')}`) {
  process.exitCode = runInventory(process.argv.slice(2)).code;
}
