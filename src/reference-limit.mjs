// USDC has 6 decimals and SOL has 9. The source is USDC per SOL.
export function coinGeckoSolLimit(usdcMinorUnits, price) {
  if (typeof usdcMinorUnits !== 'bigint' || usdcMinorUnits <= 0n ||
      typeof price !== 'string' || !/^\d{1,12}(?:\.\d{1,18})?$/.test(price)) {
    throw new Error('market_reference_price_invalid');
  }
  const [whole, fraction = ''] = price.split('.');
  const denominator = BigInt(whole + fraction);
  if (denominator === 0n) throw new Error('market_reference_price_invalid');
  const numerator = usdcMinorUnits * 1_000n * 10n ** BigInt(fraction.length);
  return {
    referenceLamports: (numerator + denominator - 1n) / denominator,
    // Reserve at most one percent over the live reference, including swap fee and impact.
    referenceMaximumLamports: (numerator * 101n + denominator * 100n - 1n) / (denominator * 100n),
  };
}

export function applyReferenceLimit(quote, usdcMinorUnits, price) {
  const reference = coinGeckoSolLimit(usdcMinorUnits, price);
  if (quote.quotedLamports > reference.referenceMaximumLamports) {
    throw new Error('pool_price_above_market_limit');
  }
  const maximumLamports = quote.maximumLamports < reference.referenceMaximumLamports
    ? quote.maximumLamports : reference.referenceMaximumLamports;
  return { ...quote, ...reference, maximumLamports };
}
