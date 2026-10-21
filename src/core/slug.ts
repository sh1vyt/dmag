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

