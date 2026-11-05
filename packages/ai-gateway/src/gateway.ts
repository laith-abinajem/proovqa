// AI gateway — the single door every model call goes through.
// It redacts input, enforces the scan's budget and the organization's monthly allowance,
// records the ledger, and routes to a model tier.
// The real Claude client is injected later; a stub is provided so the rest of the system
// (and tests) can run with no API key. In AI-off mode the gateway refuses to call any model.

import { BudgetLedger, type Usage } from './budget.js';
import { redact, type RedactOptions } from './redact.js';

export type ModelTier = 'small' | 'strong'; // L2 (Haiku-class) / L3 (Sonnet-class)

export interface ModelRequest {
  tier: ModelTier;
  system: string;
  prompt: string;
  /** Estimated cost used for the pre-call budget guard. */
  estimatedCost: Usage;
  /** Exact secrets to strip from system+prompt before sending. */
  knownSecrets?: string[];
}

export interface ModelResponse {
  text: string;
  cost: Usage;
  model: string;
}

/** The thing a real provider (Claude) implements. */
export interface ModelClient {
  complete(req: { tier: ModelTier; system: string; prompt: string }): Promise<ModelResponse>;
}

/** The organization's monthly AI allowance (01 § Pricing rules): what its plan pays for, kept
 *  across scans, monitors, CI and MCP (in the database: packages/pipeline/src/plan-limits.ts). */
export interface Allowance {
  /** Takes `usd` from this month's allowance if it fits; false = it is used up. */
  reserve(usd: number): Promise<boolean>;
  /** Replaces a reservation with what the call cost (0 when the call failed). */
  settle(reservedUsd: number, actualUsd: number): Promise<void>;
}

/** An allowance held in memory: `usd` per lifetime of the object, null = no limit. */
export class MemoryAllowance implements Allowance {
  spentUsd = 0;
  constructor(private readonly usd: number | null) {}
  async reserve(usd: number): Promise<boolean> {
    if (this.usd !== null && this.spentUsd + usd > this.usd + 1e-9) return false;
    this.spentUsd += usd;
    return true;
  }
  async settle(reservedUsd: number, actualUsd: number): Promise<void> {
    this.spentUsd += actualUsd - reservedUsd;
  }
}

export interface GatewayOptions {
  ledger: BudgetLedger;
  /** Checked before every call, with the scan's ledger. */
  allowance: Allowance;
  client: ModelClient;
  aiOff?: boolean; // contract mode: no model calls at all
  /** The scanned site's exact saved secrets, stripped from the prompt of every call. */
  knownSecrets?: string[];
}

export class AiOffError extends Error {
  constructor() {
    super('AI-off mode: no model calls are permitted for this project.');
    this.name = 'AiOffError';
  }
}

export class AllowanceExceededError extends Error {
  constructor() {
    super("This month's AI allowance is used up: AI steps stop until next month or a plan change; checks without AI keep running.");
    this.name = 'AllowanceExceededError';
  }
}

export class BudgetGuardError extends Error {
  constructor() {
    super('Budget cap reached: refusing model call.');
    this.name = 'BudgetGuardError';
  }
}

export class AiGateway {
  constructor(private readonly opts: GatewayOptions) {}

  async run(req: ModelRequest): Promise<ModelResponse> {
    if (this.opts.aiOff) throw new AiOffError();
    if (!this.opts.ledger.canSpend(req.estimatedCost)) throw new BudgetGuardError();
    const reserved = req.estimatedCost.usd;
    if (!(await this.opts.allowance.reserve(reserved))) throw new AllowanceExceededError();

    const r: RedactOptions = req.knownSecrets ? { knownSecrets: req.knownSecrets } : {};
    const system = redact(req.system, r);
    // Only the prompt carries the site's text: a weak saved password ("test") must not eat Proov's own instructions.
    const prompt = redact(req.prompt, { knownSecrets: [...(this.opts.knownSecrets ?? []), ...(req.knownSecrets ?? [])] });

    let res: ModelResponse;
    try {
      res = await this.opts.client.complete({ tier: req.tier, system, prompt });
    } catch (e) {
      await this.opts.allowance.settle(reserved, 0);
      throw e;
    }
    await this.opts.allowance.settle(reserved, res.cost.usd);
    this.opts.ledger.record(res.model, res.cost);
    return res;
  }
}

/** A deterministic stub so the pipeline and tests run without an API key. */
export class StubModelClient implements ModelClient {
  constructor(private readonly reply: (prompt: string) => string = () => 'STUB') {}
  async complete(req: { tier: ModelTier; system: string; prompt: string }): Promise<ModelResponse> {
    return {
      text: this.reply(req.prompt),
      model: req.tier === 'strong' ? 'stub-strong' : 'stub-small',
      cost: { inputTokens: 0, outputTokens: 0, usd: 0 },
    };
  }
}
