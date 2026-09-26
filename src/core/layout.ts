import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

export interface DirectorySpec {
  path: string;
  purpose: string;
}

export interface LayoutConfig {
  version: number;
  generatedAt: string;
  directories: {
    content: DirectorySpec & { yearPattern: string };
    core: DirectorySpec;
    scripts: DirectorySpec;
    tests: DirectorySpec;
    docs: DirectorySpec;
  };
  content: {
    extension: string;
    rootScanDepth: number;
    separator: string;
    filenamePattern: { regex: string; description: string };
    sourceSuffix: { separator: string; normalize: string };
    baseline: { year: string; cohortSize: number; scope: string };
    migration: {
      mode: string;
      steps: string[];
      statuses: string[];
      initialStatus: string;
      preserveRootFiles: boolean;
    };
  };
  inventory: { output: string; sortBy: string[]; hashAlgorithm: string };
}

export class LayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LayoutError';
  }
}

export function loadLayout(configPath: string): LayoutConfig {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf8');
  } catch (cause) {
    throw new LayoutError(`Cannot read layout config at ${configPath}: ${(cause as Error).message}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new LayoutError(`Invalid JSON in ${configPath}: ${(cause as Error).message}`);
  }

  return validateLayout(parsed);
}

export function validateLayout(value: unknown): LayoutConfig {
  if (typeof value !== 'object' || value === null) {
    throw new LayoutError('Layout config must be a JSON object');
  }
  const config = value as Record<string, unknown>;
  if (config.version !== 1) {
    throw new LayoutError(`Unsupported layout config version: ${String(config.version)}`);
  }

  const directories = config.directories as Record<string, unknown> | undefined;
  if (!directories || typeof directories !== 'object') {
    throw new LayoutError('Layout config must define "directories"');
  }
  for (const key of ['content', 'core', 'scripts', 'tests', 'docs']) {
    const spec = directories[key] as Record<string, unknown> | undefined;
    if (!spec || typeof spec.path !== 'string' || spec.path.length === 0) {
      throw new LayoutError(`Missing directory spec for "${key}"`);
    }
  }

  const content = config.content as Record<string, unknown> | undefined;
  if (!content || typeof content !== 'object') {
    throw new LayoutError('Layout config must define "content"');
  }
  const baseline = content.baseline as Record<string, unknown> | undefined;
  if (!baseline || !/^\d{4}$/.test(String(baseline.year))) {
    throw new LayoutError('content.baseline.year must be a 4-digit year');
  }
  if (!Number.isInteger(baseline.cohortSize) || (baseline.cohortSize as number) < 0) {
    throw new LayoutError('content.baseline.cohortSize must be a non-negative integer');
  }

  const inventory = config.inventory as Record<string, unknown> | undefined;
  if (!inventory || typeof inventory.output !== 'string' || inventory.output.length === 0) {
    throw new LayoutError('Layout config must define "inventory.output"');
  }
  if (inventory.hashAlgorithm !== 'sha256') {
    throw new LayoutError(`Unsupported hash algorithm: ${String(inventory.hashAlgorithm)}`);
  }

  const migration = content.migration as Record<string, unknown> | undefined;
  if (!migration || !Array.isArray(migration.statuses) || migration.statuses.length === 0) {
    throw new LayoutError('content.migration.statuses must be a non-empty array');
  }
  if (!migration.statuses.includes(migration.initialStatus)) {
    throw new LayoutError('content.migration.initialStatus must appear in statuses');
  }

  return config as unknown as LayoutConfig;
}

export function resolveLayoutPaths(configPath: string, config: LayoutConfig): {
  root: string;
  contentDir: string;
  coreDir: string;
  scriptsDir: string;
  testsDir: string;
  docsDir: string;
  inventoryFile: string;
} {
  const root = resolve(dirname(configPath), '..');
  return {
    root,
    contentDir: resolve(root, config.directories.content.path),
    coreDir: resolve(root, config.directories.core.path),
    scriptsDir: resolve(root, config.directories.scripts.path),
    testsDir: resolve(root, config.directories.tests.path),
    docsDir: resolve(root, config.directories.docs.path),
    inventoryFile: resolve(root, config.inventory.output),
  };
}
