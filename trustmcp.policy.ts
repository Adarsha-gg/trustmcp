import type { PolicyDoc } from "./src/lib/policy";

const policy = {
  tools: {
    search_web: { minScore: 20, basePrice: 0, requiresApproval: null },
    get_market_data: { minScore: 50, basePrice: 0.02, requiresApproval: null },
    read_customer_records: { minScore: 70, basePrice: 0.05, requiresApproval: null },
    send_payment: { minScore: 85, basePrice: 0.1, requiresApproval: null },
    delete_records: { minScore: 90, basePrice: 0, requiresApproval: null },
  },
  guardrails: {
    budgetUsd: 1.0,
    velocityUsd: 0.4,
    burstMax: 4,
    quarantineMinutes: 5,
    quotaWindowMinutes: 5,
    tierQuotas: {
      AAA: 120,
      AA: 100,
      A: 80,
      BAA: 60,
      BA: 40,
      B: 25,
      CAA: 10,
      CA: 5,
      C: 3,
    },
  },
  approvalThresholdUsd: 10,
} satisfies PolicyDoc;

export default policy;
