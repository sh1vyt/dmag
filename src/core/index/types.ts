/** Types for the deterministic content index, category/tag aggregation and link checks. */

export interface IndexSourceDocument {
  /** POSIX-style path relative to the content root. */
  path: string;
  title: string;
  body: string;
  source?: string;
  category?: string;
  year?: string | null;
  /** Optional precomputed SHA-256 of raw file bytes; derived from content when omitted. */
  sha256?: string;
  bytes?: number;
}

export interface IndexLink {
  /** Raw target as written in Markdown. */
  raw: string;
  /** Normalized classification of the target. */
  kind: 'internal' | 'external' | 'anchor' | 'other';
  /** Resolved POSIX path for internal links, or hostname for external links. */
  target: string | null;
  /** 1-based line number within the source document. */
  line: number;
  /** Link syntax that produced the target. */
  syntax: 'inline' | 'image' | 'reference' | 'autolink';
  /** True when the target resolves to another indexed document. */
  resolved: boolean;
}

export type LinkIssueCode =
  | 'LINK_EMPTY_TARGET'
  | 'LINK_TARGET_MISSING'
  | 'LINK_ANCHOR_MISSING'
  | 'LINK_SELF_REFERENCE'
  | 'LINK_UNSAFE_SCHEME'
  | 'LINK_EXTERNAL_UNLISTED';

export interface LinkIssue {
  code: LinkIssueCode;
  severity: 'error' | 'warning';
  path: string;
  line: number;
  raw: string;
  target: string | null;
  message: string;
}

export interface CrossLinkEdge {
  from: string;
  to: string;
  raw: string;
  line: number;
}

export interface LinkCheckResult {
  totalLinks: number;
  internalLinks: number;
  externalLinks: number;
  anchorLinks: number;
  brokenLinks: number;
  unresolvedInternal: number;
  externalDomains: Record<string, number>;
  crossLinks: CrossLinkEdge[];
  issues: LinkIssue[];
}

export interface IndexDocumentEntry {
  id: string;
  path: string;
  slug: string;
  title: string;
  source: string;
  category: string;
  year: string | null;
  tags: string[];
  sha256: string;
  bytes: number;
  bodyChars: number;
  wordCount: number;
  headings: string[];
  links: IndexLink[];
  /** Lowercase normalized searchable text (title, source, category, tags, body excerpt). */
  searchText: string;
}

export interface CategoryAggregate {
  category: string;
  count: number;
  totalBytes: number;
  totalTags: number;
  uniqueTags: number;
  documents: string[];
}

export interface TagAggregate {
  tag: string;
  count: number;
  categories: Record<string, number>;
  documents: string[];
}

export interface ContentIndex {
  version: number;
  /** Hash of the deterministic payload; independent of generatedAt and filesystem metadata. */
  contentHash: string;
  generatedAt: string;
  totals: {
    documents: number;
    categories: number;
    tags: number;
    tagOccurrences: number;
    links: number;
    brokenLinks: number;
    totalBytes: number;
  };
  categories: CategoryAggregate[];
  tags: TagAggregate[];
  documents: IndexDocumentEntry[];
  linkCheck: LinkCheckResult;
}

export interface TagRule {
  tag: string;
  keywords: string[];
}

export interface IndexLinkPolicy {
  /** When non-empty, external hosts outside this list produce a warning. */
  allowExternalDomains: string[];
  checkAnchors: boolean;
  treatSelfLinkAsIssue: boolean;
  unsafeSchemes: string[];
  maxBodyChars: number;
}

export interface IndexOptions {
  generatedAt?: string;
  tagRules?: readonly TagRule[];
  maxTagsPerDocument?: number;
  categories?: readonly string[];
  linkPolicy?: Partial<IndexLinkPolicy>;
  separator?: string;
  searchExcerptChars?: number;
}

export interface RenderedArtifact {
  /** POSIX-style path relative to the output directory. */
  path: string;
  content: string;
}

export class IndexError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'IndexError';
  }
}
