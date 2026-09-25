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
