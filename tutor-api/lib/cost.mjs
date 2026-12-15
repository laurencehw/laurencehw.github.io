// Claude Haiku 5.5 list prices, US$ per million tokens, for prompts of 100K tokens
// or fewer (ours are about 5K). Check https://platform.claude.com/docs/en/about-claude/pricing
// before relying on the dollar figures; the hard ceiling is the prepaid balance anyway.
export const MODEL = "claude-haiku-5-5";
export const PRICE = { input: 0.10, output: 0.50, cacheRead: 0.01, cacheWrite: 0.125 };

export function costUSD(usage = {}) {
  const m = 1e6;
  return (
    (usage.input_tokens || 0) * PRICE.input / m +
    (usage.output_tokens || 0) * PRICE.output / m +
    (usage.cache_read_input_tokens || 0) * PRICE.cacheRead / m +
    (usage.cache_creation_input_tokens || 0) * PRICE.cacheWrite / m
  );
}
