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

