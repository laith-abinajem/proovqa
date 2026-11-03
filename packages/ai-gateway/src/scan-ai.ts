// The AI a scan gets: one shared Claude client, and a fresh gateway with its own USD cap per scan.
// The worker CLI and the API's embedded worker both build it here, so neither can drift.

import { BudgetLedger } from './budget.js';
import { makeModelClient } from './claude.js';
import { AiGateway, MemoryAllowance } from './gateway.js';

/** Hard per-scan AI cap in USD; the gateway checks it before every model call. */
export const SCAN_AI_BUDGET_USD = 0.5;

/** The `ai` option for runScan: a per-scan gateway factory sharing one client built from the key. */
export function scanAi(apiKey: string, budgetUsd = SCAN_AI_BUDGET_USD): { makeGateway: () => AiGateway } {
  const client = makeModelClient(apiKey);
  return {
    makeGateway: () => new AiGateway({ ledger: new BudgetLedger({ usd: budgetUsd }), allowance: new MemoryAllowance(null), client }),
  };
}
