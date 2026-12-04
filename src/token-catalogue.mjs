const catalogueUrl = 'https://pro-api.coingecko.com/api/v3/coins/list?include_platform=true';
const pageSize = 24;
const ttlMs = 300_000;
const solanaAddress = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let cached;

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
  }).sort((left, right) => Number(Boolean(right.paymentMethod)) - Number(Boolean(left.paymentMethod)) ||
    left.name.localeCompare(right.name));
  if (!coins.length) throw new Error('catalogue_invalid');
  return coins;
}

export async function searchCoinGeckoCatalogue({ apiKey, query, page, fetcher = fetch }) {
  if (!apiKey || typeof query !== 'string' || query.length > 64 ||
      !Number.isInteger(page) || page < 1 || page > 6250) throw new Error('catalogue_query_invalid');
  if (fetcher !== fetch) return selectPage(await loadCatalogue(apiKey, fetcher), query, page);
  if (!cached || cached.expiresAt <= Date.now()) {
    const entry = { expiresAt: Date.now() + ttlMs, result: loadCatalogue(apiKey, fetcher) };
    cached = entry;
    entry.result.catch(() => {
      if (cached === entry) entry.expiresAt = Date.now() + 5_000;
    });
  }
  return selectPage(await cached.result, query, page);
}

function selectPage(coins, query, page) {
  const term = query.trim().toLowerCase();
  const exactAddress = solanaAddress.test(query.trim());
  const matches = !term ? coins : coins.filter(coin => exactAddress
    ? coin.solanaMint === query.trim()
    : [coin.id, coin.name, coin.symbol].some(value => value.toLowerCase().includes(term)));
  const start = (page - 1) * pageSize;
  return { items: matches.slice(start, start + pageSize), total: matches.length, more: start + pageSize < matches.length };
}
