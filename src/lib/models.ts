/** Which provider a base URL belongs to, and the model recommended for it (spec 9, decision 159). */
import { MODEL_PROVIDERS, ModelPrice, ModelProvider } from "../models.config";

/** A base URL as typed may differ in case or end with a slash; the provider is the same. */
const tidy = (url: string) => url.trim().toLowerCase().replace(/\/+$/, "");

/** The setup guide's provider with this base URL; undefined for any other provider or a local model. */
export function providerOf(baseUrl: string): ModelProvider | undefined {
  const url = tidy(baseUrl);
  return MODEL_PROVIDERS.find((p) => tidy(p.baseUrl) === url);
}

export type Recommendation =
  /** `usable` is false when the connection test listed the key's models and this one is not among them. */
  { provider: string; model: string; usable: boolean };

/**
 * The model to offer next to the Model field. `listed` is what Test connection
 * found; empty until the test has run, when the recommendation is offered as it is.
 */
export function recommendationFor(baseUrl: string, listed: string[] = []): Recommendation | undefined {
  const provider = providerOf(baseUrl);
  if (!provider) return undefined;
  return {
    provider: provider.name,
    model: provider.recommended,
    usable: listed.length === 0 || listed.includes(provider.recommended),
  };
}

/**
 * The price of a model, when it is known (spec 9, decision 160): from the
 * provider's own model list if the connection test read one (OpenRouter sends
 * prices), otherwise from the table in models.config.ts.
 */
export function knownPrice(baseUrl: string, model: string, listed: Record<string, ModelPrice> = {}): ModelPrice | undefined {
  const name = model.trim();
  return listed[name] ?? providerOf(baseUrl)?.prices[name];
}
