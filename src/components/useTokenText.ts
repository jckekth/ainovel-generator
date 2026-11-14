import { useCallback, useEffect, useState } from "react";
import { loadSettings, onSettingsSaved } from "../lib/settings";
import { formatTokensWithCost, Prices, pricesOf, Tokens } from "../lib/tokens";

/**
 * The model's prices from Settings (spec 6.6, decision 160); null until they are
 * read and while either is missing. It follows later saves, since a story stays
 * open while Settings is changed (decision 157).
 */
export function usePrices(): Prices | null {
  const [prices, setPrices] = useState<Prices | null>(null);
  useEffect(() => {
    let live = true;
    loadSettings()
      .then((s) => live && setPrices(pricesOf(s)))
      .catch(() => undefined);
    const stop = onSettingsSaved((s) => setPrices(pricesOf(s)));
    return () => {
      live = false;
      stop();
    };
  }, []);
  return prices;
}

/**
 * How a page writes tokens: with what they cost when the price is known, as
 * tokens alone otherwise. The cost is worked out here, when shown, and is
 * never saved with the story.
 */
export function useTokenText(): (tokens: Tokens) => string {
  const prices = usePrices();
  return useCallback((tokens: Tokens) => formatTokensWithCost(tokens, prices), [prices]);
}
