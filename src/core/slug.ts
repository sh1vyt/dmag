/**
 * Deterministic slug normalization for migrated Markdown documents.
 * Pure logic: no filesystem or Node-specific APIs.
 */

export interface SlugOptions {
  /** Maximum length of the normalized slug (default 72 characters). */
  maxLength?: number;
  /** Word separator used between normalized tokens (default '-'). */
  separator?: string;
  /** Value returned when normalization removes every character. */
  fallback?: string;
}

export class SlugError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SlugError';
  }
}

const DEFAULT_MAX_LENGTH = 72;
const DEFAULT_SEPARATOR = '-';
const DEFAULT_FALLBACK = 'document';

/**
 * Normalize arbitrary text into a lowercase, URL/filename-safe slug.
 * Unicode letters and digits (including CJK) are preserved; punctuation and
 * whitespace collapse into a single separator.
 */
