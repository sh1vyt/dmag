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
