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
