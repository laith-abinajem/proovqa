// The AI a scan gets: one shared Claude client, and a fresh gateway per scan with its own USD cap,
// drawing on its organization's monthly allowance. Both workers build it here, so neither can drift.

import { BudgetLedger } from './budget.js';
import { makeModelClient } from './claude.js';
import { AiGateway, type Allowance } from './gateway.js';

/** Hard per-scan AI cap in USD; the gateway checks it before every model call. */
export const SCAN_AI_BUDGET_USD = 0.5;

/** The `ai` option for runScan: a per-scan gateway factory sharing one client built from the key;
 *  `allowanceFor` is the scanned site's organization's monthly AI allowance (the plan's). */
export function scanAi(apiKey: string, allowanceFor: (orgId: string) => Allowance, budgetUsd = SCAN_AI_BUDGET_USD): { makeGateway: (orgId: string, knownSecrets?: string[]) => AiGateway } {
  const client = makeModelClient(apiKey);
  return {
    makeGateway: (orgId, knownSecrets) => new AiGateway({ ledger: new BudgetLedger({ usd: budgetUsd }), allowance: allowanceFor(orgId), client, ...(knownSecrets ? { knownSecrets } : {}) }),
  };
}
