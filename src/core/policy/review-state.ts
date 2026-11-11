/**
 * Human review state store.
 *
 * Each document has an explicit review status; no document is implicitly
 * approved. Unknown or malformed states fail closed to the config default.
 */

import { readFileSync } from 'node:fs';
import type { ReviewStatus } from './config.ts';

export interface ReviewDecision {
  status: ReviewStatus;
  reviewer: string;
  reason: string;
  decidedAt: string;
  /** Fingerprint of the content at decision time; mismatch forces re-review. */
  contentHash: string;
}

export interface ReviewStateFile {
  version: number;
  decisions: Record<string, ReviewDecision>;
}

export class ReviewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReviewStateError';
  }
}

export const DEFAULT_REVIEW_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'approved',
  'rejected',
  'needs_revision',
]);

export function createEmptyReviewState(): ReviewStateFile {
  return { version: 1, decisions: {} };
}

/** Validate an untrusted review-state object; rejects unknown statuses and fields. */
export function validateReviewState(
  value: unknown,
  defaultStatus: ReviewStatus,
  allowedStatuses: readonly ReviewStatus[] = ['pending', 'approved', 'rejected', 'needs_revision'],
): ReviewStateFile {
  if (!isRecord(value)) {
    throw new ReviewStateError('Review state must be a JSON object');
  }
  if (value.version !== 1) {
    throw new ReviewStateError(`Unsupported review state version: ${String(value.version)}`);
  }
  if (!isRecord(value.decisions)) {
    throw new ReviewStateError('Review state must define "decisions"');
  }
  const decisions: Record<string, ReviewDecision> = {};
  for (const [key, raw] of Object.entries(value.decisions)) {
    if (typeof key !== 'string' || key.length === 0 || key.includes('..') || key.includes('\\')) {
      throw new ReviewStateError(`Invalid review state key: ${key}`);
    }
    if (!isRecord(raw)) {
      throw new ReviewStateError(`Decision for "${key}" must be an object`);
    }
    if (typeof raw.status !== 'string' || !DEFAULT_REVIEW_STATUSES.has(raw.status)
      || !allowedStatuses.includes(raw.status as ReviewStatus)) {
      throw new ReviewStateError(`Unknown review status for "${key}": ${String(raw.status)}`);
    }
    if (typeof raw.contentHash !== 'string' || !/^[0-9a-f]{64}$/.test(raw.contentHash)) {
      throw new ReviewStateError(`Decision for "${key}" requires a sha256 contentHash`);
    }
    decisions[key] = {
      status: raw.status as ReviewStatus,
      reviewer: typeof raw.reviewer === 'string' ? raw.reviewer : 'unknown',
      reason: typeof raw.reason === 'string' ? raw.reason : '',
      decidedAt: typeof raw.decidedAt === 'string' ? raw.decidedAt : '',
      contentHash: raw.contentHash,
    };
  }
  void defaultStatus;
  return { version: 1, decisions };
}

/** Load review decisions from JSON, or return an empty state when missing. */
