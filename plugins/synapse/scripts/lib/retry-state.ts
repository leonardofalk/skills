export const DEFAULT_MAX_RETRY_ATTEMPTS = 2;

export type ReviewOutcome = 'promote' | 'retry' | 'escalate';

export interface RetryFinding {
  criterion: string;
}

export interface RetryAggregate {
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: RetryFinding[];
  overflow: RetryFinding[];
}

export class RetryTracker {
  private readonly maxAttempts: number;
  private attempts: number;

  constructor(maxAttempts: number = DEFAULT_MAX_RETRY_ATTEMPTS) {
    this.maxAttempts = maxAttempts;
    this.attempts = 0;
  }

  attemptsSoFar(): number {
    return this.attempts;
  }

  recordAttempt(): void {
    this.attempts += 1;
  }

  decide(aggregate: RetryAggregate): ReviewOutcome {
    const failing = aggregate.verdict === 'COMMENT' || aggregate.unverified > 0;
    if (!failing) return 'promote';
    const hasSpecFinding = [...aggregate.toPost, ...aggregate.overflow].some((f) => f.criterion === 'spec');
    if (hasSpecFinding) return 'escalate';
    return this.attempts < this.maxAttempts ? 'retry' : 'escalate';
  }
}
