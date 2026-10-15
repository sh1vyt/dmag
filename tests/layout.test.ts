import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadLayout, validateLayout, resolveLayoutPaths, LayoutError } from '../src/core/layout.ts';

const configPath = resolve('config/repository-layout.json');

describe('layout config', () => {
  it('loads the repository layout config', () => {
    const config = loadLayout(configPath);
    assert.equal(config.version, 1);
    assert.equal(config.content.baseline.year, '2026');
    assert.equal(config.content.baseline.cohortSize, 60);
    assert.equal(config.inventory.hashAlgorithm, 'sha256');
    assert.equal(config.content.migration.initialStatus, 'planned');
  });

  it('resolves paths relative to the config file parent root', () => {
    const config = loadLayout(configPath);
    const paths = resolveLayoutPaths(configPath, config);
    assert.equal(paths.root, resolve(configPath, '../..'));
    assert.equal(paths.contentDir, join(paths.root, 'content'));
    assert.equal(paths.inventoryFile, join(paths.root, 'docs/content-inventory.md'));
  });

  it('rejects missing files, bad JSON and invalid structures', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dmag-layout-'));
    try {
      assert.throws(() => loadLayout(join(dir, 'missing.json')), LayoutError);
      const badJson = join(dir, 'bad.json');
      writeFileSync(badJson, '{not json', 'utf8');
      assert.throws(() => loadLayout(badJson), LayoutError);
      assert.throws(() => validateLayout(null), LayoutError);
      assert.throws(() => validateLayout({ version: 2 }), LayoutError);
      assert.throws(() => validateLayout({ version: 1, directories: {} }), LayoutError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
