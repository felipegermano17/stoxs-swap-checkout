export const solMint = 'So11111111111111111111111111111111111111112';
const usdcMint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const solUsdcPool = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const minimumLiquidityUsd = 10_000;

const sources = {
  coingecko: {
    url: 'https://pro-api.coingecko.com/api/v3/onchain',
    label: 'Data by Coingecko API',
  },
  geckoterminal: {
    url: 'https://api.geckoterminal.com/api/v2',
    label: 'Data by GeckoTerminal public API',
  },
};

function usd(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) {
    value = Number(value);
  }
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export async function getMarketDecision({ mint, apiKey, provider = 'coingecko', fetcher = fetch }) {
  if (mint !== solMint) return { status: 'ineligible', reason: 'asset_not_supported' };

  const source = sources[provider];
  if (!Object.hasOwn(sources, provider) || (provider === 'coingecko' && !apiKey)) {
    return { status: 'unavailable', reason: 'market_source_unconfigured' };
  }

  let pool;
  try {
    const response = await fetcher(`${source.url}/networks/solana/pools/${solUsdcPool}`, {
      signal: AbortSignal.timeout(5_000),
      redirect: 'error',
      headers: provider === 'coingecko' ? { 'x-cg-pro-api-key': apiKey } : {},
    });
    if (response.status === 404) return { status: 'ineligible', reason: 'market_pool_missing' };
    if (!response.ok) return { status: 'unavailable', reason: 'market_source_unavailable' };
    ({ data: pool } = await response.json());
  } catch {
    return { status: 'unavailable', reason: 'market_source_unavailable' };
  }

  const liquidityUsd = usd(pool?.attributes?.reserve_in_usd);
  const volume24hUsd = usd(pool?.attributes?.volume_usd?.h24);
  const usdcPerSol = pool?.attributes?.base_token_price_quote_token;
  if (pool?.id !== `solana_${solUsdcPool}` ||
      pool.relationships?.base_token?.data?.id !== `solana_${solMint}` ||
      pool.relationships?.quote_token?.data?.id !== `solana_${usdcMint}` ||
      liquidityUsd === null || volume24hUsd === null) {
    return { status: 'unavailable', reason: 'market_data_invalid' };
  }

  const evidence = {
    network: 'solana-mainnet',
    pool: solUsdcPool,
    liquidityUsd,
    volume24hUsd,
    usdcPerSol,
    observedAt: new Date().toISOString(),
    attribution: source.label,
  };
  if (liquidityUsd < minimumLiquidityUsd) {
    return { status: 'ineligible', reason: 'market_liquidity_below_threshold', evidence };
  }
  if (volume24hUsd === 0) {
    return { status: 'ineligible', reason: 'market_no_volume_24h', evidence };
  }
  if (typeof usdcPerSol !== 'string' || !/^\d{1,12}(?:\.\d{1,18})?$/.test(usdcPerSol) || !/[1-9]/.test(usdcPerSol)) {
    return { status: 'unavailable', reason: 'market_reference_price_invalid' };
  }
  return { status: 'eligible', evidence };
}
