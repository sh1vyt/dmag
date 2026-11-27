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
export function checkDocumentLinks(
  documents: readonly IndexSourceDocument[],
  policy: Partial<IndexLinkPolicy> = {},
): LinkCheckResult {
  const effective: IndexLinkPolicy = { ...DEFAULT_LINK_POLICY, ...policy };
  const docSet = new Set(documents.map((doc) => doc.path.replace(/\\/g, '/').replace(/^\.\//, '')));
  const headingAnchors = new Map<string, Set<string>>();
  for (const doc of documents) {
    const body = (doc.body ?? '').slice(0, effective.maxBodyChars);
    headingAnchors.set(
      doc.path.replace(/\\/g, '/').replace(/^\.\//, ''),
      new Set(extractHeadings(body).map(headingAnchor)),
    );
  }

  const issues: LinkIssue[] = [];
  const crossLinks: CrossLinkEdge[] = [];
  const externalDomains: Record<string, number> = {};
  const allowlist = new Set(effective.allowExternalDomains.map((d) => d.toLowerCase()));
  let totalLinks = 0;
  let internalLinks = 0;
  let externalLinks = 0;
  let anchorLinks = 0;
  let unresolvedInternal = 0;

  for (const doc of documents) {
    const path = doc.path.replace(/\\/g, '/').replace(/^\.\//, '');
    const body = (doc.body ?? '').slice(0, effective.maxBodyChars);
    for (const rawLink of extractRawLinks(body)) {
      totalLinks++;
      const raw = normalizeIndexText(rawLink.raw).trim();
      const rawOriginal = rawLink.raw.trim();
      const kind = classifyTarget(rawOriginal, effective);

      if (raw.length === 0) {
        issues.push({
          code: 'LINK_EMPTY_TARGET',
          severity: 'error',
          path,
          line: rawLink.line,
          raw: rawOriginal,
          target: null,
          message: 'link has an empty target',
        });
        continue;
      }

      if (kind === 'other') {
        const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(rawOriginal)?.[1].toLowerCase() ?? '';
        issues.push({
          code: 'LINK_UNSAFE_SCHEME',
          severity: effective.unsafeSchemes.includes(`${scheme}:`) ? 'error' : 'warning',
          path,
          line: rawLink.line,
          raw: rawOriginal,
          target: scheme,
          message: `non-HTTP link scheme "${scheme}:"`,
        });
        continue;
      }

      if (kind === 'external') {
        externalLinks++;
        const host = externalHost(rawOriginal);
        if (host) {
          externalDomains[host] = (externalDomains[host] ?? 0) + 1;
          if (allowlist.size > 0 && !allowlist.has(host)) {
            issues.push({
              code: 'LINK_EXTERNAL_UNLISTED',
              severity: 'warning',
              path,
              line: rawLink.line,
              raw: rawOriginal,
              target: host,
              message: `external host "${host}" is not in the allowlist`,
            });
          }
        }
        continue;
      }

      if (kind === 'anchor') {
        anchorLinks++;
        internalLinks++;
        const anchor = decodeURIComponent(raw.slice(1));
        if (effective.checkAnchors && !headingAnchors.get(path)?.has(anchor)) {
          issues.push({
            code: 'LINK_ANCHOR_MISSING',
            severity: 'error',
            path,
            line: rawLink.line,
            raw: rawOriginal,
            target: `#${anchor}`,
            message: `anchor "#${anchor}" has no matching heading in ${path}`,
          });
        }
        continue;
      }

      internalLinks++;
      const [pathPart, anchorPart] = rawOriginal.split(/(?=[?#])/, 2);
      let resolved = resolveInternalTarget(path, pathPart);
      if (!docSet.has(resolved) && !resolved.toLowerCase().endsWith('.md')) {
        const withExtension = `${resolved}.md`;
        if (docSet.has(withExtension)) {
          resolved = withExtension;
        }
      }
      const resolvedLink: IndexLink = {
        raw: rawOriginal,
        kind: 'internal',
        target: resolved,
        line: rawLink.line,
        syntax: rawLink.syntax,
        resolved: docSet.has(resolved),
      };
      void resolvedLink;

      if (effective.treatSelfLinkAsIssue && resolved === path && anchorPart === undefined) {
        issues.push({
          code: 'LINK_SELF_REFERENCE',
          severity: 'warning',
          path,
          line: rawLink.line,
          raw: rawOriginal,
          target: resolved,
          message: `document links to itself (${resolved})`,
        });
      }

      if (!docSet.has(resolved)) {
        unresolvedInternal++;
        issues.push({
          code: 'LINK_TARGET_MISSING',
          severity: 'error',
          path,
          line: rawLink.line,
          raw: rawOriginal,
          target: resolved,
          message: `internal link target "${resolved}" does not exist in the index`,
        });
        continue;
      }

      if (anchorPart && anchorPart.startsWith('#') && effective.checkAnchors) {
        const anchor = decodeURIComponent(anchorPart.slice(1));
        if (!headingAnchors.get(resolved)?.has(anchor)) {
          issues.push({
            code: 'LINK_ANCHOR_MISSING',
            severity: 'error',
            path,
            line: rawLink.line,
            raw: rawOriginal,
            target: `${resolved}#${anchor}`,
            message: `anchor "#${anchor}" has no matching heading in ${resolved}`,
          });
        }
      }

      if (resolved !== path) {
        crossLinks.push({ from: path, to: resolved, raw: rawOriginal, line: rawLink.line });
      }
    }
  }

  issues.sort(
    (a, b) =>
      compareStrings(a.path, b.path) ||
      a.line - b.line ||
      compareStrings(a.code, b.code) ||
      compareStrings(a.raw, b.raw),
  );
  crossLinks.sort(
    (a, b) =>
      compareStrings(a.from, b.from) ||
      compareStrings(a.to, b.to) ||
      a.line - b.line ||
      compareStrings(a.raw, b.raw),
  );

  return {
    totalLinks,
    internalLinks,
    externalLinks,
    anchorLinks,
    brokenLinks: issues.filter((issue) => issue.severity === 'error').length,
    unresolvedInternal,
    externalDomains: Object.fromEntries(
      Object.entries(externalDomains).sort(([a], [b]) => compareStrings(a, b)),
    ),
    crossLinks,
    issues,
  };
}

/** Build the per-document link list matching the link-check results. */
export function buildDocumentLinks(
  doc: IndexSourceDocument,
  docSet: ReadonlySet<string>,
  policy: Partial<IndexLinkPolicy> = {},
): IndexLink[] {
  const effective: IndexLinkPolicy = { ...DEFAULT_LINK_POLICY, ...policy };
  const path = doc.path.replace(/\\/g, '/').replace(/^\.\//, '');
  const body = (doc.body ?? '').slice(0, effective.maxBodyChars);
  const links: IndexLink[] = [];
  for (const rawLink of extractRawLinks(body)) {
    const rawOriginal = rawLink.raw.trim();
    const kind = classifyTarget(rawOriginal, effective);
    if (kind === 'anchor') {
      links.push({ raw: rawOriginal, kind, target: rawOriginal, line: rawLink.line, syntax: rawLink.syntax, resolved: true });
      continue;
    }
    if (kind === 'external' || kind === 'other') {
      links.push({ raw: rawOriginal, kind, target: externalHost(rawOriginal), line: rawLink.line, syntax: rawLink.syntax, resolved: kind === 'external' });
      continue;
    }
    const [pathPart] = rawOriginal.split(/(?=[?#])/, 1);
    let resolved = resolveInternalTarget(path, pathPart);
    if (!docSet.has(resolved) && !resolved.toLowerCase().endsWith('.md')) {
      const withExtension = `${resolved}.md`;
      if (docSet.has(withExtension)) {
        resolved = withExtension;
      }
    }
    links.push({ raw: rawOriginal, kind, target: resolved, line: rawLink.line, syntax: rawLink.syntax, resolved: docSet.has(resolved) });
  }
  return links.sort((a, b) => a.line - b.line || compareStrings(a.raw, b.raw) || compareStrings(a.kind, b.kind));
}

export { dirname };
