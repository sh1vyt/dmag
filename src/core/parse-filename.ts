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
