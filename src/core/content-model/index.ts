/**
 * Canonical content model for migrated Markdown documents.
 *
 * All title parsing, source-suffix splitting, slug derivation and frontmatter
 * serialization lives here so downstream modules never depend on raw filenames.
 */

import { makeUniqueSlug, normalizeSlug, SlugError, type SlugOptions } from '../slug.ts';

export { makeUniqueSlug, normalizeSlug, SlugError, type SlugOptions };

export const FRONTMATTER_FIELDS = [
  'id',
  'slug',
  'title',
  'source',
  'topic',
  'status',
  'legacy_path',
] as const;

export type FrontmatterField = (typeof FRONTMATTER_FIELDS)[number];
export type ContentStatus = 'migrated' | 'verified' | 'skipped';
export type ContentTopic =
  | '风险辨识'
  | '平台网址'
  | '走势数据'
  | '技巧计划'
  | '资讯科普'
  | '综合资讯';

export interface ContentMetadata {
  id: string;
  slug: string;
  title: string;
  source: string;
  topic: ContentTopic;
  status: ContentStatus;
  legacy_path: string;
}

export interface ParsedSourceSuffix {
  stem: string;
  source: string;
  separator: string;
}

export interface ParsedTitle {
  year: string | null;
  title: string;
}

