#!/usr/bin/env node
/**
 * Content policy & review CLI.
 *
 * Scans root Markdown files, evaluates high-risk keywords, isolates unapproved
 * content into content/quarantine/, and writes the risk-hit report plus a
 * publish index containing only approved documents.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  buildPublishIndex,
  escapeTableCell,
  hashDocumentContent,
  loadPolicyConfig,
  loadReviewState,
  renderPolicyReportMarkdown,
  evaluatePolicy,
  type ContentPolicyConfig,
  type PolicyInputDocument,
  type PolicyReport,
  type PublishIndex,
} from '../src/core/policy/index.ts';
import { listRootMarkdown, sha256Buffer } from '../src/core/inventory.ts';

export interface ContentReviewCliOptions {
  rootDir?: string;
  configPath?: string;
  reviewStatePath?: string | null;
  write?: boolean;
  json?: boolean;
  quiet?: boolean;
  generatedAt?: string;
}

export interface ContentReviewCliResult {
  code: number;
  report?: PolicyReport;
  publishIndex?: PublishIndex;
  output?: string;
  error?: string;
  quarantineDir?: string;
}

function readInputDocuments(rootDir: string, separator: string): PolicyInputDocument[] {
  return listRootMarkdown(rootDir).map((filename) => {
    const path = join(rootDir, filename);
    const raw = readFileSync(path);
    const body = raw.toString('utf8');
    const title = filename.replace(/\.md$/i, '');
    return {
      path: filename,
      title,
      body,
      sha256: hashDocumentContent(filename, title, body),
      source: undefined,
      category: undefined,
    };
  });
  void separator;
}

function quarantineFilename(path: string): string {
  return path.replace(/[\\/]/g, '__').replace(/[^a-zA-Z0-9\u4e00-\u9fff._-]/g, '_');
}

export function syncQuarantine(
  rootDir: string,
  report: PolicyReport,
  config: ContentPolicyConfig,
  manifestPath: string,
  dryRun: boolean,
): string {
  const quarantineDir = resolve(rootDir, config.approval.quarantineDir);
  if (!dryRun) {
    mkdirSync(quarantineDir, { recursive: true });
  }
  const manifest = {
    version: 1,
    generatedAt: report.generatedAt,
    quarantineDir: config.approval.quarantineDir,
    entries: report.documents.filter((doc) => doc.quarantined).map((doc) => ({
      originalPath: doc.path,
      quarantinePath: `${config.approval.quarantineDir}/${quarantineFilename(doc.path)}`,
      sha256: doc.sha256,
      riskLevel: doc.riskLevel,
      reviewStatus: doc.reviewStatus,
      ruleIds: doc.ruleIds,
      reason: doc.reason,
    })),
  };

  if (!dryRun) {
    for (const entry of manifest.entries) {
      const source = join(rootDir, entry.originalPath);
      const destination = join(rootDir, entry.quarantinePath);
      if (existsSync(source)) {
        const bytes = readFileSync(source);
        if (!existsSync(destination) || sha256Buffer(bytes) !== sha256Buffer(readFileSync(destination))) {
          mkdirSync(dirname(destination), { recursive: true });
          copyFileSync(source, destination);
        }
      }
    }
    // Remove stale quarantined copies whose documents were approved or removed.
    const active = new Set(manifest.entries.map((e) => e.quarantinePath));
    for (const name of listRootMarkdown(quarantineDir)) {
      const rel = `${config.approval.quarantineDir}/${name}`;
      if (!active.has(rel)) {
        unlinkSync(join(quarantineDir, name));
      }
    }
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  return quarantineDir;
}

export function runContentReview(argv: string[] = [], options: ContentReviewCliOptions = {}): ContentReviewCliResult {
  const rootDir = resolve(options.rootDir ?? '.');
  const configPath = resolve(options.configPath ?? 'config/content-policy.json');
  const reviewStatePath = options.reviewStatePath === undefined
    ? join(rootDir, 'config/review-state.json')
    : options.reviewStatePath;
  const write = options.write ?? !argv.includes('--no-write');
  const json = options.json ?? argv.includes('--json');
  const quiet = options.quiet ?? argv.includes('--quiet');

  try {
    const config = loadPolicyConfig(configPath);
    const reviewState = loadReviewState(
      reviewStatePath,
      config.approval.defaultStatus,
      config.approval.statuses,
    );
    const documents = readInputDocuments(rootDir, config.approval.quarantineDir);
    const report = evaluatePolicy(documents, {
      config,
      reviewState,
      generatedAt: options.generatedAt,
      configPath: resolve(configPath),
    });
    const publishIndex = buildPublishIndex(report);

    let quarantineDir = resolve(rootDir, config.approval.quarantineDir);
    if (write) {
      quarantineDir = syncQuarantine(
        rootDir,
        report,
        config,
        resolve(rootDir, config.report.quarantineManifest),
        false,
      );
      const reportPath = resolve(rootDir, config.report.output);
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, renderPolicyReportMarkdown(report), 'utf8');
      const indexPath = resolve(rootDir, config.report.indexOutput);
      mkdirSync(dirname(indexPath), { recursive: true });
      writeFileSync(indexPath, JSON.stringify(publishIndex, null, 2) + '\n', 'utf8');
    } else {
      syncQuarantine(
        rootDir,
        report,
        config,
        resolve(rootDir, config.report.quarantineManifest),
        true,
      );
    }

    const output = json
      ? JSON.stringify({ report, publishIndex }, null, 2)
      : renderPolicyReportMarkdown(report);
    if (!quiet) {
      process.stdout.write(
        json
          ? output + '\n'
          : `content-review: scanned=${report.totals.scanned} publishable=${report.totals.publishable} quarantined=${report.totals.quarantined} hits=${report.totals.hits}\n`,
      );
    }
    return { code: 0, report, publishIndex, output, quarantineDir };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`content-review: ${error}\n`);
    return { code: 1, error };
  }
}

export { escapeTableCell };

if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1]).replace(/\\/g, '/')}`) {
  process.exitCode = runContentReview(process.argv.slice(2)).code;
}
