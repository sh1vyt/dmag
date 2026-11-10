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
