/** Idempotent, atomic build engine with output cleanup and failure rollback. */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { buildContentIndex, renderIndexArtifacts, stableJson } from './index/index.ts';
import { listRootMarkdown, sha256Buffer } from './inventory.ts';
import type { ContentIndex, IndexOptions, IndexSourceDocument, RenderedArtifact } from './index/types.ts';

export interface BuildOptions {
  rootDir: string;
  outputDir: string;
  generatedAt?: string;
  indexOptions?: IndexOptions;
  /** Preserve existing output when no input or artifact changed (default true). */
  idempotent?: boolean;
  /** Fail when the index contains broken links (default false). */
  strictLinks?: boolean;
  /** Include root Markdown files in the built output (default true). */
  copyDocuments?: boolean;
  /** Delete ignored/stale files inside outputDir (default true). */
  cleanOutput?: boolean;
  /** Extra files/directories to keep alongside generated artifacts. */
  keepPaths?: string[];
}

export interface BuildResult {
  code: number;
  changed: boolean;
  rolledBack: boolean;
  index: ContentIndex;
  outputDir: string;
  artifacts: string[];
  cleanup: { removedFiles: string[]; removedDirs: string[] };
  error?: string;
}

export class BuildError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'BuildError';
  }
}

const ARTIFACT_NAMES = new Set([
  'content-index.json',
  'searchable-manifest.json',
  'content-index.md',
  'search-catalog.tsv',
  'build-manifest.json',
]);

interface Snapshot {
  dir: string;
  files: Map<string, Buffer>;
}

