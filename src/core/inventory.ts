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

