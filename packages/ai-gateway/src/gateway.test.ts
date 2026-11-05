import { describe, expect, it } from 'vitest';
import { BudgetLedger, BudgetExceededError } from './budget.js';
import { AiGateway, AiOffError, AllowanceExceededError, BudgetGuardError, MemoryAllowance, StubModelClient, type ModelClient } from './gateway.js';

const cost = (usd: number) => ({ inputTokens: 100, outputTokens: 50, usd });

describe('BudgetLedger', () => {
  it('tracks spend and remaining', () => {
    const l = new BudgetLedger({ usd: 1 });
    l.record('m', cost(0.3));
    expect(l.spentUsd).toBeCloseTo(0.3);
    expect(l.remainingUsd).toBeCloseTo(0.7);
  });

  it('refuses to record over the cap', () => {
    const l = new BudgetLedger({ usd: 0.5 });
    l.record('m', cost(0.4));
    expect(() => l.record('m', cost(0.2))).toThrow(BudgetExceededError);
  });

  it('enforces a token cap too', () => {
    const l = new BudgetLedger({ usd: 10, tokens: 100 });
    expect(l.canSpend({ inputTokens: 80, outputTokens: 40, usd: 0 })).toBe(false);
  });
});

describe('AiGateway', () => {
  it('redacts secrets before they reach the model', async () => {
    let seen = '';
    const client: ModelClient = {
      async complete(req) {
        seen = req.system + ' ' + req.prompt;
        return { text: 'ok', model: 'stub-small', cost: cost(0.01) };
      },
    };
    const g = new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance: new MemoryAllowance(null), client });
    await g.run({
      tier: 'small',
      system: 'admin password is Hunter2Pass!',
      prompt: 'email ali@example.com phone 0791234567',
      estimatedCost: cost(0.01),
      knownSecrets: ['Hunter2Pass!'],
    });
    expect(seen).not.toContain('Hunter2Pass!');
    expect(seen).not.toContain('ali@example.com');
    expect(seen).not.toContain('0791234567');
  });

  it("strips a site's secrets from the prompt, and leaves Proov's own instructions whole", async () => {
    const seen: string[] = [];
    const client: ModelClient = {
      async complete(req) {
        seen.push(req.system, req.prompt);
        return { text: 'ok', model: 'stub-small', cost: cost(0.01) };
      },
    };
    const g = new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance: new MemoryAllowance(null), client, knownSecrets: ['test'] });
    await g.run({ tier: 'small', system: 'You review one browser test', prompt: 'The page says: test, and Hunter2Pass!', estimatedCost: cost(0.01), knownSecrets: ['Hunter2Pass!'] });
    expect(seen).toEqual(['You review one browser test', 'The page says: [SECRET], and [SECRET]']);
  });

  it('refuses when the budget guard fails', async () => {
    const g = new AiGateway({ ledger: new BudgetLedger({ usd: 0.001 }), allowance: new MemoryAllowance(null), client: new StubModelClient() });
    await expect(
      g.run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(1) }),
    ).rejects.toBeInstanceOf(BudgetGuardError);
  });

  it('refuses every call in AI-off mode', async () => {
    const g = new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance: new MemoryAllowance(null), client: new StubModelClient(), aiOff: true });
    await expect(
      g.run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0) }),
    ).rejects.toBeInstanceOf(AiOffError);
  });

  it('records the ledger after a successful call', async () => {
    const ledger = new BudgetLedger({ usd: 1 });
    const g = new AiGateway({ ledger, allowance: new MemoryAllowance(null), client: new StubModelClient(() => 'hi') });
    await g.run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0) });
    expect(ledger.snapshot().calls).toBe(1);
  });

  it("stops at the month's allowance across scans: reserved before the call, settled with the real cost after", async () => {
    const allowance = new MemoryAllowance(0.05);
    const pay = (usd: number): ModelClient => ({ complete: async () => ({ text: 'ok', model: 'm', cost: cost(usd) }) });
    // Two scans, each with its own budget, share the organization's month.
    await new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance, client: pay(0.015) }).run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0.02) });
    expect(allowance.spentUsd).toBeCloseTo(0.015);
    const second = new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance, client: pay(0.03) });
    await second.run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0.03) });
    await expect(second.run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0.01) })).rejects.toBeInstanceOf(AllowanceExceededError);
    expect(allowance.spentUsd).toBeCloseTo(0.045);
  });

  it('gives a failed call its reservation back', async () => {
    const allowance = new MemoryAllowance(1);
    const broken: ModelClient = { complete: async () => Promise.reject(new Error('provider down')) };
    await expect(new AiGateway({ ledger: new BudgetLedger({ usd: 1 }), allowance, client: broken }).run({ tier: 'small', system: '', prompt: 'x', estimatedCost: cost(0.5) })).rejects.toThrow('provider down');
    expect(allowance.spentUsd).toBe(0);
  });
});
