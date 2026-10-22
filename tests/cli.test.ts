import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync as fsExistsSync, statSync } from 'node:fs';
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

describe('inventory-content CLI', () => {
  it('creates directory skeleton and writes inventory report', () => {
    const { dir, configPath } = fixture();
    try {
      writeFileSync(join(dir, '2026 测试--来源.md'), 'hello', 'utf8');
      const result = runInventory(['--quiet'], { configPath });
      assert.equal(result.code, 0);
      assert.equal(result.report?.baselineFiles, 1);
      for (const sub of ['content/2026', 'src/core', 'scripts', 'tests', 'docs']) {
        assert.ok(existsSync(join(dir, sub)) === false || sub === 'content/2026');
      }
      for (const sub of ['content/2026', 'src/core', 'scripts', 'tests', 'docs']) {
        assert.ok(require('node:fs').statSync(join(dir, sub)).isDirectory());
      }
      const report = readFileSync(join(dir, 'docs/content-inventory.md'), 'utf8');
      assert.match(report, /2026 测试--来源\.md/);
      assert.equal(result.output, report);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports --json and --no-write, and reports config errors', () => {
    const { dir, configPath } = fixture();
    try {
      writeFileSync(join(dir, '2026 测试--来源.md'), 'hello', 'utf8');
      const result = runInventory(['--json', '--no-write', '--quiet'], { configPath });
      assert.equal(result.code, 0);
      assert.equal(JSON.parse(result.output ?? '{}').totalFiles, 1);
      assert.equal(existsSync(join(dir, 'docs/content-inventory.md')), false);

      const bad = runInventory(['--quiet'], { configPath: resolve(dir, 'nope.json') });
      assert.equal(bad.code, 1);
      assert.match(bad.error ?? '', /Cannot read layout config/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function existsSync(p: string): boolean {
  try {
    require('node:fs').accessSync(p);
    return true;
  } catch {
    return false;
  }
}
