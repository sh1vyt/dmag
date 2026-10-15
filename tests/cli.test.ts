import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInventory } from '../scripts/inventory-content.ts';

function fixture(): { dir: string; configPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'dmag-cli-'));
  mkdirSync(join(dir, 'config'), { recursive: true });
  const configPath = join(dir, 'config/repository-layout.json');
  writeFileSync(configPath, JSON.stringify({
    version: 1,
    generatedAt: '2026-10-21',
    directories: {
      content: { path: 'content', purpose: 'x', yearPattern: 'content/<year>/' },
      core: { path: 'src/core', purpose: 'x' },
      scripts: { path: 'scripts', purpose: 'x' },
      tests: { path: 'tests', purpose: 'x' },
      docs: { path: 'docs', purpose: 'x' },
    },
    content: {
      extension: '.md', rootScanDepth: 1, separator: '--',
      filenamePattern: { regex: '', description: '' },
      sourceSuffix: { separator: '--', normalize: 'trim' },
      baseline: { year: '2026', cohortSize: 1, scope: '' },
      migration: { mode: 'non-destructive-copy', steps: [], statuses: ['planned', 'copied', 'verified', 'skipped'], initialStatus: 'planned', preserveRootFiles: true },
    },
    inventory: { output: 'docs/content-inventory.md', sortBy: [], hashAlgorithm: 'sha256' },
  }), 'utf8');
  return { dir, configPath };
}
