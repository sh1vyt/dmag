import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildInventory, renderInventoryMarkdown, sha256Buffer, escapeTableCell } from '../src/core/inventory.ts';
import { migrateBaselineCohort } from '../src/core/migrate.ts';

function fixture(): { dir: string; configPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'dmag-inv-'));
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
      baseline: { year: '2026', cohortSize: 2, scope: '' },
      migration: { mode: 'non-destructive-copy', steps: [], statuses: ['planned', 'copied', 'verified', 'skipped'], initialStatus: 'planned', preserveRootFiles: true },
    },
    inventory: { output: 'docs/content-inventory.md', sortBy: [], hashAlgorithm: 'sha256' },
  }), 'utf8');
  return { dir, configPath };
}

describe('buildInventory', () => {
  it('hashes, classifies and limits the baseline cohort', () => {
    const { dir } = fixture();
    try {
      writeFileSync(join(dir, '2026 甲--来源A.md'), 'alpha', 'utf8');
      writeFileSync(join(dir, '2026 乙--来源B.md'), 'beta', 'utf8');
      writeFileSync(join(dir, '2026 丙--来源C.md'), 'gamma', 'utf8');
      writeFileSync(join(dir, '2027 丁--来源D.md'), 'delta', 'utf8');
      writeFileSync(join(dir, 'broken.md'), 'x', 'utf8');

      const report = buildInventory({ root: dir, baselineYear: '2026', cohortSize: 2, generatedAt: '2026-10-21' });
      assert.equal(report.totalFiles, 5);
      assert.equal(report.baselineFiles, 2);
      assert.equal(report.parsedFiles, 4);
      assert.equal(report.unparsedFiles, 1);
      assert.equal(report.entries.find((e) => e.filename === '2026 甲--来源A.md')?.sha256, sha256Buffer('alpha'));
      assert.equal(report.entries.find((e) => e.filename === '2026 甲--来源A.md')?.source, '来源A');
      assert.equal(report.entries.find((e) => e.filename === 'broken.md')?.migrationStatus, 'skipped');
      assert.equal(report.statusCounts.planned, 4);
      assert.equal(report.statusCounts.skipped, 1);

      const md = renderInventoryMarkdown(report);
      assert.match(md, /## Baseline Cohort/);
      assert.match(md, /sha256/);
      assert.equal(md.split('| `').length - 1, 10); // 5 entries in both tables
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates options and scans only root files', () => {
    const { dir } = fixture();
    try {
      assert.throws(() => buildInventory({ root: dir, baselineYear: '26' }), /Invalid baselineYear/);
      assert.throws(() => buildInventory({ root: dir, cohortSize: -1 }), /Invalid cohortSize/);
      assert.throws(() => buildInventory({ root: join(dir, 'missing') }), /Cannot scan root/);
      mkdirSync(join(dir, 'content'), { recursive: true });
      writeFileSync(join(dir, 'content', 'nested--src.md'), 'nested', 'utf8');
      assert.equal(buildInventory({ root: dir }).totalFiles, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('escapes pipe characters in Markdown table cells', () => {
    assert.equal(escapeTableCell('a|b\nc'), 'a\\|b c');
  });
});

describe('migrateBaselineCohort', () => {
  it('copies non-destructively and verifies destination hashes', () => {
    const { dir, configPath } = fixture();
    try {
      writeFileSync(join(dir, '2026 甲--来源A.md'), 'alpha', 'utf8');
      writeFileSync(join(dir, '2026 乙--来源B.md'), 'beta', 'utf8');
      writeFileSync(join(dir, '2026 丙--来源C.md'), 'gamma', 'utf8');

      const dry = migrateBaselineCohort(configPath, { dryRun: true });
      assert.equal(dry.copied, 2);
      assert.equal(existsSync(join(dir, 'content/2026/2026 甲--来源A.md')), false);

      const first = migrateBaselineCohort(configPath);
      assert.equal(first.copied, 2);
      assert.equal(existsSync(join(dir, 'content/2026/2026 甲--来源A.md')), true);
      assert.equal(existsSync(join(dir, '2026 甲--来源A.md')), true);

      const second = migrateBaselineCohort(configPath);
      assert.equal(second.verified, 2);
      assert.equal(second.skipped, 0);

      writeFileSync(join(dir, 'content/2026/2026 乙--来源B.md'), 'corrupted', 'utf8');
      const third = migrateBaselineCohort(configPath);
      assert.equal(third.skipped, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
