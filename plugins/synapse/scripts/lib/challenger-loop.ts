export const DEFAULT_MAX_CHALLENGE_ROUNDS = 2;

export class ChallengeTracker {
  private readonly maxRounds: number;
  private readonly rounds: Map<string, number>;

  constructor(maxRounds: number = DEFAULT_MAX_CHALLENGE_ROUNDS) {
    this.maxRounds = maxRounds;
    this.rounds = new Map();
  }

  shouldChallenge(questionKey: string): boolean {
    return this.roundsSoFar(questionKey) < this.maxRounds;
  }

  recordRound(questionKey: string): void {
    this.rounds.set(questionKey, this.roundsSoFar(questionKey) + 1);
  }

  roundsSoFar(questionKey: string): number {
    return this.rounds.get(questionKey) ?? 0;
  }
}
