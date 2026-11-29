// USD per million tokens. Mirrors apps/web/src/modules/smart-inbox/labels.ts
// (PRICES) -- keep both in sync. Indicative only; the Anthropic Console is
// the source of truth for billing.
export const AI_PRICES_USD_PER_MILLION: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
}

export function estimateCostUsd(model: string, usage: {
  inputTokens: number
  outputTokens: number
  cacheReadInputTokens: number
  cacheCreationInputTokens: number
}): number | null {
  const price = AI_PRICES_USD_PER_MILLION[model]
  if (!price) return null
  return (usage.inputTokens * price.input
    + usage.cacheReadInputTokens * price.cacheRead
    + usage.cacheCreationInputTokens * price.cacheWrite
    + usage.outputTokens * price.output) / 1_000_000
}
