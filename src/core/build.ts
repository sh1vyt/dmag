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
export function runBuild(options: BuildOptions): BuildResult {
  const rootDir = resolve(options.rootDir);
  const outputDir = resolve(options.outputDir);
  const idempotent = options.idempotent ?? true;
  const copyDocuments = options.copyDocuments ?? true;
  const cleanOutput = options.cleanOutput ?? true;
  const protectedPaths = new Set(
    (options.keepPaths ?? []).map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '')),
  );

  try {
    if (outputDir === rootDir || outputDir === dirname(rootDir) || rootDir.startsWith(outputDir + '/')) {
      throw new BuildError(`Output directory must not contain or equal the content root: ${outputDir}`);
    }
    const sources = readSourceDocuments(rootDir);
    const index = buildContentIndex(sources, {
      ...options.indexOptions,
      generatedAt: options.indexOptions?.generatedAt ?? options.generatedAt ?? '1970-01-01',
    });
    if (options.strictLinks && index.linkCheck.brokenLinks > 0) {
      throw new BuildError(`Build rejected: ${index.linkCheck.brokenLinks} broken link(s) in index`);
    }

    const artifacts = renderIndexArtifacts(index);
    const targets = targetContents({ index, artifacts, documents: sources, copyDocuments });
    if (!cleanOutput) {
      for (const rel of snapshotOutput(outputDir).files.keys()) {
        if (!targets.has(rel) && ARTIFACT_NAMES.has(rel.split('/')[0]) === false) {
          protectedPaths.add(rel);
        }
      }
    }

    const before = snapshotOutput(outputDir);
    const diff = computeDiff(before, targets, protectedPaths);
    if (!diff.changed && idempotent) {
      const cleanup = { removedFiles: [] as string[], removedDirs: [] as string[] };
      return {
        code: 0,
        changed: false,
        rolledBack: false,
        index,
        outputDir,
        artifacts: [...targets.keys()].sort(),
        cleanup,
      };
    }

    const parent = dirname(outputDir);
    mkdirSync(parent, { recursive: true });
    const staging = join(parent, `.${outputDir.split(/[\\/]/).pop()}-staging-${process.pid}-${Date.now()}`);
    const backup = join(parent, `.${outputDir.split(/[\\/]/).pop()}-backup-${process.pid}-${Date.now()}`);
    let createdBackup = false;
    let swapped = false;

    try {
      rmSync(staging, { recursive: true, force: true });
      mkdirSync(staging, { recursive: true });
      // Seed staging with protected files so unrelated content is preserved.
      for (const [rel, content] of before.files) {
        if (protectedPaths.has(rel)) {
          const full = join(staging, rel);
          mkdirSync(dirname(full), { recursive: true });
          writeFileSync(full, content);
        }
      }
      writeTargets(staging, diff.writes, []);

      if (existsSync(outputDir)) {
        renameSync(outputDir, backup);
        createdBackup = true;
      }
      renameSync(staging, outputDir);
      swapped = true;

      const after = snapshotOutput(outputDir);
      const expected = new Map([...before.files].filter(([rel]) => protectedPaths.has(rel)));
      for (const [rel, content] of targets) {
        expected.set(rel, content);
      }
      for (const [rel, content] of expected) {
        const actual = after.files.get(rel);
        if (!actual || !actual.equals(content)) {
          throw new BuildError(`Post-swap verification failed for ${rel}`);
        }
      }
      for (const rel of after.files.keys()) {
        if (!expected.has(rel)) {
          throw new BuildError(`Unexpected file in output after swap: ${rel}`);
        }
      }

      const removedFiles = [...before.files.keys()].filter((rel) => !after.files.has(rel)).sort();
      const removedDirs = listRecursive(outputDir).dirs.length === 0 ? [] : [];
      void relative;
      void copyFileSync;
      void removedDirs;
      if (createdBackup) {
        rmSync(backup, { recursive: true, force: true });
      }
      return {
        code: 0,
        changed: true,
        rolledBack: false,
        index,
        outputDir,
        artifacts: [...targets.keys()].sort(),
        cleanup: { removedFiles, removedDirs },
      };
    } catch (cause) {
      rmSync(staging, { recursive: true, force: true });
      if (createdBackup) {
        if (swapped) {
          rmSync(outputDir, { recursive: true, force: true });
        }
        renameSync(backup, outputDir);
      } else if (swapped) {
        restoreSnapshot(before);
      }
      throw cause instanceof BuildError
        ? cause
        : new BuildError(`Build failed and was rolled back: ${(cause as Error).message}`, { cause });
    }
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`build: ${error}\n`);
    return {
      code: 1,
      changed: false,
      rolledBack: true,
      index: buildContentIndex([], { generatedAt: '1970-01-01' }),
      outputDir,
      artifacts: [],
      cleanup: { removedFiles: [], removedDirs: [] },
      error,
    };
  }
}
