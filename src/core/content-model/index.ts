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

export class ContentModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContentModelError';
  }
}

const DEFAULT_SEPARATOR = '--';
const YEAR_PREFIX_RE = /^(\d{4})\s+(.+)$/;
const FRONTMATTER_DELIMITER = '---';

/** Split a filename stem into its title part and source suffix. */
export function parseSourceSuffix(stem: string, separator: string = DEFAULT_SEPARATOR): ParsedSourceSuffix {
  if (typeof stem !== 'string' || stem.trim().length === 0) {
    throw new ContentModelError('stem must be a non-empty string');
  }
  if (separator.length === 0) {
    throw new ContentModelError('separator must be non-empty');
  }
  const clean = stem.replace(/\.md$/i, '').trim();
  const lastIndex = clean.lastIndexOf(separator);
  if (lastIndex <= 0) {
    throw new ContentModelError(`cannot find source suffix in "${stem}"`);
  }
  const title = clean.slice(0, lastIndex).trim();
  const source = clean.slice(lastIndex + separator.length).trim();
  if (title.length === 0 || source.length === 0 || source.includes(separator)) {
    throw new ContentModelError(`ambiguous title/source split in "${stem}"`);
  }
  return { stem: title, source, separator };
}

/** Strip the optional four-digit year prefix from a parsed title. */
export function parseTitle(rawTitle: string): ParsedTitle {
  if (typeof rawTitle !== 'string' || rawTitle.trim().length === 0) {
    throw new ContentModelError('title must be a non-empty string');
  }
  const trimmed = rawTitle.trim();
  const match = YEAR_PREFIX_RE.exec(trimmed);
  if (match) {
    return { year: match[1], title: match[2].trim() };
  }
  return { year: null, title: trimmed };
}

/** Derive a coarse topic label from title keywords. */
export function inferTopic(title: string): ContentTopic {
  const rules: Array<[ContentTopic, RegExp]> = [
    ['风险辨识', /骗局|是不是|能不能|靠谱|揭秘|辟谣|上头|怎么办|套路|真假|有规律吗|稳赚真能/],
    ['平台网址', /平台|官网|网址|网站|下载|app|登录|开户|注册|首页|入口|全站|手机版|客户端|大厅|邀请码/],
    ['走势数据', /走势|开奖|结果|和值|合值|大小|单双|赔率|公式|计算|倍投|杀龙|连线|答案|复式/],
    ['技巧计划', /计划|技巧|口诀|攻略|方法|教程|稳赚|必中|预测|规律|导师|带赚|倍投方案|赢钱/],
    ['资讯科普', /科普|指南|解读|解析|报道|简报|速览|观察|资讯|介绍|是什么|百科|专栏|教学|看点/],
  ];
  for (const [topic, pattern] of rules) {
    if (pattern.test(title)) {
      return topic;
    }
  }
  return '综合资讯';
}

/** Build a stable document id from year and zero-based cohort order. */
export function makeContentId(year: string, index: number): string {
  if (!/^\d{4}$/.test(year)) {
    throw new ContentModelError(`Invalid content year: ${year}`);
  }
  if (!Number.isInteger(index) || index < 0) {
    throw new ContentModelError(`Invalid content index: ${index}`);
  }
  return `${year}-${String(index + 1).padStart(4, '0')}`;
}

export interface BuildMetadataOptions {
  legacyPath: string;
  id: string;
  status?: ContentStatus;
  separator?: string;
  usedSlugs?: ReadonlySet<string>;
  slugOptions?: SlugOptions;
}

/** Construct complete frontmatter metadata from a legacy root-relative path. */
export function buildContentMetadata(options: BuildMetadataOptions): ContentMetadata {
  const { parsedTitle } = parseLegacyPath(options.legacyPath, options.separator);
  const slug = makeUniqueSlug(
    normalizeSlug(parsedTitle.title, options.slugOptions),
    options.usedSlugs ?? new Set<string>(),
    options.slugOptions,
  );
  return {
    id: options.id,
    slug,
    title: parsedTitle.title,
    source: parsedTitle.source,
    topic: inferTopic(parsedTitle.title),
    status: options.status ?? 'migrated',
    legacy_path: options.legacyPath.replace(/\\/g, '/'),
  };
}

/** Parse a legacy root Markdown path into year, clean title, source and suffix data. */
export function parseLegacyPath(legacyPath: string, separator: string = DEFAULT_SEPARATOR): {
  filename: string;
  year: string | null;
  parsedTitle: ParsedTitle;
  sourceSuffix: ParsedSourceSuffix;
} {
  if (typeof legacyPath !== 'string' || legacyPath.trim().length === 0) {
    throw new ContentModelError('legacyPath must be a non-empty string');
  }
  const filename = legacyPath.replace(/\\/g, '/').split('/').pop() ?? '';
  if (!filename.toLowerCase().endsWith('.md')) {
    throw new ContentModelError(`expected a .md filename in "${legacyPath}"`);
  }
  const sourceSuffix = parseSourceSuffix(filename, separator);
  const parsedTitle = parseTitle(sourceSuffix.stem);
  return { filename, year: parsedTitle.year, parsedTitle, sourceSuffix };
}

/** Escape a scalar for YAML double-quoted frontmatter. */
export function escapeYamlScalar(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

/** Serialize metadata as a YAML frontmatter block including trailing blank line. */
export function serializeFrontmatter(metadata: ContentMetadata): string {
  for (const field of FRONTMATTER_FIELDS) {
    const value = metadata[field];
    if (typeof value !== 'string' || value.length === 0) {
      throw new ContentModelError(`frontmatter field "${field}" must be a non-empty string`);
    }
    if (value.includes('\n') || value.includes('\r')) {
      throw new ContentModelError(`frontmatter field "${field}" must be single-line`);
    }
  }
  const lines = FRONTMATTER_FIELDS.map((field) => `${field}: "${escapeYamlScalar(metadata[field])}"`);
  return `${FRONTMATTER_DELIMITER}\n${lines.join('\n')}\n${FRONTMATTER_DELIMITER}\n\n`;
}

/** Parse a YAML frontmatter block; returns null when the document has none. */
export function parseFrontmatter(document: string): {
  metadata: Partial<Record<FrontmatterField, string>>;
  body: string;
} | null {
  if (typeof document !== 'string') {
    throw new ContentModelError('document must be a string');
  }
  const normalized = document.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith(`${FRONTMATTER_DELIMITER}\n`)) {
    return null;
  }
  const end = normalized.indexOf(`\n${FRONTMATTER_DELIMITER}`, FRONTMATTER_DELIMITER.length);
  if (end === -1) {
    throw new ContentModelError('unterminated frontmatter block');
  }
  const header = normalized.slice(FRONTMATTER_DELIMITER.length, end);
  const body = normalized.slice(end + `\n${FRONTMATTER_DELIMITER}`.length).replace(/^\n/, '');
  const metadata: Partial<Record<FrontmatterField, string>> = {};

  for (const line of header.split('\n')) {
    if (line.trim().length === 0) {
      continue;
    }
    const match = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!match) {
      throw new ContentModelError(`invalid frontmatter line: ${line}`);
    }
    const field = match[1] as FrontmatterField;
    if (!FRONTMATTER_FIELDS.includes(field)) {
      continue;
    }
    const raw = match[2].trim();
    metadata[field] = raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2
      ? unescapeYamlScalar(raw.slice(1, -1))
      : raw;
  }
  return { metadata, body };
}

function unescapeYamlScalar(value: string): string {
  return value
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/** Attach frontmatter to a document body, replacing any existing frontmatter. */
export function applyFrontmatter(metadata: ContentMetadata, body: string): string {
  return `${serializeFrontmatter(metadata)}${body.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')}`;
}

/** Remove frontmatter, if present, and return only the body. */
export function stripFrontmatter(document: string): string {
  return parseFrontmatter(document)?.body ?? document;
}

/** Validate that parsed frontmatter contains every required field. */
export function validateFrontmatter(metadata: Partial<Record<FrontmatterField, string>>): ContentMetadata {
  for (const field of FRONTMATTER_FIELDS) {
    const value = metadata[field];
    if (typeof value !== 'string' || value.length === 0) {
      throw new ContentModelError(`missing required frontmatter field "${field}"`);
    }
  }
  return metadata as ContentMetadata;
}

