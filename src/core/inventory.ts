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

export function buildInventory(options: InventoryOptions): InventoryReport {
  const root = resolve(options.root);
  const baselineYear = options.baselineYear ?? '2026';
  const cohortSize = options.cohortSize ?? 60;
  const separator = options.separator ?? '--';
  const contentDir = options.contentDir ?? join(root, 'content');
  const generatedAt = options.generatedAt ?? new Date().toISOString().slice(0, 10);

  if (!/^\d{4}$/.test(baselineYear)) {
    throw new Error(`Invalid baselineYear: ${baselineYear}`);
  }
  if (!Number.isInteger(cohortSize) || cohortSize < 0) {
    throw new Error(`Invalid cohortSize: ${cohortSize}`);
  }

  const files = listRootMarkdown(root);
  const statusCounts: Record<MigrationStatus, number> = {
    planned: 0,
    copied: 0,
    verified: 0,
    skipped: 0,
  };
  let baselineIndex = 0;

  const entries: InventoryEntry[] = files.map((filename) => {
    const path = join(root, filename);
    const data = readFileSync(path);
    const sha256 = sha256Buffer(data);
    const parsed: ParsedContentFilename | null = tryParseContentFilename(filename, separator);
    const year = parsed?.year ?? null;
    const baselineCohort =
      year === baselineYear && baselineIndex < cohortSize ? (baselineIndex++, true) : false;
    const destinationPath = join(contentDir, year ?? 'undated', filename);
    const { destinationSha256, migrationStatus } = parsed
      ? resolveStatus(sha256, destinationPath)
      : { destinationSha256: null, migrationStatus: 'skipped' as MigrationStatus };

    statusCounts[migrationStatus]++;

    return {
      filename,
      path,
      relativePath: relative(root, path).replace(/\\/g, '/'),
      sizeBytes: statSync(path).size,
      sha256,
      year,
      title: parsed?.title ?? filename.replace(/\.md$/i, ''),
      source: parsed?.source ?? 'unknown',
      parsed: parsed !== null,
      parseError: parsed ? null : 'filename does not match year/title--source.md',
      baselineCohort,
      destinationPath,
      destinationSha256,
      migrationStatus,
    };
  });

  return {
    generatedAt,
    root,
    relativeRoot: relative(process.cwd(), root).replace(/\\/g, '/') || '.',
    algorithm: 'sha256',
    baselineYear,
    cohortSize,
    totalFiles: entries.length,
    baselineFiles: entries.filter((e) => e.baselineCohort).length,
    parsedFiles: entries.filter((e) => e.parsed).length,
    unparsedFiles: entries.filter((e) => !e.parsed).length,
    statusCounts,
    entries,
  };
}

/** Escape pipe characters so values remain valid inside Markdown tables. */
export function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function renderInventoryMarkdown(report: InventoryReport): string {
  const lines: string[] = [
    '# Content Inventory Baseline',
    '',
    `Generated: ${report.generatedAt}`,
    '',
    `- Algorithm: \`${report.algorithm}\``,
    `- Root scanned: \`${report.relativeRoot ?? 'root'}\``,
    `- Baseline year: ${report.baselineYear} (cohort size ${report.cohortSize})`,
    `- Total Markdown files: ${report.totalFiles}`,
    `- Baseline cohort files: ${report.baselineFiles}`,
    `- Parsed filenames: ${report.parsedFiles} (unparsed: ${report.unparsedFiles})`,
    `- Migration status: planned=${report.statusCounts.planned}, copied=${report.statusCounts.copied}, verified=${report.statusCounts.verified}, skipped=${report.statusCounts.skipped}`,
    '',
    '## Baseline Cohort',
    '',
    '| # | Filename | Title | Source | Size (bytes) | SHA-256 | Status |',
    '| ---: | --- | --- | --- | ---: | --- | --- |',
  ];

  const baseline = report.entries.filter((e) => e.baselineCohort);
  baseline.forEach((entry, idx) => {
    lines.push(
      `| ${idx + 1} | ${escapeTableCell(entry.filename)} | ${escapeTableCell(entry.title)} | ${escapeTableCell(entry.source)} | ${entry.sizeBytes} | \`${entry.sha256}\` | ${entry.migrationStatus} |`,
    );
  });

  lines.push('', '## All Root Files', '', '| Filename | Year | Title | Source | SHA-256 | In Cohort | Status |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const entry of report.entries) {
    lines.push(
      `| ${escapeTableCell(entry.filename)} | ${entry.year ?? '-'} | ${escapeTableCell(entry.title)} | ${escapeTableCell(entry.source)} | \`${entry.sha256}\` | ${entry.baselineCohort ? 'yes' : 'no'} | ${entry.migrationStatus} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function parseFilenameStrict(filename: string, separator?: string): ParsedContentFilename {
  return parseContentFilename(filename, separator);
}
