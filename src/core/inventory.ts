import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseContentFilename, tryParseContentFilename, type ParsedContentFilename } from './parse-filename.ts';

export type MigrationStatus = 'planned' | 'copied' | 'verified' | 'skipped';

export interface InventoryEntry {
  filename: string;
  path: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
  year: string | null;
  title: string;
  source: string;
  parsed: boolean;
  parseError: string | null;
  baselineCohort: boolean;
  destinationPath: string;
  destinationSha256: string | null;
  migrationStatus: MigrationStatus;
}

export interface InventoryReport {
  generatedAt: string;
  root: string;
  relativeRoot: string;
  algorithm: 'sha256';
  baselineYear: string;
  cohortSize: number;
  totalFiles: number;
  baselineFiles: number;
  parsedFiles: number;
  unparsedFiles: number;
  statusCounts: Record<MigrationStatus, number>;
  entries: InventoryEntry[];
}

export interface InventoryOptions {
  root: string;
  baselineYear?: string;
  cohortSize?: number;
  separator?: string;
  contentDir?: string;
  generatedAt?: string;
  hashAlgorithm?: 'sha256';
}

export function sha256Buffer(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function sha256File(filePath: string): string {
  return sha256Buffer(readFileSync(filePath));
}

export function listRootMarkdown(root: string): string[] {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch (cause) {
    throw new Error(`Cannot scan root directory ${root}: ${(cause as Error).message}`);
  }
  return names
    .filter((name) => name.toLowerCase().endsWith('.md'))
    .filter((name) => {
      try {
        return statSync(join(root, name)).isFile();
      } catch {
        return false;
      }
    })
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function resolveStatus(sourceHash: string, destinationPath: string): {
  destinationSha256: string | null;
  migrationStatus: MigrationStatus;
} {
  if (!existsSync(destinationPath)) {
    return { destinationSha256: null, migrationStatus: 'planned' };
  }
  const destinationSha256 = sha256File(destinationPath);
  return {
    destinationSha256,
    migrationStatus: destinationSha256 === sourceHash ? 'verified' : 'copied',
  };
}
