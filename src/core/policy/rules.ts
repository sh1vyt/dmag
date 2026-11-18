/**
 * Deterministic, obfuscation-tolerant keyword matching for high-risk content.
 * Pure logic: no filesystem, clock or random inputs.
 */

import type { ContentPolicyConfig, PolicyAction, PolicyCategory, PolicyRule, PolicySeverity } from './config.ts';

export interface PolicyHit {
  ruleId: string;
  ruleLabel: string;
  category: PolicyCategory;
  severity: PolicySeverity;
  action: PolicyAction;
  keyword: string;
  field: 'title' | 'body';
  /** Zero-based index in the normalized field text. */
  offset: number;
  /** Short contextual snippet around the match for human reviewers. */
  excerpt: string;
}

export interface PolicyDocumentInput {
  path: string;
  title: string;
  body: string;
}

export interface MatchOptions {
  caseSensitive?: boolean;
  normalizeNfkc?: boolean;
  stripVariationSelectors?: boolean;
  fields?: Array<'title' | 'body'>;
  /** Cap hits per rule per document to keep reports readable. */
  maxHitsPerRule?: number;
}

const SEVERITY_RANK: Record<PolicySeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/**
 * Normalize text to defeat common visual obfuscation used in spam titles:
 * NFKC compatibility forms (fullwidth/mathematical alphanumerics), combining
 * variation selectors, zero-width joiners, and control/invisible characters.
 */
export function normalizeForPolicy(
  input: string,
  options: { normalizeNfkc?: boolean; stripVariationSelectors?: boolean } = {},
): string {
  if (typeof input !== 'string') {
    return '';
  }
  let text = input.normalize('NFKC');
  if (options.stripVariationSelectors !== false) {
    text = text.replace(/[\uFE00-\uFE0F\uE0100-\uE01EF\u200B-\u200F\u2060-\u206F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E]/g, '');
  }
  // Collapse whitespace so spaced-out characters ("快 3", "必 中") still match.
  return text.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Compile a keyword into a whitespace-tolerant regular expression. */
export function compileKeywordPattern(keyword: string, caseSensitive: boolean): RegExp {
  const pattern = Array.from(keyword)
    .map((char) => (/\s/.test(char) ? '\\s*' : escapeRegExp(char)))
    .join('\\s*');
  return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
}

function excerptAround(text: string, offset: number, length: number): string {
  const start = Math.max(0, offset - 12);
  const end = Math.min(text.length, offset + length + 12);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}
