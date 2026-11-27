/** Deterministic text normalization, ordering and metadata helpers. */

import { createHash } from 'node:crypto';
import { inferTopic, normalizeSlug, makeUniqueSlug, type ContentTopic } from '../content-model/index.ts';
import { tryParseContentFilename } from '../parse-filename.ts';
import { IndexError, type IndexSourceDocument, type TagRule } from './types.ts';

/** Code-point ordering independent of ICU locale data or host configuration. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Fold BOM, CRLF, compatibility forms and variation selectors; lowercase for matching. */
export function normalizeIndexText(input: string): string {
  if (typeof input !== 'string') {
    return '';
  }
  return input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC')
    .replace(/[\uFE00-\uFE0F\uE0100-\uE01EF]/g, '')
    .toLowerCase();
}

export function hashIndexContent(path: string, title: string, body: string): string {
  return createHash('sha256')
    .update(`${path}\0${title}\0${body}`)
    .digest('hex');
}
