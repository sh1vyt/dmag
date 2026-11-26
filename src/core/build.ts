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

function listRecursive(dir: string, rel = ''): { files: string[]; dirs: string[] } {
  const files: string[] = [];
  const dirs: string[] = [];
  if (!existsSync(dir)) {
    return { files, dirs };
  }
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const childRel = rel ? `${rel}/${name}` : name;
    const stat = statSync(full);
    if (stat.isDirectory()) {
      dirs.push(childRel);
      const nested = listRecursive(full, childRel);
      files.push(...nested.files);
      dirs.push(...nested.dirs);
    } else if (stat.isFile()) {
      files.push(childRel);
    }
  }
  return { files, dirs };
}

function snapshotOutput(dir: string): Snapshot {
  const { files } = listRecursive(dir);
  const contents = new Map<string, Buffer>();
  for (const rel of files) {
    contents.set(rel, readFileSync(join(dir, rel)));
  }
  return { dir, files: contents };
}

function targetContents(result: {
  index: ContentIndex;
  artifacts: RenderedArtifact[];
  documents: IndexSourceDocument[];
  copyDocuments: boolean;
}): Map<string, Buffer> {
  const targets = new Map<string, Buffer>();
  for (const artifact of result.artifacts) {
    targets.set(artifact.path, Buffer.from(artifact.content, 'utf8'));
  }
  const manifest = stableJson({
    version: 1,
    contentHash: result.index.contentHash,
    documentCount: result.index.totals.documents,
    artifactNames: [...result.artifacts.map((a) => a.path), 'build-manifest.json'].sort(),
    documents: result.index.documents.map((doc) => ({ path: doc.path, sha256: doc.sha256 })),
  });
  targets.set('build-manifest.json', Buffer.from(manifest, 'utf8'));
  if (result.copyDocuments) {
    for (const doc of result.documents) {
      targets.set(`documents/${doc.path}`, Buffer.from(doc.body, 'utf8'));
    }
  }
  return targets;
}

function computeDiff(current: Snapshot, targets: Map<string, Buffer>, protectedPaths: Set<string>): {
  changed: boolean;
  writes: Array<[string, Buffer]>;
  removals: string[];
} {
  const writes: Array<[string, Buffer]> = [];
  for (const [rel, content] of [...targets.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const existing = current.files.get(rel);
    if (!existing || !existing.equals(content)) {
      writes.push([rel, content]);
    }
  }
  const removals = [...current.files.keys()]
    .filter((rel) => !targets.has(rel) && !protectedPaths.has(rel))
    .sort();
  return { changed: writes.length > 0 || removals.length > 0, writes, removals };
}

function restoreSnapshot(snapshot: Snapshot): void {
  const dir = snapshot.dir;
  const current = listRecursive(dir);
  for (const rel of current.files) {
    if (!snapshot.files.has(rel)) {
      rmSync(join(dir, rel), { force: true });
    }
  }
  for (const rel of [...current.dirs].sort((a, b) => b.length - a.length)) {
    rmSync(join(dir, rel), { recursive: true, force: true });
  }
  for (const [rel, content] of snapshot.files) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function writeTargets(dir: string, writes: Array<[string, Buffer]>, removals: string[]): void {
  for (const rel of removals) {
    rmSync(join(dir, rel), { force: true });
  }
  for (const [rel, content] of writes) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function readSourceDocuments(rootDir: string): IndexSourceDocument[] {
  const root = resolve(rootDir);
  return listRootMarkdown(root).map((filename) => {
    const full = join(root, filename);
    const bytes = readFileSync(full);
    const body = bytes.toString('utf8');
    return {
      path: filename,
      title: '',
      body,
      sha256: sha256Buffer(bytes),
      bytes: bytes.length,
    };
  });
}

/** Perform a deterministic build into a staging directory and swap it in atomically. */
