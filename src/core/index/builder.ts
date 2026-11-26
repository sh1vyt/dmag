/** Deterministic content index builder. Identical inputs produce identical contentHash. */

import { DEFAULT_LINK_POLICY, buildDocumentLinks, checkDocumentLinks } from './links.ts';
import {
  compareStrings,
  deriveDocumentMetadata,
  extractHeadings,
  extractTags,
  hashIndexContent,
  makeDeterministicSlugs,
  normalizeIndexText,
} from './normalize.ts';
import { DEFAULT_TAG_RULES, aggregateCategories, aggregateTags } from './tags.ts';
import { IndexError, type ContentIndex, type IndexDocumentEntry, type IndexOptions, type IndexSourceDocument } from './types.ts';

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

/** Validate source documents and sort them into a canonical order. */
export function canonicalizeSources(documents: readonly IndexSourceDocument[]): IndexSourceDocument[] {
  if (!Array.isArray(documents)) {
    throw new IndexError('documents must be an array');
  }
  const seen = new Set<string>();
  const normalized: IndexSourceDocument[] = [];
  for (const doc of documents) {
    const path = typeof doc?.path === 'string' ? doc.path.replace(/\\/g, '/').replace(/^\.\//, '') : '';
    if (path.length === 0) {
      throw new IndexError('every document must have a non-empty path');
    }
    if (seen.has(path)) {
      throw new IndexError(`duplicate document path in index input: ${path}`);
    }
    if (path.includes('..') || path.startsWith('/')) {
      throw new IndexError(`unsafe document path in index input: ${path}`);
    }
    seen.add(path);
    normalized.push({ ...doc, path, body: typeof doc.body === 'string' ? doc.body : '' });
  }
  return normalized.sort((a, b) => compareStrings(a.path, b.path));
}

function payloadOf(index: Omit<ContentIndex, 'contentHash'>): string {
  return JSON.stringify({
    version: index.version,
    totals: index.totals,
    categories: index.categories,
    tags: index.tags,
    documents: index.documents,
    linkCheck: index.linkCheck,
  });
}

/** Build the full deterministic index from raw source documents. */
export function buildContentIndex(
  documents: readonly IndexSourceDocument[],
  options: IndexOptions = {},
): ContentIndex {
  const sources = canonicalizeSources(documents);
  const tagRules = options.tagRules ?? DEFAULT_TAG_RULES;
  const maxTags = options.maxTagsPerDocument ?? 6;
  const maxBodyChars = options.linkPolicy?.maxBodyChars ?? DEFAULT_LINK_POLICY.maxBodyChars;
  const excerptChars = options.searchExcerptChars ?? 1500;
  const categories = options.categories ?? [];
  const separator = options.separator ?? '--';

  if (!Number.isInteger(maxBodyChars) || maxBodyChars < 0) {
    throw new IndexError(`Invalid maxBodyChars: ${String(maxBodyChars)}`);
  }
  if (!Number.isInteger(excerptChars) || excerptChars < 0) {
    throw new IndexError(`Invalid searchExcerptChars: ${String(excerptChars)}`);
  }

  const derived = sources.map((doc) => ({
    doc,
    meta: deriveDocumentMetadata(doc, categories, separator),
  }));
  const slugs = makeDeterministicSlugs(derived.map(({ meta }) => ({ title: meta.title })));
  const docSet = new Set(sources.map((doc) => doc.path));

  const entries: IndexDocumentEntry[] = derived.map(({ doc, meta }, idx) => {
    const body = doc.body.slice(0, maxBodyChars);
    const tags = extractTags(meta.title, body, tagRules, maxTags);
    const sha256 = doc.sha256 && /^[0-9a-f]{64}$/.test(doc.sha256)
      ? doc.sha256
      : hashIndexContent(doc.path, meta.title, body);
    const bytes = doc.bytes ?? utf8Bytes(body);
    const headings = extractHeadings(body);
    const searchText = normalizeIndexText(
      [meta.title, meta.source, meta.category, ...tags, body.slice(0, excerptChars)].join('\n'),
    );
    return {
      id: `${String(idx + 1).padStart(5, '0')}`,
      path: doc.path,
      slug: slugs[idx],
      title: meta.title,
      source: meta.source,
      category: meta.category,
      year: meta.year,
      tags,
      sha256,
      bytes,
      bodyChars: body.length,
      wordCount: body.trim().length === 0 ? 0 : body.trim().split(/\s+/).length,
      headings,
      links: buildDocumentLinks(doc, docSet, options.linkPolicy),
      searchText,
    };
  });

  const linkCheck = checkDocumentLinks(sources, options.linkPolicy);
  const categoriesAgg = aggregateCategories(entries);
  const tagsAgg = aggregateTags(entries);

  const unsigned: Omit<ContentIndex, 'contentHash'> = {
    version: 1,
    generatedAt: options.generatedAt ?? '1970-01-01',
    totals: {
      documents: entries.length,
      categories: categoriesAgg.length,
      tags: tagsAgg.length,
      tagOccurrences: entries.reduce((sum, entry) => sum + entry.tags.length, 0),
      links: linkCheck.totalLinks,
      brokenLinks: linkCheck.brokenLinks,
      totalBytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    },
    categories: categoriesAgg,
    tags: tagsAgg,
    documents: entries,
    linkCheck,
  };

  return {
    ...unsigned,
    contentHash: hashIndexContent('dmag-content-index-v1', payloadOf(unsigned)),
  };
}

/** Verify that a stored index matches a freshly built one for the same inputs. */
export function verifyIndexIntegrity(
  index: ContentIndex,
  documents: readonly IndexSourceDocument[],
  options: IndexOptions = {},
): { ok: boolean; expectedHash: string; actualHash: string; errors: string[] } {
  const fresh = buildContentIndex(documents, options);
  const errors: string[] = [];
  if (index.contentHash !== fresh.contentHash) {
    errors.push(`contentHash mismatch: stored=${index.contentHash} expected=${fresh.contentHash}`);
  }
  if (index.version !== fresh.version) {
    errors.push(`version mismatch: stored=${index.version} expected=${fresh.version}`);
  }
  if (index.totals.documents !== fresh.totals.documents) {
    errors.push(`document count mismatch: stored=${index.totals.documents} expected=${fresh.totals.documents}`);
  }
  return {
    ok: errors.length === 0,
    expectedHash: fresh.contentHash,
    actualHash: index.contentHash,
    errors,
  };
}
