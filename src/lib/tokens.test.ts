import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n";
import {
  addTokens,
  callTokens,
  estimateTextTokens,
  formatCost,
  formatTokens,
  formatTokensWithCost,
  isPrice,
  pricesOf,
  readPrice,
  readTokens,
  tokenCost,
} from "./tokens";

afterEach(() => setLocale("en"));

describe("tokens (spec 6.6, decision 87)", () => {
  it("estimates mixed text: one per Chinese character, words × 4/3 for the rest", () => {
    expect(estimateTextTokens("one two three")).toBe(4);
    expect(estimateTextTokens("林峰笑了")).toBe(4);
    expect(estimateTextTokens("Lin Feng 笑了")).toBe(2 + 3);
    expect(estimateTextTokens("")).toBe(0);
  });

  it("takes the provider's report, or estimates and marks it", () => {
    const messages = [{ role: "user" as const, content: "one two three" }];
    expect(callTokens({ input: 10, output: 5 }, messages, "x")).toEqual({ input: 10, output: 5 });
    expect(callTokens(null, messages, "林峰")).toEqual({ input: 4, output: 2, estimated: true });
  });

  it("adds up, staying estimated once any part was", () => {
    expect(addTokens(undefined, { input: 1, output: 2 })).toEqual({ input: 1, output: 2 });
    expect(addTokens({ input: 1, output: 2 }, undefined)).toEqual({ input: 1, output: 2 });
    expect(addTokens({ input: 1, output: 2 }, { input: 3, output: 4 })).toEqual({ input: 4, output: 6 });
    expect(addTokens({ input: 1, output: 2, estimated: true }, { input: 3, output: 4 })).toEqual({ input: 4, output: 6, estimated: true });
  });

  it("reads tokens from a file, ignoring junk", () => {
    expect(readTokens({ input: "12", output: 3 })).toEqual({ input: 12, output: 3 });
    expect(readTokens({ input: 1, output: 2, estimated: true })).toEqual({ input: 1, output: 2, estimated: true });
    expect(readTokens({ input: "x", output: 2 })).toBeUndefined();
    expect(readTokens("lots")).toBeUndefined();
    expect(readTokens(null)).toBeUndefined();
  });

  it("formats in the UI language, with ≈ when estimated", () => {
    expect(formatTokens({ input: 4800, output: 1200 })).toBe("4,800 in · 1,200 out tokens");
    expect(formatTokens({ input: 10, output: 2, estimated: true })).toBe("≈ 10 in · 2 out tokens (estimated)");
    setLocale("zh-Hant");
    expect(formatTokens({ input: 4800, output: 1200 })).toBe("輸入 4,800・輸出 1,200 token");
  });
});

describe("the price of tokens (spec 6.6, decision 160)", () => {
  const prices = { input: 0.1, output: 0.5 };

  it("costs input tokens at the input price plus output tokens at the output price, per 1 million", () => {
    expect(tokenCost({ input: 1_000_000, output: 0 }, prices)).toBeCloseTo(0.1);
    expect(tokenCost({ input: 0, output: 1_000_000 }, prices)).toBeCloseTo(0.5);
    expect(tokenCost({ input: 1200, output: 300 }, { input: 2, output: 10 })).toBeCloseTo(0.0054);
  });

  it("shows three decimals under one dollar and two from there, always with ≈", () => {
    expect(formatCost(0.0054)).toBe("≈ $0.006");
    expect(formatCost(0.004)).toBe("≈ $0.004");
    expect(formatCost(0.25)).toBe("≈ $0.250");
    expect(formatCost(1.5)).toBe("≈ $1.50");
    expect(formatCost(12)).toBe("≈ $12.00");
    expect(formatCost(0)).toBe("≈ $0.000");
  });

  it("rounds up, so the cost shown is never under the amount", () => {
    expect(formatCost(0.00001)).toBe("≈ $0.001");
    expect(formatCost(0.0108)).toBe("≈ $0.011");
    expect(formatCost(1.231)).toBe("≈ $1.24");
    // Just under a dollar rounds up to one, written like any amount from a dollar up.
    expect(formatCost(0.9995)).toBe("≈ $1.00");
    // An exact amount is not pushed up by floating point.
    expect(formatCost(0.012)).toBe("≈ $0.012");
    expect(formatCost(0.12)).toBe("≈ $0.120");
    expect(formatCost(2.5)).toBe("≈ $2.50");
  });

  it("needs both prices: with either missing there are no prices, so no cost is shown", () => {
    expect(pricesOf({ priceInput: 0.1, priceOutput: 0.5 })).toEqual(prices);
    expect(pricesOf({ priceInput: 0.1, priceOutput: null })).toBeNull();
    expect(pricesOf({ priceInput: null, priceOutput: 0.5 })).toBeNull();
    // Zero is a price: a local model costs nothing.
    expect(pricesOf({ priceInput: 0, priceOutput: 0 })).toEqual({ input: 0, output: 0 });
  });

  it("takes only a number of zero or more as a price", () => {
    expect([0, 0.25, 30].every(isPrice)).toBe(true);
    expect([-1, NaN, Infinity, "0.5", null, undefined].some(isPrice)).toBe(false);
  });

  it("reads a typed price: a comma is the decimal point, and text that is not a price gives none (decision 172)", () => {
    expect(readPrice("2")).toBe(2);
    expect(readPrice(" 0.25 ")).toBe(0.25);
    expect(readPrice("0,5")).toBe(0.5);
    expect(readPrice(".5")).toBe(0.5);
    expect(readPrice("3.")).toBe(3);
    expect(readPrice("0")).toBe(0);
    for (const text of ["", "  ", "abc", "-5", "1e3", "1,000.5", "$2", ".", "Infinity"]) expect(readPrice(text), text).toBeNull();
  });

  it("writes the cost after the tokens when the price is known, and the tokens alone otherwise", () => {
    const tokens = { input: 1200, output: 300 };
    expect(formatTokensWithCost(tokens, { input: 2, output: 10 })).toBe("1,200 in · 300 out tokens · ≈ $0.006");
    expect(formatTokensWithCost(tokens, null)).toBe("1,200 in · 300 out tokens");
    expect(formatTokensWithCost({ ...tokens, estimated: true }, prices)).toBe("≈ 1,200 in · 300 out tokens (estimated) · ≈ $0.001");
  });
});
