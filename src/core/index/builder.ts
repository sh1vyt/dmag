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
