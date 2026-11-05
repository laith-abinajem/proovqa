import { describe, expect, it, vi } from 'vitest';
import { AiGateway, AllowanceExceededError, BudgetGuardError, MemoryAllowance } from './gateway.js';
import { scanAi } from './scan-ai.js';

const sent = vi.hoisted(() => [] as string[]);
vi.mock('./claude.js', () => ({
  makeModelClient: () => ({
    complete: async (req: { prompt: string }) => {
      sent.push(req.prompt);
      return { text: 'ok', model: 'stub', cost: { inputTokens: 1, outputTokens: 1, usd: 0.001 } };
    },
  }),
}));

describe('scanAi', () => {
  it('strips a site’s saved secrets from the prompts of its own scan', async () => {
    const ai = scanAi('sk-test-key', () => new MemoryAllowance(null));
    const request = { tier: 'small' as const, system: 's', prompt: 'the page says Hunter2Pass!', estimatedCost: { inputTokens: 1, outputTokens: 1, usd: 0.001 } };
    await ai.makeGateway('org-1', ['Hunter2Pass!']).run(request);
    await ai.makeGateway('org-1').run(request);
    expect(sent).toEqual(['the page says [SECRET]', 'the page says Hunter2Pass!']);
  });

  it('gives each scan its own gateway, with the cap checked before any model call', async () => {
    const ai = scanAi('sk-test-key', () => new MemoryAllowance(null), 0);
    const a = ai.makeGateway('org-1');
    const b = ai.makeGateway('org-1');
    expect(a).toBeInstanceOf(AiGateway);
    expect(a).not.toBe(b);
    await expect(
      a.run({ tier: 'small', system: 's', prompt: 'p', estimatedCost: { inputTokens: 1, outputTokens: 1, usd: 0.001 } }),
    ).rejects.toBeInstanceOf(BudgetGuardError);
  });

  it('draws on the scanned organization’s monthly allowance, so a used-up month stops the AI', async () => {
    const asked: string[] = [];
    const ai = scanAi('sk-test-key', (orgId) => (asked.push(orgId), new MemoryAllowance(0)));
    await expect(ai.makeGateway('org-free').run({ tier: 'small', system: 's', prompt: 'p', estimatedCost: { inputTokens: 1, outputTokens: 1, usd: 0.001 } })).rejects.toBeInstanceOf(AllowanceExceededError);
    expect(asked).toEqual(['org-free']);
  });
});
