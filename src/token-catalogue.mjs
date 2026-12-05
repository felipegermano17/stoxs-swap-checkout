const catalogueUrl = 'https://pro-api.coingecko.com/api/v3/coins/list?include_platform=true';
const pageSize = 24;
const ttlMs = 300_000;
const logoTtlMs = 6 * 60 * 60 * 1_000;
const featuredIds = [
  'bitcoin', 'ethereum', 'tether', 'chainlink', 'jupiter-exchange-solana', 'jito-governance-token',
  'paypal-usd', 'dai', 'avalanche-2', 'binancecoin', 'ripple', 'cardano',
];
const browsePriority = new Map(['solana', 'usd-coin', ...featuredIds].map((id, index) => [id, index]));
const solanaAddress = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let cached;
const logos = new Map();
let loadingLogos = false;
let retryLogosAt = 0;

function parseCoin(value) {
  if (!value || typeof value.id !== 'string' || typeof value.name !== 'string' ||
      typeof value.symbol !== 'string' || !value.id || !value.name || !value.symbol ||
      value.id.length > 150 || value.name.length > 180 || value.symbol.length > 40) return null;
  const mint = value.platforms?.solana;
  return {
    id: value.id, name: value.name, symbol: value.symbol,
    solanaMint: typeof mint === 'string' && solanaAddress.test(mint) ? mint : null,
    paymentMethod: value.id === 'solana' ? 'sol' : value.id === 'usd-coin' ? 'usdc' : null,
  };
}

async function loadCatalogue(apiKey, fetcher) {
  const response = await fetcher(catalogueUrl, {
    signal: AbortSignal.timeout(8_000),
    redirect: 'error',
    cache: 'no-store',
    headers: { 'x-cg-pro-api-key': apiKey },
  });
  if (!response.ok) throw new Error('catalogue_unavailable');
  const data = await response.json();
  if (!Array.isArray(data) || data.length === 0 || data.length > 150_000) throw new Error('catalogue_invalid');
  const seen = new Set();
  const coins = data.flatMap(value => {
    const coin = parseCoin(value);
    if (!coin || seen.has(coin.id)) return [];
    seen.add(coin.id);
    return [coin];
  }).sort((left, right) => (browsePriority.get(left.id) ?? browsePriority.size) -
    (browsePriority.get(right.id) ?? browsePriority.size) ||
    left.name.localeCompare(right.name));
  if (!coins.length) throw new Error('catalogue_invalid');
  return coins;
}

export async function searchCoinGeckoCatalogue({ apiKey, query, page, includeLogos = false, paymentAssets, fetcher = fetch }) {
  if (!apiKey || typeof query !== 'string' || query.length > 64 ||
      !Number.isInteger(page) || page < 1 || page > 6250) throw new Error('catalogue_query_invalid');
  if (fetcher !== fetch) {
    const result = selectPage(await loadCatalogue(apiKey, fetcher), query, page, paymentAssets);
    return includeLogos ? withLogos(result, apiKey, fetcher, new Map()) : result;
  }
  if (!cached || cached.expiresAt <= Date.now()) {
    const entry = { expiresAt: Date.now() + ttlMs, result: loadCatalogue(apiKey, fetcher) };
    cached = entry;
    entry.result.catch(() => {
      if (cached === entry) entry.expiresAt = Date.now() + 5_000;
    });
  }
  const result = selectPage(await cached.result, query, page, paymentAssets);
  return includeLogos ? withLogos(result, apiKey, fetcher, logos) : result;
}

function selectPage(coins, query, page, paymentAssets) {
  const address = query.trim();
  const term = address.toLowerCase();
  const exactAddress = solanaAddress.test(address);
  const routes = paymentAssets && new Map(paymentAssets.map(asset => [asset.id, asset]));
  const candidates = routes ? coins.flatMap(coin => {
    if (coin.paymentMethod) {
      return term ? [{ ...coin, decimals: coin.paymentMethod === 'sol' ? 9 : 6 }] : [];
    }
    const route = routes.get(coin.id);
    return route ? [{
      ...coin, name: route.name, symbol: route.symbol, solanaMint: route.mint,
      paymentMethod: route.id, decimals: route.decimals,
    }] : [];
  }) : coins;
  const matches = candidates.filter(coin => {
    if (!term) return routes || !coin.paymentMethod && browsePriority.has(coin.id);
    if (exactAddress) return coin.solanaMint === address;
    return [coin.id, coin.name, coin.symbol].some(value => value.toLowerCase().includes(term));
  });
  const start = (page - 1) * pageSize;
  return { items: matches.slice(start, start + pageSize), total: matches.length, more: start + pageSize < matches.length };
}

async function withLogos(page, apiKey, fetcher, cache) {
  const now = Date.now();
  const missing = page.items.filter(coin => !['sol', 'usdc'].includes(coin.paymentMethod) &&
    (cache.get(coin.id)?.expiresAt ?? 0) <= now);
  if (missing.length && (cache !== logos || (!loadingLogos && now >= retryLogosAt))) {
    if (cache === logos) loadingLogos = true;
    try {
      const ids = new Set(missing.map(coin => coin.id));
      const params = new URLSearchParams({ vs_currency: 'usd', ids: [...ids].join(','), per_page: String(ids.size) });
      const response = await fetcher('https://pro-api.coingecko.com/api/v3/coins/markets?' + params, {
        signal: AbortSignal.timeout(1_200),
        redirect: 'error',
        cache: 'no-store',
        headers: { 'x-cg-pro-api-key': apiKey },
      });
      if (!response.ok) throw new Error('catalogue_logos_unavailable');
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > pageSize) throw new Error('catalogue_logos_invalid');
      const images = new Map();
      for (const row of rows) {
        if (!row || !ids.has(row.id) || typeof row.image !== 'string' || row.image.length > 400) continue;
        const url = URL.parse(row.image);
        if (!url || url.origin !== 'https://coin-images.coingecko.com' || url.username || url.password ||
            !/^\/coins\/images\/\d+\/[^/]+\/[^/]+\.(?:png|jpe?g|webp|gif)$/i.test(url.pathname)) continue;
        images.set(row.id, url.href);
      }
      for (const id of ids) cache.set(id, { logoUrl: images.get(id), expiresAt: now + logoTtlMs });
      while (cache.size > 1_024) cache.delete(cache.keys().next().value);
    } catch {
      if (cache === logos) retryLogosAt = now + 30_000;
    } finally {
      if (cache === logos) loadingLogos = false;
    }
  }
  return { ...page, items: page.items.map(coin => {
    const logoUrl = cache.get(coin.id)?.logoUrl;
    return logoUrl ? { ...coin, logoUrl } : coin;
  }) };
}
