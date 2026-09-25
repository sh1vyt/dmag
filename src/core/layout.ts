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
