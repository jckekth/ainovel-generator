/**
 * The recommended model and known prices for the providers of the setup guide
 * (spec 9, decisions 159, 160).
 *
 * `recommended` is the model that writes good prose at a low price on that
 * provider, not its most capable one. Prices are US dollars per 1 million
 * tokens. Check both against the provider's page before each release: a model
 * that is not listed simply has no known price.
 *
 * Checked 2026-11-11:
 *   OpenAI    https://developers.openai.com/api/docs/pricing (standard tier)
 *   DeepSeek  https://api-docs.deepseek.com/quick_start/pricing (peak hours, cache miss:
 *             the higher of its two prices, so the cost shown is never under the bill)
 *   OpenRouter has no prices here: they differ per route and are read from its
 *             model list (spec 9). Its recommended id was not confirmed against
 *             the live list; Test connection turns the button off if it is missing.
 */
export interface ModelPrice {
  /** US dollars per 1 million input tokens. */
  input: number;
  /** US dollars per 1 million output tokens. */
  output: number;
}

export interface ModelProvider {
  /** The provider's name, as in the setup guide. */
  name: string;
  baseUrl: string;
  recommended: string;
  prices: Record<string, ModelPrice>;
}

export const MODEL_PROVIDERS: ModelProvider[] = [
  {
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    recommended: "gpt-6-luna",
    prices: {
      "gpt-6-luna": { input: 0.1, output: 0.5 },
      "gpt-6.1-terra": { input: 1, output: 5 },
      "gpt-6.1-sol": { input: 2, output: 10 },
      "gpt-6-astra": { input: 10, output: 50 },
    },
  },
  {
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    recommended: "deepseek-flash",
    prices: {
      "deepseek-flash": { input: 0.3, output: 1.2 },
      "deepseek-v4-pro": { input: 1.32, output: 3.96 },
    },
  },
  {
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    recommended: "deepseek/deepseek-v4-flash",
    prices: {},
  },
];
