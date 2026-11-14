import { describe, expect, it } from "vitest";
import { PROVIDERS } from "../components/SetupGuide";
import { MODEL_PROVIDERS } from "../models.config";
import { knownPrice, providerOf, recommendationFor } from "./models";

describe("recommended model (spec 9, decision 159)", () => {
  it("every provider of the setup guide has a recommended model", () => {
    for (const p of PROVIDERS) {
      expect(recommendationFor(p.baseUrl), p.name).toMatchObject({ provider: p.name, usable: true });
      expect(recommendationFor(p.baseUrl)?.model.trim(), p.name).not.toBe("");
    }
    expect(MODEL_PROVIDERS.map((p) => p.name)).toEqual(PROVIDERS.map((p) => p.name));
  });

  it("finds the provider whatever the case or a slash at the end", () => {
    expect(providerOf(" HTTPS://api.openai.com/v1/ ")?.name).toBe("OpenAI");
  });

  it("offers nothing for another provider or a local model", () => {
    expect(recommendationFor("http://127.0.0.1:8787/v1")).toBeUndefined();
    expect(recommendationFor("https://api.openai.com/v2")).toBeUndefined();
    expect(recommendationFor("")).toBeUndefined();
  });

  it("is not usable when the connection test listed the models and it is not among them", () => {
    const { model } = recommendationFor("https://api.openai.com/v1")!;
    expect(recommendationFor("https://api.openai.com/v1", ["other-model", model])?.usable).toBe(true);
    expect(recommendationFor("https://api.openai.com/v1", ["other-model"])?.usable).toBe(false);
  });

  it("a known price is a positive number of dollars, and the recommended model has one where prices are listed", () => {
    for (const p of MODEL_PROVIDERS) {
      for (const [model, price] of Object.entries(p.prices)) {
        expect(price.input, model).toBeGreaterThan(0);
        expect(price.output, model).toBeGreaterThan(0);
      }
      if (Object.keys(p.prices).length > 0) expect(p.prices[p.recommended], p.name).toBeDefined();
    }
  });
});

describe("known prices (spec 9, decision 160)", () => {
  it("gives the table's price for a provider's model, and none for a model or provider it does not know", () => {
    expect(knownPrice("https://api.openai.com/v1", " gpt-6-luna ")).toEqual({ input: 0.1, output: 0.5 });
    expect(knownPrice("https://api.openai.com/v1", "some-new-model")).toBeUndefined();
    expect(knownPrice("http://127.0.0.1:8787/v1", "gpt-6-luna")).toBeUndefined();
  });

  it("prefers the price the provider's own model list gave", () => {
    const listed = { "vendor/model": { input: 3, output: 15 }, "gpt-6-luna": { input: 9, output: 9 } };
    expect(knownPrice("https://openrouter.ai/api/v1", "vendor/model", listed)).toEqual({ input: 3, output: 15 });
    expect(knownPrice("https://api.openai.com/v1", "gpt-6-luna", listed)).toEqual({ input: 9, output: 9 });
  });
});
