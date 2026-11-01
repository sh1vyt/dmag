/** Shared domain types for the content boundary-validation pipeline. */

export type Severity = 'error' | 'warning';

export type FieldName =
  | 'path'
  | 'file'
  | 'encoding'
  | 'title'
  | 'date'
  | 'source'
  | 'category'
  | 'slug'
  | 'body';

export type RuleCode =
  | 'PATH_EMPTY'
  | 'PATH_ABSOLUTE'
  | 'PATH_TRAVERSAL'
  | 'PATH_UNSAFE_CHAR'
  | 'PATH_TOO_LONG'
  | 'PATH_NOT_MARKDOWN'
  | 'PATH_SYMLINK'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'ENCODING_INVALID_UTF8'
  | 'ENCODING_BOM'
  | 'ENCODING_REPLACEMENT_CHAR'
  | 'ENCODING_CONTROL_CHAR'
  | 'ENCODING_SURROGATE'
  | 'TITLE_EMPTY'
  | 'TITLE_TOO_LONG'
  | 'TITLE_UNSAFE_CHAR'
  | 'DATE_MISSING'
  | 'DATE_INVALID'
  | 'DATE_OUT_OF_RANGE'
  | 'DATE_MISMATCH'
  | 'SOURCE_EMPTY'
  | 'SOURCE_TOO_LONG'
  | 'SOURCE_UNSAFE_CHAR'
  | 'CATEGORY_EMPTY'
  | 'CATEGORY_TOO_LONG'
  | 'CATEGORY_UNSAFE_CHAR'
  | 'CATEGORY_UNKNOWN'
  | 'SLUG_EMPTY'
  | 'SLUG_DUPLICATE'
  | 'BODY_EMPTY'
  | 'BODY_TOO_SHORT'
  | 'BODY_TOO_LONG';

export interface ValidationIssue {
  code: RuleCode;
  field: FieldName;
  severity: Severity;
  message: string;
  suggestion: string;
}

export interface Limits {
  maxPathLength: number;
  maxFileBytes: number;
  minBodyChars: number;
  maxBodyChars: number;
  maxTitleChars: number;
  maxSourceChars: number;
  maxCategoryChars: number;
  maxSlugLength: number;
  minYear: number;
  maxYear: number;
}

export interface PipelineConfig {
  rootDir: string;
  contentDir: string;
  quarantineDir: string;
  outputDir: string;
  limits: Limits;
  strictCategories: boolean;
  allowedCategories: string[];
  allowedExtensions: string[];
  now: Date;
}

export interface ParsedDocument {
  title: string;
  year: number | null;
  date: string | null;
  datePrecision: 'none' | 'year' | 'day';
  updatedAt: string | null;
  source: string;
  category: string;
  bodyChars: number;
  bodyBytes: number;
}

export interface DocumentRecord {
  /** POSIX-style path relative to the content root. */
  path: string;
  bytes: number;
  sha256: string;
  bodyChars: number;
  fields: ParsedDocument & { slug: string };
  issues: ValidationIssue[];
  valid: boolean;
}

export interface InputFile {
  relPath: string;
  bytes: Uint8Array;
  /** Whether the resolved file on disk is a symbolic link. */
  isSymlink?: boolean;
}

export interface ValidationReport {
  version: number;
  rootDir: string;
  totals: {
    scanned: number;
    valid: number;
    invalid: number;
    warnings: number;
    errors: number;
  };
  records: DocumentRecord[];
  quarantined: QuarantineEntry[];
}

export interface QuarantineEntry {
  originalPath: string;
  quarantinePath: string;
  sha256: string;
  bytes: number;
  rules: RuleCode[];
  issues: ValidationIssue[];
  suggestions: string[];
  quarantinedAt: string;
  mode: 'copy' | 'move';
}

export interface QuarantineManifest {
  version: number;
  rootDir: string;
  quarantineDir: string;
  entries: QuarantineEntry[];
}

export interface BuildArtifact {
  version: number;
  contentHash: string;
  documentCount: number;
  documents: Array<{
    path: string;
    bytes: number;
    sha256: string;
    bodyChars: number;
    title: string;
    date: string | null;
    datePrecision: 'none' | 'year' | 'day';
    updatedAt: string | null;
    source: string;
    category: string;
    slug: string;
  }>;
}
