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

/** Match a single rule against a document, returning at most `maxHitsPerRule` hits. */
export function matchRule(
  rule: PolicyRule,
  document: PolicyDocumentInput,
  options: MatchOptions = {},
): PolicyHit[] {
  const caseSensitive = options.caseSensitive ?? false;
  const normalizeNfkc = options.normalizeNfkc ?? true;
  const stripVariationSelectors = options.stripVariationSelectors ?? true;
  const fields = options.fields ?? ['title', 'body'];
  const maxHits = options.maxHitsPerRule ?? 5;
  const hits: PolicyHit[] = [];

  for (const field of fields) {
    const raw = document[field];
    if (typeof raw !== 'string' || raw.length === 0) {
      continue;
    }
    const text = normalizeForPolicy(raw, { normalizeNfkc, stripVariationSelectors });
    for (const keyword of rule.keywords) {
      if (hits.length >= maxHits) {
        return hits;
      }
      const pattern = compileKeywordPattern(keyword, caseSensitive);
      const match = pattern.exec(text);
      if (match) {
        hits.push({
          ruleId: rule.id,
          ruleLabel: rule.label,
          category: rule.category,
          severity: rule.severity,
          action: rule.action,
          keyword,
          field,
          offset: match.index,
          excerpt: excerptAround(text, match.index, match[0].length),
        });
      }
    }
  }
  return hits;
}

/** Highest severity among hits; 'clean' when there are no hits. */
export function riskLevelOf(hits: readonly PolicyHit[]): 'blocked' | 'elevated' | 'clean' {
  if (hits.length === 0) {
    return 'clean';
  }
  const maxRank = hits.reduce((max, hit) => Math.max(max, SEVERITY_RANK[hit.severity]), 0);
  return maxRank >= 3 ? 'blocked' : 'elevated';
}

/** Required action among hits: quarantine beats review, which beats allow. */
export function requiredActionOf(hits: readonly PolicyHit[]): PolicyAction {
  if (hits.some((hit) => hit.action === 'quarantine')) {
    return 'quarantine';
  }
  if (hits.some((hit) => hit.action === 'review')) {
    return 'review';
  }
  return 'allow';
}

/** Evaluate every configured rule against a document. */
export function evaluateHits(
  document: PolicyDocumentInput,
  config: ContentPolicyConfig,
  options: MatchOptions = {},
): PolicyHit[] {
  const matchOptions: MatchOptions = {
    caseSensitive: config.matching.caseSensitive,
    normalizeNfkc: config.matching.normalizeNfkc,
    stripVariationSelectors: config.matching.stripVariationSelectors,
    fields: config.matching.fields,
    ...options,
  };
  const hits: PolicyHit[] = [];
  const seen = new Set<string>();
  for (const rule of config.rules) {
    for (const hit of matchRule(rule, document, matchOptions)) {
      const key = `${hit.ruleId}:${hit.field}:${hit.keyword}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push(hit);
      }
    }
  }
  hits.sort((a, b) =>
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
    || a.ruleId.localeCompare(b.ruleId)
    || a.field.localeCompare(b.field)
    || a.offset - b.offset,
  );
  return hits;
}

/**
 * Whether an explicit exemption pattern applies to a hit.
 * Critical findings are never exempted so illegal-lottery引流 cannot be silenced.
 */
export function isExempt(hit: PolicyHit, config: ContentPolicyConfig): boolean {
  if (!config.exemptions.enabled || hit.severity === 'critical') {
    return false;
  }
  return config.exemptions.patterns.some((pattern) => new RegExp(pattern, 'i').test(hit.excerpt));
}

/** Return only actionable hits after applying configured exemptions. */
export function filterActionableHits(
  hits: readonly PolicyHit[],
  config: ContentPolicyConfig,
): PolicyHit[] {
  return hits.filter((hit) => !isExempt(hit, config));
}
