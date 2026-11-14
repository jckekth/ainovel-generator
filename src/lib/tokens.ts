/**
 * Tokens the AI calls used (spec 6.6, decision 87): from the provider's usage
 * report, or estimated when it sends none.
 */
import { t } from "../i18n";
import type { ChatMessage, Usage } from "./ai";

export interface Tokens {
  input: number;
  output: number;
  /** True when any part was estimated, because a provider sent no usage report. */
  estimated?: boolean;
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * A rough count for mixed text, such as English instructions around Chinese
 * story text: one per Chinese, Japanese or Korean character, and words × 4/3
 * for the rest (spec 6.1, decision 53).
 */
export function estimateTextTokens(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  const words = text.replace(CJK, " ").split(/\s+/).filter(Boolean).length;
  return cjk + Math.ceil((words * 4) / 3);
}

/** The tokens of one call: the provider's report, or an estimate from what was sent and received. */
export function callTokens(usage: Usage | null, messages: ChatMessage[], answer: string): Tokens {
  if (usage) return { input: usage.input, output: usage.output };
  return {
    input: estimateTextTokens(messages.map((m) => m.content).join("\n")),
    output: estimateTextTokens(answer),
    estimated: true,
  };
}

export function addTokens(a: Tokens | undefined, b: Tokens | undefined): Tokens | undefined {
  if (!a) return b;
  if (!b) return a;
  const sum: Tokens = { input: a.input + b.input, output: a.output + b.output };
  if (a.estimated || b.estimated) sum.estimated = true;
  return sum;
}

/** Tokens read from a file, which may have been edited by hand; undefined when unusable. */
export function readTokens(raw: unknown): Tokens | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const input = Number(r.input);
  const output = Number(r.output);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return undefined;
  return r.estimated === true ? { input, output, estimated: true } : { input, output };
}

/** "1,200 in · 300 out tokens", with "≈" and "estimated" when estimated. */
export function formatTokens(tokens: Tokens): string {
  return t(tokens.estimated ? "tokens.amountEstimated" : "tokens.amount", { input: tokens.input, output: tokens.output });
}

/** What the model costs, in US dollars per 1 million tokens (spec 6.6, decision 160). */
export interface Prices {
  input: number;
  output: number;
}

/** The two prices from Settings, or null when either is missing: then no cost is shown anywhere. */
export function pricesOf(settings: { priceInput: number | null; priceOutput: number | null }): Prices | null {
  const { priceInput: input, priceOutput: output } = settings;
  return isPrice(input) && isPrice(output) ? { input, output } : null;
}

/** A price is a number of dollars, zero or more; zero is a model that costs nothing, such as a local one. */
export function isPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * The price typed in a Settings field, or null when it is not one. A comma counts
 * as the decimal point, as many keyboards type it ("0,5"); empty text is no price.
 */
export function readPrice(text: string): number | null {
  const typed = text.trim().replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(typed)) return null;
  const value = Number(typed);
  return isPrice(value) ? value : null;
}

/** What these tokens cost in US dollars at these prices. */
export function tokenCost(tokens: Tokens, prices: Prices): number {
  return (tokens.input * prices.input + tokens.output * prices.output) / 1_000_000;
}

/**
 * "≈ $0.012": three decimals under one dollar, since a block costs a fraction of
 * a cent, and two from there. Always "≈", and rounded up, so the cost shown is
 * not under the bill: providers discount cached input and round in their own way.
 */
export function formatCost(dollars: number): string {
  const places = dollars < 1 ? 3 : 2;
  const unit = 10 ** places;
  // The small step back keeps an exact amount such as 0.012 from rounding up to 0.013.
  const shown = Math.max(Math.ceil(dollars * unit - 1e-9) / unit, 0);
  return `≈ $${shown.toFixed(shown >= 1 ? 2 : 3)}`;
}

/** The tokens, followed by their cost when the price is known: "1,200 in · 300 out tokens · ≈ $0.001". */
export function formatTokensWithCost(tokens: Tokens, prices: Prices | null): string {
  return prices ? `${formatTokens(tokens)} · ${formatCost(tokenCost(tokens, prices))}` : formatTokens(tokens);
}
