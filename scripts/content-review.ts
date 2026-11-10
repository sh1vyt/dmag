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

