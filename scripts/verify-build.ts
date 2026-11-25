#!/usr/bin/env node
/** Verify a built content-index directory against the current source documents. */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildContentIndex, stableJson, type ContentIndex, type IndexSourceDocument } from '../src/core/index/index.ts';
import { listRootMarkdown, sha256Buffer } from '../src/core/inventory.ts';

export interface VerifyBuildOptions {
  rootDir?: string;
  outputDir?: string;
  strictLinks?: boolean;
  quiet?: boolean;
  json?: boolean;
}

export interface VerifyBuildResult {
  code: number;
  ok: boolean;
  errors: string[];
  contentHash?: string;
  documentCount?: number;
  brokenLinks?: number;
  artifacts?: string[];
}

const REQUIRED_ARTIFACTS = [
  'content-index.json',
  'searchable-manifest.json',
  'content-index.md',
  'search-catalog.tsv',
  'build-manifest.json',
];

