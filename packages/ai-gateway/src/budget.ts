// Budget ledger — "the budget is never exceeded" rule, enforced in code.
// Every model call is checked against a hard cap before it runs; when exhausted, the
// scan finishes with what it has and the report says so.

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  usd: number;
}

export interface BudgetCaps {
  usd: number;
  tokens?: number; // optional token cap (input + output)
}

export interface LedgerEntry extends Usage {
  model: string;
  at: number;
}

export class BudgetExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetExceededError';
  }
}

export class BudgetLedger {
  private readonly entries: LedgerEntry[] = [];

  constructor(private readonly caps: BudgetCaps) {}

  get spentUsd(): number {
    return round(this.entries.reduce((s, e) => s + e.usd, 0));
  }

  get spentTokens(): number {
    return this.entries.reduce((s, e) => s + e.inputTokens + e.outputTokens, 0);
  }

  get remainingUsd(): number {
    return round(Math.max(0, this.caps.usd - this.spentUsd));
  }

  /** Would spending `cost` stay within the caps? (called before a model request). */
  canSpend(cost: Usage): boolean {
    if (this.spentUsd + cost.usd > this.caps.usd + 1e-9) return false;
    if (this.caps.tokens !== undefined) {
      const t = this.spentTokens + cost.inputTokens + cost.outputTokens;
      if (t > this.caps.tokens) return false;
    }
    return true;
  }

  /** Record a completed call. Throws if it would exceed the cap (the guard before the call must pass first). */
  record(model: string, cost: Usage): void {
    if (!this.canSpend(cost)) {
      throw new BudgetExceededError(
        `Spend would exceed cap: $${this.caps.usd} (already $${this.spentUsd}, +$${cost.usd}).`,
      );
    }
    this.entries.push({ model, at: Date.now(), ...cost });
  }

  snapshot(): { spentUsd: number; spentTokens: number; remainingUsd: number; calls: number } {
    return {
      spentUsd: this.spentUsd,
      spentTokens: this.spentTokens,
      remainingUsd: this.remainingUsd,
      calls: this.entries.length,
    };
  }
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
