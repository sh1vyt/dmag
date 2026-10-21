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

export const DEFAULT_SEPARATOR = '--';

/**
 * Parse a Markdown content filename into year, title and source suffix.
 * Delegates to the canonical content-model helpers; the year prefix is optional
 * so non-year files can be classified too.
 */
export function parseContentFilename(
  filename: string,
  separator: string = DEFAULT_SEPARATOR,
): ParsedContentFilename {
  if (typeof filename !== 'string' || filename.trim().length === 0) {
    throw new FilenameParseError(String(filename), 'filename must be a non-empty string');
  }
  if (!filename.endsWith('.md')) {
    throw new FilenameParseError(filename, 'expected .md extension');
  }
  if (separator.length === 0) {
    throw new FilenameParseError(filename, 'separator must be non-empty');
  }

  try {
    const parsed = parseLegacyPath(filename, separator);
    return {
      filename,
      year: parsed.year,
      title: parsed.parsedTitle.title,
      source: parsed.sourceSuffix.source,
      stem: `${parsed.parsedTitle.title}${separator}${parsed.sourceSuffix.source}`,
    };
  } catch (cause) {
    throw new FilenameParseError(filename, (cause as Error).message);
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
