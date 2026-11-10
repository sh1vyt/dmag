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
