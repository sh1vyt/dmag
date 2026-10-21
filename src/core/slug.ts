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
export function normalizeSlug(input: string, options: SlugOptions = {}): string {
  if (typeof input !== 'string') {
    throw new SlugError('slug input must be a string');
  }
  const maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
  const separator = options.separator ?? DEFAULT_SEPARATOR;
  const fallback = options.fallback ?? DEFAULT_FALLBACK;

  if (!Number.isInteger(maxLength) || maxLength < 1) {
    throw new SlugError(`Invalid maxLength: ${String(maxLength)}`);
  }
  if (separator.length === 0 || !/^[\p{L}\p{N}_-]+$/u.test(separator)) {
    throw new SlugError(`Invalid slug separator: ${separator}`);
  }

  let normalized = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, separator)
    .replace(new RegExp(`${escapeRegExp(separator)}{2,}`, 'g'), separator)
    .replace(new RegExp(`^${escapeRegExp(separator)}|${escapeRegExp(separator)}$`, 'g'), '');

  if (normalized.length > maxLength) {
    normalized = normalized.slice(0, maxLength);
    const lastSeparator = normalized.lastIndexOf(separator);
    if (lastSeparator > Math.floor(maxLength / 2)) {
      normalized = normalized.slice(0, lastSeparator);
    }
    normalized = normalized.replace(new RegExp(`${escapeRegExp(separator)}+$`), '');
  }

  return normalized.length > 0 ? normalized : fallback;
}

/** Build a slug unique within `used`, appending -2, -3, ... on collision. */
export function makeUniqueSlug(base: string, used: ReadonlySet<string>, options: SlugOptions = {}): string {
  const normalized = normalizeSlug(base, options);
  if (!used.has(normalized)) {
    return normalized;
  }
  const separator = options.separator ?? DEFAULT_SEPARATOR;
  let suffix = 2;
  while (used.has(`${normalized}${separator}${suffix}`)) {
    suffix++;
  }
  return `${normalized}${separator}${suffix}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
