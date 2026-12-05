// Market data identifies the reference asset. Execution uses the approved DevNet mint.
const priceUrl = 'https://pro-api.coingecko.com/api/v3/simple/price';
const maxAgeSeconds = 300;
const usdcId = 'usd-coin';
const u64Max = (1n << 64n) - 1n;

function positiveDecimal(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw Error('market_reference_price_invalid');
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw Error('market_reference_price_invalid');
  const [, integer, fraction = '', exponent = '0'] = match;
  const scale = fraction.length - Number(exponent);
  if (Math.abs(scale) > 30) throw Error('market_reference_price_invalid');
  const coefficient = BigInt(integer + fraction);
  return scale >= 0
    ? [coefficient, 10n ** BigInt(scale)]
    : [coefficient * 10n ** BigInt(-scale), 1n];
}

export function computeTokenReferenceLimit(usdcUnits, decimals, assetUsd, usdcUsd) {
  if (typeof usdcUnits !== 'bigint' || usdcUnits <= 0n || usdcUnits > u64Max ||
      !Number.isInteger(decimals) || decimals < 0 || decimals > 9) throw Error('market_reference_price_invalid');
  const [assetNumerator, assetDenominator] = positiveDecimal(assetUsd);
  const [usdcNumerator, usdcDenominator] = positiveDecimal(usdcUsd);
  const numerator = usdcUnits * usdcNumerator * assetDenominator * 10n ** BigInt(decimals);
  const denominator = 1_000_000n * assetNumerator * usdcDenominator;
  const referenceUnits = (numerator + denominator - 1n) / denominator;
  const referenceMaximumUnits = (numerator * 101n + denominator * 100n - 1n) / (denominator * 100n);
  if (referenceMaximumUnits > u64Max) throw Error('market_reference_price_invalid');
  return { referenceUnits, referenceMaximumUnits };
}

export async function readTokenReference({ asset, usdcUnits, apiKey, fetcher = fetch, now = Date.now }) {
  const params = new URLSearchParams({
    ids: `${asset.id},${usdcId}`, vs_currencies: 'usd', precision: 'full',
    include_last_updated_at: 'true', include_24hr_vol: 'true',
  });
  const response = await fetcher(priceUrl + '?' + params, {
    signal: AbortSignal.timeout(5_000), cache: 'no-store', redirect: 'error', headers: { 'x-cg-pro-api-key': apiKey },
  });
  if (!response.ok) throw Error('market_source_unavailable');
  const prices = await response.json();
  const reference = prices?.[asset.id];
  const usdc = prices?.[usdcId];
  const current = Math.floor(now() / 1000);
  for (const row of [reference, usdc]) {
    const updated = row?.last_updated_at;
    if (!Number.isSafeInteger(updated) || updated > current + 15 || current - updated > maxAgeSeconds) {
      throw Error('market_reference_stale');
    }
    if (!Number.isFinite(row.usd_24h_vol) || row.usd_24h_vol <= 0) throw Error('market_no_volume_24h');
  }
  return {
    ...computeTokenReferenceLimit(usdcUnits, asset.decimals, reference.usd, usdc.usd),
    observedAt: new Date(Math.min(reference.last_updated_at, usdc.last_updated_at) * 1000).toISOString(),
  };
}
