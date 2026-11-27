/** Markdown cross-link extraction and deterministic integrity checks. */

import { dirname, posix } from 'node:path';
import { compareStrings, extractHeadings, headingAnchor, normalizeIndexText } from './normalize.ts';
import type {
  CrossLinkEdge,
  IndexLink,
  IndexLinkPolicy,
  IndexSourceDocument,
  LinkCheckResult,
  LinkIssue,
} from './types.ts';

interface RawLink {
  raw: string;
  line: number;
  syntax: IndexLink['syntax'];
}

export const DEFAULT_LINK_POLICY: IndexLinkPolicy = {
  allowExternalDomains: [],
  checkAnchors: true,
  treatSelfLinkAsIssue: true,
  unsafeSchemes: ['javascript:', 'data:', 'vbscript:', 'file:'],
  maxBodyChars: 2_000_000,
};

const INLINE_LINK_RE = /(!?)\[([^\]\n]*)\]\(([^)\n]*)\)/g;
const REFERENCE_DEF_RE = /^\s{0,3}\[([^\]\n]+)\]:\s*(\S+)/gm;
const AUTOLINK_RE = /<((?:https?|mailto|ftp):\/\/[^>\s]+|(?:mailto|ftp):[^>\s]+)>/g;

/** Extract inline, image, reference-definition and autolink targets with line numbers. */
export function extractRawLinks(body: string): RawLink[] {
  const text = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const rawLinks: RawLink[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    for (const match of line.matchAll(INLINE_LINK_RE)) {
      const target = stripTitleAndAngle(match[3]).trim();
      if (target.length > 0) {
        rawLinks.push({ raw: target, line: lineNo, syntax: match[1] === '!' ? 'image' : 'inline' });
      }
    }
    for (const match of line.matchAll(AUTOLINK_RE)) {
      rawLinks.push({ raw: match[1], line: lineNo, syntax: 'autolink' });
    }
  }

  const refMatches = [...text.matchAll(REFERENCE_DEF_RE)];
  for (const match of refMatches) {
    const lineNo = text.slice(0, match.index).split('\n').length;
    const target = match[2].trim();
    if (target.length > 0) {
      rawLinks.push({ raw: target, line: lineNo, syntax: 'reference' });
    }
  }

  return rawLinks;
}

function stripTitleAndAngle(raw: string): string {
  const trimmed = raw.trim();
  const angle = /^<([^>]+)>/.exec(trimmed);
  if (angle) {
    return angle[1];
  }
  return trimmed.replace(/\s+["'(].*["')]\s*$/, '').trim();
}

/** Resolve a POSIX relative link from a document directory, collapsing dots. */
export function resolveInternalTarget(fromPath: string, rawTarget: string): string {
  const [pathPart] = rawTarget.split(/[?#]/, 1);
  const base = posix.dirname(fromPath.replace(/\\/g, '/'));
  const resolved = posix.normalize(base === '.' ? pathPart : posix.join(base, pathPart));
  return resolved.replace(/^\.\//, '').replace(/\\/g, '/');
}

function classifyTarget(raw: string, policy: IndexLinkPolicy): IndexLink['kind'] {
  if (raw.startsWith('#')) {
    return 'anchor';
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    return /^https?:\/\//i.test(raw) ? 'external' : 'other';
  }
  if (raw.startsWith('//')) {
    return 'external';
  }
  void policy;
  return 'internal';
}

function externalHost(raw: string): string | null {
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Check all document links against the indexed document set. */
