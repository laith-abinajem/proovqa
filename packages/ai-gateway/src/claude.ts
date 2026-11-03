// The real Claude client behind the gateway's ModelClient seam (gateway.ts): small tier → Haiku,
// strong tier → Sonnet. Prices are per 1M tokens from the Claude API docs (2026-11); small prompts stay under Haiku's 100K break.

import Anthropic from '@anthropic-ai/sdk';
import type { Usage } from './budget.js';
import { StubModelClient, type ModelClient, type ModelResponse, type ModelTier } from './gateway.js';

export const TIER_MODEL: Record<ModelTier, string> = {
  small: 'claude-haiku-5-5',
  strong: 'claude-sonnet-5-5',
};

interface Price {
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
}

const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
  'claude-sonnet-5-5': { input: 2.0, cachedInput: 0.2, cacheWrite: 2.5, output: 10.0 },
};

/** USD for a call, from token counts and the model's per-million prices. */
export function costOf(model: string, u: { input: number; cachedInput?: number; cacheWrite?: number; output: number }): number {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for model ${model}`);
  const usd = (u.input * p.input + (u.cachedInput ?? 0) * p.cachedInput + (u.cacheWrite ?? 0) * p.cacheWrite + u.output * p.output) / 1e6;
  return Math.round(usd * 1e6) / 1e6;
}

/** A rough pre-call estimate a caller passes as the budget guard's estimatedCost. */
export function estimateUsd(tier: ModelTier, inputTokens: number, outputTokens: number): Usage {
  const model = TIER_MODEL[tier];
  return { inputTokens, outputTokens, usd: costOf(model, { input: inputTokens, output: outputTokens }) };
}

export class ModelRefusalError extends Error {
  constructor(public readonly category: string | null) {
    super(`the model declined the request${category ? ` (${category})` : ''}`);
    this.name = 'ModelRefusalError';
  }
}

export interface ClaudeClientOptions {
  apiKey: string;
  /** Output cap per tier; small outputs keep cost down. */
  maxTokens?: { small: number; strong: number };
}

/** Calls Claude through the official SDK and reports the real token cost. */
export class ClaudeModelClient implements ModelClient {
  private readonly sdk: Anthropic;
  private readonly maxTokens: { small: number; strong: number };

  constructor(opts: ClaudeClientOptions) {
    this.sdk = new Anthropic({ apiKey: opts.apiKey });
    this.maxTokens = opts.maxTokens ?? { small: 2048, strong: 4096 };
  }

  async complete(req: { tier: ModelTier; system: string; prompt: string }): Promise<ModelResponse> {
    const model = TIER_MODEL[req.tier];
    const res = await this.sdk.messages.create({
      model,
      max_tokens: this.maxTokens[req.tier],
      system: req.system,
      messages: [{ role: 'user', content: req.prompt }],
    });
    if (res.stop_reason === 'refusal') throw new ModelRefusalError(res.stop_details?.type === 'refusal' ? (res.stop_details.category ?? null) : null);

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');

    const input = res.usage.input_tokens;
    const cachedInput = res.usage.cache_read_input_tokens ?? 0;
    const cacheWrite = res.usage.cache_creation_input_tokens ?? 0;
    const output = res.usage.output_tokens;
    const cost: Usage = {
      inputTokens: input,
      outputTokens: output,
      cachedInputTokens: cachedInput,
      usd: costOf(model, { input, cachedInput, cacheWrite, output }),
    };
    return { text, cost, model };
  }
}

/** The real client when a key is set, else the deterministic stub (so scans run with no key, AI off). */
export function makeModelClient(apiKey: string | undefined): ModelClient {
  return apiKey ? new ClaudeModelClient({ apiKey }) : new StubModelClient();
}
