export interface ParsedContentFilename {
  filename: string;
  year: string | null;
  title: string;
  source: string;
  stem: string;
}

export class FilenameParseError extends Error {
  constructor(public readonly filename: string, reason: string) {
    super(`Cannot parse content filename "${filename}": ${reason}`);
    this.name = 'FilenameParseError';
  }
}

const DEFAULT_SEPARATOR = '--';
const FILENAME_RE = /^(?:(?<year>\d{4})\s+)?(?<stem>.+?)(?<sep>--)(?<source>[^--]+)\.md$/;

/**
 * Parse a Markdown content filename into year, title and source suffix.
 * The `year` prefix is optional so non-year files can be classified too.
 */
