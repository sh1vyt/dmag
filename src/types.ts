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
