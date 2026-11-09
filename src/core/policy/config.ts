/**
 * Configuration contract for the content policy engine.
 * Pure validation + JSON loading; no filesystem writes happen here.
 */

import { readFileSync } from 'node:fs';

export type PolicySeverity = 'critical' | 'high' | 'medium' | 'low';
export type PolicyAction = 'quarantine' | 'review' | 'allow';
export type PolicyCategory =
  | 'illegal_lottery'
  | 'guaranteed_return'
  | 'official_impersonation'
  | 'misleading_classification'
  | 'other';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'needs_revision';
export type RiskLevel = 'blocked' | 'elevated' | 'clean';

export interface PolicyRule {
  id: string;
  category: PolicyCategory;
  severity: PolicySeverity;
  label: string;
  action: PolicyAction;
  keywords: string[];
}

export interface PolicyMatchConfig {
  caseSensitive: boolean;
  normalizeNfkc: boolean;
  stripVariationSelectors: boolean;
  fields: Array<'title' | 'body'>;
}

export interface PolicyApprovalConfig {
  defaultStatus: ReviewStatus;
  statuses: ReviewStatus[];
  publishableStatuses: ReviewStatus[];
  autoApproveSafeContent: boolean;
  quarantineOnRisk: boolean;
  quarantineDir: string;
}

export interface PolicyExemptionsConfig {
  enabled: boolean;
  note: string;
  patterns: string[];
}

export interface PolicyReportConfig {
  output: string;
  indexOutput: string;
  quarantineManifest: string;
}

export interface ContentPolicyConfig {
  version: number;
  generatedAt: string;
  description: string;
  matching: PolicyMatchConfig;
  approval: PolicyApprovalConfig;
  rules: PolicyRule[];
  exemptions: PolicyExemptionsConfig;
  report: PolicyReportConfig;
}

export class PolicyConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyConfigError';
  }
}

const SEVERITIES: ReadonlySet<string> = new Set(['critical', 'high', 'medium', 'low']);
const ACTIONS: ReadonlySet<string> = new Set(['quarantine', 'review', 'allow']);
const STATUSES: ReadonlySet<string> = new Set(['pending', 'approved', 'rejected', 'needs_revision']);
const CATEGORIES: ReadonlySet<string> = new Set([
  'illegal_lottery',
  'guaranteed_return',
  'official_impersonation',
  'misleading_classification',
  'other',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new PolicyConfigError(`${label} must be a non-empty string`);
  }
  return value;
}

/** Validate an untrusted JSON object against the policy config contract. */
export function validatePolicyConfig(value: unknown): ContentPolicyConfig {
  if (!isRecord(value)) {
    throw new PolicyConfigError('Content policy config must be a JSON object');
  }
  if (value.version !== 1) {
    throw new PolicyConfigError(`Unsupported content policy version: ${String(value.version)}`);
  }
  const generatedAt = requireString(value.generatedAt, 'generatedAt');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(generatedAt)) {
    throw new PolicyConfigError(`Invalid generatedAt date: ${generatedAt}`);
  }
  const description = typeof value.description === 'string' ? value.description : '';

  if (!isRecord(value.matching)) {
    throw new PolicyConfigError('matching must be an object');
  }
  const matching = value.matching;
  if (typeof matching.caseSensitive !== 'boolean') {
    throw new PolicyConfigError('matching.caseSensitive must be a boolean');
  }
  if (typeof matching.normalizeNfkc !== 'boolean' || typeof matching.stripVariationSelectors !== 'boolean') {
    throw new PolicyConfigError('matching.normalizeNfkc and stripVariationSelectors must be booleans');
  }
  if (!Array.isArray(matching.fields) || matching.fields.length === 0
    || !matching.fields.every((f) => f === 'title' || f === 'body')) {
    throw new PolicyConfigError('matching.fields must be a non-empty array of "title" and/or "body"');
  }

  if (!isRecord(value.approval)) {
    throw new PolicyConfigError('approval must be an object');
  }
  const approval = value.approval;
  if (typeof approval.defaultStatus !== 'string' || !STATUSES.has(approval.defaultStatus)) {
    throw new PolicyConfigError(`Invalid approval.defaultStatus: ${String(approval.defaultStatus)}`);
  }
  if (!Array.isArray(approval.statuses) || approval.statuses.length === 0
    || !approval.statuses.every((s) => typeof s === 'string' && STATUSES.has(s))) {
    throw new PolicyConfigError('approval.statuses must be a non-empty array of valid statuses');
  }
  if (!approval.statuses.includes(approval.defaultStatus)) {
    throw new PolicyConfigError('approval.defaultStatus must be listed in approval.statuses');
  }
  if (!Array.isArray(approval.publishableStatuses)
    || !approval.publishableStatuses.every((s) => typeof s === 'string' && STATUSES.has(s))) {
    throw new PolicyConfigError('approval.publishableStatuses must contain valid statuses');
  }
  if (approval.publishableStatuses.length > 0
    && !approval.publishableStatuses.every((s) => approval.statuses.includes(s as ReviewStatus))) {
    throw new PolicyConfigError('approval.publishableStatuses must be a subset of approval.statuses');
  }
  if (typeof approval.autoApproveSafeContent !== 'boolean'
    || typeof approval.quarantineOnRisk !== 'boolean') {
    throw new PolicyConfigError('approval.autoApproveSafeContent and quarantineOnRisk must be booleans');
  }
  const quarantineDir = requireString(approval.quarantineDir, 'approval.quarantineDir');

  if (!Array.isArray(value.rules) || value.rules.length === 0) {
    throw new PolicyConfigError('rules must be a non-empty array');
  }
  const seenIds = new Set<string>();
  const rules: PolicyRule[] = value.rules.map((raw, index) => {
    const label = `rules[${index}]`;
    if (!isRecord(raw)) {
      throw new PolicyConfigError(`${label} must be an object`);
    }
    const id = requireString(raw.id, `${label}.id`);
    if (seenIds.has(id)) {
      throw new PolicyConfigError(`Duplicate policy rule id: ${id}`);
    }
    seenIds.add(id);
    if (typeof raw.category !== 'string' || !CATEGORIES.has(raw.category)) {
      throw new PolicyConfigError(`Invalid ${label}.category: ${String(raw.category)}`);
    }
    if (typeof raw.severity !== 'string' || !SEVERITIES.has(raw.severity)) {
      throw new PolicyConfigError(`Invalid ${label}.severity: ${String(raw.severity)}`);
    }
    if (typeof raw.action !== 'string' || !ACTIONS.has(raw.action)) {
      throw new PolicyConfigError(`Invalid ${label}.action: ${String(raw.action)}`);
    }
    requireString(raw.label, `${label}.label`);
    if (!Array.isArray(raw.keywords) || raw.keywords.length === 0
      || !raw.keywords.every((k) => typeof k === 'string' && k.trim().length > 0)) {
      throw new PolicyConfigError(`${label}.keywords must be a non-empty array of non-empty strings`);
    }
    return {
      id,
      category: raw.category as PolicyCategory,
      severity: raw.severity as PolicySeverity,
      label: raw.label,
      action: raw.action as PolicyAction,
      keywords: raw.keywords.map((k) => (k as string).trim()),
    };
  });

  if (!isRecord(value.exemptions)) {
    throw new PolicyConfigError('exemptions must be an object');
  }
  if (typeof value.exemptions.enabled !== 'boolean') {
    throw new PolicyConfigError('exemptions.enabled must be a boolean');
  }
  if (!Array.isArray(value.exemptions.patterns)
    || !value.exemptions.patterns.every((p) => typeof p === 'string')) {
    throw new PolicyConfigError('exemptions.patterns must be an array of strings');
  }
  for (const pattern of value.exemptions.patterns as string[]) {
    try {
      new RegExp(pattern);
    } catch (cause) {
      throw new PolicyConfigError(`Invalid exemption regex "${pattern}": ${(cause as Error).message}`);
    }
  }

  if (!isRecord(value.report)) {
    throw new PolicyConfigError('report must be an object');
  }
  const report: PolicyReportConfig = {
    output: requireString(value.report.output, 'report.output'),
    indexOutput: requireString(value.report.indexOutput, 'report.indexOutput'),
    quarantineManifest: requireString(value.report.quarantineManifest, 'report.quarantineManifest'),
  };

  return {
    version: 1,
    generatedAt,
    description,
    matching: {
      caseSensitive: matching.caseSensitive,
      normalizeNfkc: matching.normalizeNfkc,
      stripVariationSelectors: matching.stripVariationSelectors,
      fields: [...matching.fields] as Array<'title' | 'body'>,
    },
    approval: {
      defaultStatus: approval.defaultStatus as ReviewStatus,
      statuses: [...approval.statuses] as ReviewStatus[],
      publishableStatuses: [...approval.publishableStatuses] as ReviewStatus[],
      autoApproveSafeContent: approval.autoApproveSafeContent,
      quarantineOnRisk: approval.quarantineOnRisk,
      quarantineDir,
    },
    rules,
    exemptions: {
      enabled: value.exemptions.enabled,
      note: typeof value.exemptions.note === 'string' ? value.exemptions.note : '',
      patterns: [...value.exemptions.patterns] as string[],
    },
    report,
  };
}

/** Load and validate a content policy JSON file. */
export function loadPolicyConfig(configPath: string): ContentPolicyConfig {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf8');
  } catch (cause) {
    throw new PolicyConfigError(`Cannot read content policy at ${configPath}: ${(cause as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new PolicyConfigError(`Invalid JSON in ${configPath}: ${(cause as Error).message}`);
  }
  return validatePolicyConfig(parsed);
}
