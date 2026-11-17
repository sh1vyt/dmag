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

