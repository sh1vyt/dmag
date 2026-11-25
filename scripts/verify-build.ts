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

export function verifyBuild(options: VerifyBuildOptions = {}): VerifyBuildResult {
  const rootDir = resolve(options.rootDir ?? '.');
  const outputDir = resolve(options.outputDir ?? 'dist/content-index');
  const errors: string[] = [];

  for (const name of REQUIRED_ARTIFACTS) {
    if (!existsSync(resolve(outputDir, name))) {
      errors.push(`missing artifact: ${name}`);
    }
  }
  if (errors.length > 0) {
    return { code: 1, ok: false, errors };
  }

  let stored: ContentIndex;
  try {
    stored = JSON.parse(readFileSync(resolve(outputDir, 'content-index.json'), 'utf8')) as ContentIndex;
  } catch (cause) {
    return { code: 1, ok: false, errors: [`cannot parse content-index.json: ${(cause as Error).message}`] };
  }

  const sources: IndexSourceDocument[] = listRootMarkdown(rootDir).map((filename) => {
    const bytes = readFileSync(resolve(rootDir, filename));
    return {
      path: filename,
      title: '',
      body: bytes.toString('utf8'),
      sha256: sha256Buffer(bytes),
      bytes: bytes.length,
    };
  });
  const fresh = buildContentIndex(sources, { generatedAt: stored.generatedAt });

  if (stored.contentHash !== fresh.contentHash) {
    errors.push(`contentHash mismatch: stored=${stored.contentHash} expected=${fresh.contentHash}`);
  }
  const manifestPath = resolve(outputDir, 'build-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    contentHash?: string;
    documentCount?: number;
  };
  if (manifest.contentHash !== fresh.contentHash) {
    errors.push(`build-manifest.json contentHash mismatch: ${String(manifest.contentHash)}`);
  }
  if (manifest.documentCount !== fresh.totals.documents) {
    errors.push(`build-manifest.json documentCount mismatch: ${String(manifest.documentCount)}`);
  }

  for (const name of ['content-index.json', 'searchable-manifest.json']) {
    const onDisk = readFileSync(resolve(outputDir, name), 'utf8');
    if (name === 'content-index.json' && onDisk.trimEnd() !== stableJson(fresh).trimEnd()) {
      errors.push('content-index.json is not in canonical deterministic form');
    }
  }

  for (const doc of fresh.documents) {
    const built = resolve(outputDir, 'documents', doc.path);
    if (!existsSync(built)) {
      errors.push(`missing built document: documents/${doc.path}`);
    }
  }

  if (options.strictLinks && fresh.totals.brokenLinks > 0) {
    errors.push(`strict link check failed: ${fresh.totals.brokenLinks} broken link(s)`);
  }

  const result: VerifyBuildResult = {
    code: errors.length === 0 ? 0 : 1,
    ok: errors.length === 0,
    errors,
    contentHash: fresh.contentHash,
    documentCount: fresh.totals.documents,
    brokenLinks: fresh.totals.brokenLinks,
    artifacts: REQUIRED_ARTIFACTS,
  };
  if (!options.quiet) {
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      process.stdout.write(
        errors.length === 0
          ? `verify-build: ok documents=${result.documentCount} hash=${result.contentHash}\n`
          : `verify-build: FAILED\n${errors.map((e) => `  - ${e}`).join('\n')}\n`,
      );
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1]).replace(/\\/g, '/')}`) {
  const args = process.argv.slice(2);
  process.exitCode = verifyBuild({
    rootDir: args.find((a) => a.startsWith('--root='))?.slice('--root='.length),
    outputDir: args.find((a) => a.startsWith('--out='))?.slice('--out='.length),
    strictLinks: args.includes('--strict-links'),
    json: args.includes('--json'),
    quiet: args.includes('--quiet'),
  }).code;
}
