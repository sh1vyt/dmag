import { parseLegacyPath, parseSourceSuffix, parseTitle } from './content-model/index.ts';

export interface ParsedContentFilename {
  filename: string;
  year: string | null;
  title: string;
  source: string;
  stem: string;
}

export class FilenameParseError extends Error {
  readonly filename: string;

  constructor(filename: string, reason: string) {
    super(`Cannot parse content filename "${filename}": ${reason}`);
    this.name = 'FilenameParseError';
    this.filename = filename;
  }
}

const DEFAULT_SEPARATOR = '--';
const FILENAME_RE = /^(?:(?<year>\d{4})\s+)?(?<stem>.+?)(?<sep>--)(?<source>[^--]+)\.md$/;

/**
 * Parse a Markdown content filename into year, title and source suffix.
 * The `year` prefix is optional so non-year files can be classified too.
 */
export function parseContentFilename(filename: string, separator: string = DEFAULT_SEPARATOR): ParsedContentFilename {
  if (typeof filename !== 'string' || filename.trim().length === 0) {
    throw new FilenameParseError(String(filename), 'filename must be a non-empty string');
  }
  if (!filename.endsWith('.md')) {
    throw new FilenameParseError(filename, 'expected .md extension');
  }
  if (separator.length === 0) {
    throw new FilenameParseError(filename, 'separator must be non-empty');
  }

  const escaped = separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(?:(?<year>\\d{4})\\s+)?(?<stem>.+?)(?<sep>${escaped})(?<source>.+)\\.md$`);
  const match = re.exec(filename);
  if (!match || !match.groups) {
    throw new FilenameParseError(filename, 'does not match "<year >title--source.md"');
  }

  const stem = match.groups.stem.trim();
  const source = match.groups.source.trim();
  if (stem.length === 0 || source.length === 0 || source.includes(separator)) {
    throw new FilenameParseError(filename, 'title or source suffix is empty/ambiguous');
  }

  return {
    filename,
    year: match.groups.year ?? null,
    title: stem,
    source,
    stem: `${stem}${separator}${source}`,
  };
}

/** Safely parse, returning null instead of throwing on malformed names. */
export function tryParseContentFilename(
  filename: string,
  separator: string = DEFAULT_SEPARATOR,
): ParsedContentFilename | null {
  try {
    return parseContentFilename(filename, separator);
  } catch {
    return null;
  }
}

export const DEFAULT_FILENAME_PATTERN = FILENAME_RE;
