// AI gateway — the single door every model call goes through.
// It redacts input, enforces the budget, records the ledger, and routes to a model tier.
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

export interface GatewayOptions {
  ledger: BudgetLedger;
  client: ModelClient;
  aiOff?: boolean; // contract mode: no model calls at all
}

export class AiOffError extends Error {
  constructor() {
    super('AI-off mode: no model calls are permitted for this project.');
    this.name = 'AiOffError';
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

    const r: RedactOptions = req.knownSecrets ? { knownSecrets: req.knownSecrets } : {};
    const system = redact(req.system, r);
    const prompt = redact(req.prompt, r);

    const res = await this.opts.client.complete({ tier: req.tier, system, prompt });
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
