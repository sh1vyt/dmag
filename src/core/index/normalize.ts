/** Deterministic text normalization, ordering and metadata helpers. */

import { createHash } from 'node:crypto';
import { inferTopic, normalizeSlug, makeUniqueSlug, type ContentTopic } from '../content-model/index.ts';
import { tryParseContentFilename } from '../parse-filename.ts';
import { IndexError, type IndexSourceDocument, type TagRule } from './types.ts';

/** Code-point ordering independent of ICU locale data or host configuration. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Fold BOM, CRLF, compatibility forms and variation selectors; lowercase for matching. */
export function normalizeIndexText(input: string): string {
  if (typeof input !== 'string') {
    return '';
  }
  return input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC')
    .replace(/[\uFE00-\uFE0F\uE0100-\uE01EF]/g, '')
    .toLowerCase();
}

export function hashIndexContent(path: string, title: string, body: string): string {
  return createHash('sha256')
    .update(`${path}\0${title}\0${body}`)
    .digest('hex');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Split a document body into line/heading metadata using normalized line endings. */
export function extractHeadings(body: string): string[] {
  const lines = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const headings: string[] = [];
  for (const line of lines) {
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      const heading = match[1].trim();
      if (heading.length > 0) {
        headings.push(heading);
      }
    }
  }
  return headings;
}

/** Convert a Markdown heading into its deterministic anchor slug. */
export function headingAnchor(heading: string): string {
  return normalizeSlug(heading, { maxLength: 120, fallback: 'section' });
}

/** Derive category, source, title and year from a source document with overrides. */
export function deriveDocumentMetadata(
  doc: IndexSourceDocument,
  categories: readonly string[],
  separator = '--',
): { title: string; source: string; category: string; year: string | null } {
  if (!doc || typeof doc.path !== 'string' || doc.path.trim().length === 0) {
    throw new IndexError('index source document requires a non-empty path');
  }
  const normalizedPath = doc.path.replace(/\\/g, '/').replace(/^\.\//, '');
  const filename = normalizedPath.split('/').pop() ?? normalizedPath;
  const parsed = tryParseContentFilename(filename, separator);
  const fallbackTitle = filename.replace(/\.md$/i, '');
  const title = (doc.title ?? '').trim() || parsed?.title || fallbackTitle;
  const source = (doc.source ?? '').trim() || parsed?.source || 'unknown';
  const inferred = inferTopic(title) as ContentTopic;
  const category = (doc.category ?? '').trim() || inferred;
  if (categories.length > 0 && !categories.includes(category)) {
    throw new IndexError(`Document "${normalizedPath}" has unknown category "${category}"`);
  }
  const year = doc.year === undefined ? parsed?.year ?? null : doc.year;
  return { title, source, category, year };
}

/** Deterministically select tags from configured dictionary rules. */
export function extractTags(
  title: string,
  body: string,
  rules: readonly TagRule[],
  maxTags: number,
): string[] {
  if (!Number.isInteger(maxTags) || maxTags < 0) {
    throw new IndexError(`Invalid maxTagsPerDocument: ${String(maxTags)}`);
  }
  if (maxTags === 0 || rules.length === 0) {
    return [];
  }
  const normalizedTitle = normalizeIndexText(title);
  const normalizedBody = normalizeIndexText(body);
  const scored = new Map<string, { weight: number; occurrences: number; tag: string }>();

  for (const rule of rules) {
    let weight = 0;
    let occurrences = 0;
    for (const keyword of rule.keywords) {
      const needle = normalizeIndexText(keyword);
      if (needle.length === 0) {
        continue;
      }
      const inTitle = countOccurrences(normalizedTitle, needle);
      const inBody = countOccurrences(normalizedBody, needle);
      if (inTitle > 0 || inBody > 0) {
        weight += inTitle * 4 + inBody;
        occurrences += inTitle + inBody;
      }
    }
    if (weight > 0) {
      const existing = scored.get(rule.tag);
      if (!existing || weight > existing.weight || (weight === existing.weight && occurrences > existing.occurrences)) {
        scored.set(rule.tag, { weight, occurrences, tag: rule.tag });
      }
    }
  }

  return [...scored.values()]
    .sort((a, b) => b.weight - a.weight || b.occurrences - a.occurrences || compareStrings(a.tag, b.tag))
    .slice(0, maxTags)
    .map((entry) => entry.tag);
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/** Build a stable, unique slug for a sorted set of document titles. */
export function makeDeterministicSlugs(items: ReadonlyArray<{ title: string }>): string[] {
  const used = new Set<string>();
  return items.map((item) => {
    const slug = makeUniqueSlug(normalizeSlug(item.title), used);
    used.add(slug);
    return slug;
  });
}
