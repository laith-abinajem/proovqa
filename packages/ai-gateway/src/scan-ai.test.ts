import { describe, expect, it } from 'vitest';
import { AiGateway, BudgetGuardError } from './gateway.js';
import { scanAi } from './scan-ai.js';

describe('scanAi', () => {
  it('gives each scan its own gateway, with the cap checked before any model call', async () => {
    const ai = scanAi('sk-test-key', 0);
    const a = ai.makeGateway();
    const b = ai.makeGateway();
    expect(a).toBeInstanceOf(AiGateway);
    expect(a).not.toBe(b);
    await expect(
      a.run({ tier: 'small', system: 's', prompt: 'p', estimatedCost: { inputTokens: 1, outputTokens: 1, usd: 0.001 } }),
    ).rejects.toBeInstanceOf(BudgetGuardError);
  });
});
