import { describe, expect, it, vi } from 'vitest';

const create = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create };
  },
}));

const { ClaudeModelClient, costOf, estimateUsd, makeModelClient, ModelRefusalError, TIER_MODEL } = await import('./claude.js');
const { StubModelClient } = await import('./gateway.js');

describe('cost math', () => {
  it('prices a Haiku call per the published rates', () => {
    // 1M input @ $0.10 + 1M output @ $0.50 = $0.60
    expect(costOf('claude-haiku-5-5', { input: 1_000_000, output: 1_000_000 })).toBeCloseTo(0.6, 6);
  });
  it('prices a Sonnet call and counts cache reads cheaply', () => {
    expect(costOf('claude-sonnet-5-5', { input: 1_000_000, output: 0 })).toBeCloseTo(2.0, 6);
    expect(costOf('claude-sonnet-5-5', { input: 0, cachedInput: 1_000_000, output: 0 })).toBeCloseTo(0.2, 6);
  });
  it('estimateUsd uses the tier model', () => {
    expect(estimateUsd('small', 1_000_000, 0).usd).toBeCloseTo(0.1, 6);
    expect(estimateUsd('strong', 0, 1_000_000).usd).toBeCloseTo(10.0, 6);
  });
  it('refuses an unknown model', () => {
    expect(() => costOf('nope', { input: 1, output: 1 })).toThrow(/no price/);
  });
});

describe('the real client', () => {
  it('maps tier to model, joins text blocks, and reports the real cost', async () => {
    create.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [
        { type: 'text', text: 'hello ' },
        { type: 'thinking', thinking: 'ignored' },
        { type: 'text', text: 'world' },
      ],
      usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    });
    const c = new ClaudeModelClient({ apiKey: 'sk-test' });
    const r = await c.complete({ tier: 'small', system: 's', prompt: 'p' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ model: TIER_MODEL.small, system: 's' }));
    expect(r.text).toBe('hello world');
    expect(r.model).toBe('claude-haiku-5-5');
    expect(r.cost.usd).toBeCloseTo((1000 * 0.1 + 200 * 0.5) / 1e6, 9);
  });

  it('throws on a refusal', async () => {
    create.mockResolvedValueOnce({
      stop_reason: 'refusal',
      stop_details: { type: 'refusal', category: 'cyber' },
      content: [],
      usage: { input_tokens: 5, output_tokens: 0 },
    });
    const c = new ClaudeModelClient({ apiKey: 'sk-test' });
    await expect(c.complete({ tier: 'strong', system: 's', prompt: 'p' })).rejects.toBeInstanceOf(ModelRefusalError);
  });
});

describe('the factory', () => {
  it('returns the real client with a key, the stub without one', () => {
    expect(makeModelClient('sk-test')).toBeInstanceOf(ClaudeModelClient);
    expect(makeModelClient(undefined)).toBeInstanceOf(StubModelClient);
    expect(makeModelClient('')).toBeInstanceOf(StubModelClient);
  });
});
