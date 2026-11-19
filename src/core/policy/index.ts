/**
 * Content policy evaluation, human review gating and publish-index isolation.
 *
 * The publish index only contains documents that are both risk-free (or
 * explicitly reviewed) AND carry an approved, non-stale human review status.
 */

import { createHash } from 'node:crypto';
import { loadPolicyConfig, validatePolicyConfig, type ContentPolicyConfig, type ReviewStatus } from './config.ts';
import { evaluateHits, filterActionableHits, requiredActionOf, riskLevelOf, type PolicyHit } from './rules.ts';
import { loadReviewState, resolveReviewStatus, type ReviewDecision, type ReviewStateFile } from './review-state.ts';
import { parseContentFilename, tryParseContentFilename } from '../parse-filename.ts';

export * from './config.ts';
export * from './rules.ts';
export * from './review-state.ts';

export interface PolicyInputDocument {
  /** POSIX-style path relative to the content root. */
  path: string;
  title: string;
  body: string;
  sha256?: string;
  source?: string;
  category?: string;
}

export interface PolicyEvaluatedDocument {
  path: string;
  title: string;
  source: string;
  category: string;
  sha256: string;
  riskLevel: 'blocked' | 'elevated' | 'clean';
  requiredAction: 'quarantine' | 'review' | 'allow';
  hits: PolicyHit[];
  ruleIds: string[];
  categories: string[];
  reviewStatus: ReviewStatus;
  reviewStale: boolean;
  decision: ReviewDecision | null;
  /** True when the document must NOT appear in the publish index. */
  quarantined: boolean;
  /** True when the document is eligible for the publish index. */
  publishable: boolean;
  reason: string;
}

export interface PolicyReport {
  version: number;
  generatedAt: string;
  configPath: string;
  totals: {
    scanned: number;
    publishable: number;
    quarantined: number;
    needsReview: number;
    blockedByRisk: number;
    hits: number;
  };
  ruleCounts: Record<string, number>;
  hitsByRule: Array<{ ruleId: string; label: string; severity: string; count: number }>;
  documents: PolicyEvaluatedDocument[];
}

export interface PublishIndex {
  version: number;
  generatedAt: string;
  count: number;
  documents: Array<{
    path: string;
    title: string;
    source: string;
    category: string;
    sha256: string;
    reviewStatus: ReviewStatus;
    reviewedBy: string;
    reviewedAt: string;
  }>;
}

export interface EvaluateOptions {
  config?: ContentPolicyConfig;
  configPath?: string;
  reviewState?: ReviewStateFile;
  reviewStatePath?: string | null;
  generatedAt?: string;
  separator?: string;
}

export function hashDocumentContent(path: string, title: string, body: string): string {
  return createHash('sha256').update(`${path}\0${title}\0${body}`).digest('hex');
}

/** Canonical review-state key for a document path. */
export function reviewKeyOf(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Derive a clean title and source from a legacy filename when not supplied. */
function deriveMetadata(doc: PolicyInputDocument, separator: string): { title: string; source: string } {
  const parsed = tryParseContentFilename(doc.path.split('/').pop() ?? doc.path, separator);
  if (parsed) {
    return { title: doc.title || parsed.title, source: doc.source ?? parsed.source };
  }
  return { title: doc.title || doc.path.replace(/\.md$/i, ''), source: doc.source ?? 'unknown' };
}

/** Evaluate a single document against policy rules and the review state. */
export function evaluateDocument(
  doc: PolicyInputDocument,
  config: ContentPolicyConfig,
  reviewState: ReviewStateFile,
  separator = '--',
): PolicyEvaluatedDocument {
  const normalizedPath = doc.path.replace(/\\/g, '/').replace(/^\.\//, '');
  const { title, source } = deriveMetadata({ ...doc, path: normalizedPath }, separator);
  const body = typeof doc.body === 'string' ? doc.body : '';
  const sha256 = doc.sha256 && /^[0-9a-f]{64}$/.test(doc.sha256)
    ? doc.sha256
    : hashDocumentContent(normalizedPath, title, body);

  const allHits = evaluateHits({ path: normalizedPath, title, body }, config);
  const hits = filterActionableHits(allHits, config);
  const riskLevel = riskLevelOf(hits);
  const requiredAction = requiredActionOf(hits);
  const decisionState = resolveReviewStatus(
    reviewKeyOf(normalizedPath),
    sha256,
    reviewState,
    config.approval.defaultStatus,
  );
  const reviewStatus = decisionState.status;

  const publishableStatuses = new Set(config.approval.publishableStatuses);
  const isApproved = reviewStatus !== config.approval.defaultStatus
    && publishableStatuses.has(reviewStatus);
  // High-risk matches can never be published on automation alone; explicit
  // human approval is required to override quarantined/elevated findings.
  const riskCleared = riskLevel === 'clean' || isApproved;
  const publishable = riskCleared && isApproved && !decisionState.stale;

  let quarantined: boolean;
  let reason: string;
  if (decisionState.stale) {
    quarantined = true;
    reason = 'review decision is stale (content hash changed); re-review required';
  } else if (riskLevel === 'blocked' && !isApproved) {
    quarantined = config.approval.quarantineOnRisk || requiredAction === 'quarantine';
    reason = `blocked by high-risk policy rules (${hits.length} hit(s)); human review required`;
  } else if (riskLevel === 'elevated' && !isApproved) {
    quarantined = config.approval.quarantineOnRisk;
    reason = 'elevated policy risk; human review required';
  } else if (!isApproved) {
    quarantined = config.approval.quarantineOnRisk;
    reason = `no human approval (status: ${reviewStatus})`;
  } else if (riskLevel !== 'clean') {
    quarantined = false;
    reason = `explicitly approved by ${decisionState.decision?.reviewer ?? 'reviewer'} despite policy hits`;
  } else {
    quarantined = false;
    reason = `approved by ${decisionState.decision?.reviewer ?? 'reviewer'}`;
  }

  const ruleIds = [...new Set(hits.map((hit) => hit.ruleId))].sort();
  const categories = [...new Set(hits.map((hit) => hit.category))].sort();

  return {
    path: normalizedPath,
    title,
    source,
    category: doc.category ?? inferPolicyCategory(title, config),
    sha256,
    riskLevel,
    requiredAction,
    hits,
    ruleIds,
    categories,
    reviewStatus,
    reviewStale: decisionState.stale,
    decision: decisionState.decision,
    quarantined,
    publishable,
    reason,
  };
}

function inferPolicyCategory(title: string, config: ContentPolicyConfig): string {
  const topHit = evaluateHits({ path: '', title, body: '' }, config)[0];
  return topHit?.category ?? 'uncategorized';
}

/** Evaluate a collection of documents and aggregate risk statistics. */
export function evaluatePolicy(
  documents: readonly PolicyInputDocument[],
  options: EvaluateOptions = {},
): PolicyReport {
  const config = options.config
    ? validatePolicyConfig(options.config)
    : loadPolicyConfig(options.configPath ?? 'config/content-policy.json');
  const reviewState = options.reviewState
    ?? loadReviewState(options.reviewStatePath ?? null, config.approval.defaultStatus, config.approval.statuses);
  const generatedAt = options.generatedAt ?? new Date().toISOString().slice(0, 10);
  const separator = options.separator ?? '--';

  const evaluated = documents.map((doc) => evaluateDocument(doc, config, reviewState, separator));
  const ruleCounts: Record<string, number> = {};
  for (const rule of config.rules) {
    ruleCounts[rule.id] = 0;
  }
  let hits = 0;
  for (const doc of evaluated) {
    for (const id of doc.ruleIds) {
      ruleCounts[id] = (ruleCounts[id] ?? 0) + 1;
    }
    hits += doc.hits.length;
  }

  return {
    version: 1,
    generatedAt,
    configPath: options.configPath ?? 'config/content-policy.json',
    totals: {
      scanned: evaluated.length,
      publishable: evaluated.filter((d) => d.publishable).length,
      quarantined: evaluated.filter((d) => d.quarantined).length,
      needsReview: evaluated.filter((d) => d.reviewStatus === config.approval.defaultStatus || d.reviewStale).length,
      blockedByRisk: evaluated.filter((d) => d.riskLevel === 'blocked').length,
      hits,
    },
    ruleCounts,
    hitsByRule: config.rules.map((rule) => ({
      ruleId: rule.id,
      label: rule.label,
      severity: rule.severity,
      count: ruleCounts[rule.id] ?? 0,
    })).sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId)),
    documents: evaluated,
  };
}

/** Build the publish index from already-evaluated documents. */
export function buildPublishIndex(
  report: PolicyReport,
  generatedAt: string = report.generatedAt,
): PublishIndex {
  const documents = report.documents
    .filter((doc) => doc.publishable && !doc.quarantined)
    .map((doc) => ({
      path: doc.path,
      title: doc.title,
      source: doc.source,
      category: doc.category,
      sha256: doc.sha256,
      reviewStatus: doc.reviewStatus,
      reviewedBy: doc.decision?.reviewer ?? 'unknown',
      reviewedAt: doc.decision?.decidedAt ?? '',
    }));
  return {
    version: 1,
    generatedAt,
    count: documents.length,
    documents,
  };
}

/** Escape pipe characters so values remain valid inside Markdown tables. */
export function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').replace(/`/g, '\\`');
}

/** Render the human-readable risk-hit and quarantine report. */
export function renderPolicyReportMarkdown(report: PolicyReport): string {
  const lines: string[] = [
    '# Content Review & Risk Hit Report',
    '',
    `Generated: ${report.generatedAt}`,
    `Policy config: \`${report.configPath}\``,
    '',
    '## Summary',
    '',
    `- Scanned: ${report.totals.scanned}`,
    `- Publishable (approved): ${report.totals.publishable}`,
    `- Quarantined / isolated: ${report.totals.quarantined}`,
    `- Needs human review: ${report.totals.needsReview}`,
    `- Blocked by high-risk rules: ${report.totals.blockedByRisk}`,
    `- Total keyword hits: ${report.totals.hits}`,
    '',
    '## Hits by Rule',
    '',
    '| Rule ID | Label | Severity | Documents |',
    '| --- | --- | --- | ---: |',
  ];
  for (const row of report.hitsByRule) {
    lines.push(`| ${escapeTableCell(row.ruleId)} | ${escapeTableCell(row.label)} | ${row.severity} | ${row.count} |`);
  }

  lines.push(
    '',
    '## Document Decisions',
    '',
    '| Path | Risk | Status | Quarantined | Publishable | Rules | Reason |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const doc of report.documents) {
    lines.push(
      `| ${escapeTableCell(doc.path)} | ${doc.riskLevel} | ${doc.reviewStatus}${doc.reviewStale ? ' (stale)' : ''} | ${doc.quarantined ? 'yes' : 'no'} | ${doc.publishable ? 'yes' : 'no'} | ${escapeTableCell(doc.ruleIds.join(', ') || '-')} | ${escapeTableCell(doc.reason)} |`,
    );
  }

  const quarantined = report.documents.filter((d) => d.quarantined);
  lines.push('', '## Quarantined Details', '');
  if (quarantined.length === 0) {
    lines.push('No documents quarantined.');
  } else {
    for (const doc of quarantined) {
      lines.push(`### ${escapeTableCell(doc.path)}`, '');
      lines.push(`- SHA-256: \`${doc.sha256}\``, `- Review status: ${doc.reviewStatus}`, `- Reason: ${doc.reason}`, '');
      if (doc.hits.length > 0) {
        lines.push('| Rule | Keyword | Field | Excerpt |', '| --- | --- | --- | --- |');
        for (const hit of doc.hits.slice(0, 10)) {
          lines.push(
            `| ${escapeTableCell(hit.ruleId)} | ${escapeTableCell(hit.keyword)} | ${hit.field} | ${escapeTableCell(hit.excerpt)} |`,
          );
        }
        lines.push('');
      }
    }
  }
  lines.push('');
  return lines.join('\n');
}

/** Convenience loader for a policy config file. */
export { loadPolicyConfig, parseContentFilename };
