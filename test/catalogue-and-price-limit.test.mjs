import assert from 'node:assert/strict';
import test from 'node:test';
import { searchCoinGeckoCatalogue } from '../src/token-catalogue.mjs';
import { applyReferenceLimit, coinGeckoSolLimit } from '../src/reference-limit.mjs';

test('the limit combines the exact CoinGecko rate and the DevNet quote conservatively', () => {
  assert.deepEqual(coinGeckoSolLimit(100_000_000n, '125.00'), {
    referenceLamports: 800_000_000n, referenceMaximumLamports: 808_000_000n,
  });
  assert.equal(coinGeckoSolLimit(1n, '3').referenceLamports, 334n);
  assert.throws(() => coinGeckoSolLimit(1n, '0.00'), /market_reference_price_invalid/);
  assert.throws(() => coinGeckoSolLimit(1n, '1e2'), /market_reference_price_invalid/);
  const quote = { quotedLamports: 807_000_000n, maximumLamports: 812_000_000n };
  assert.equal(applyReferenceLimit(quote, 100_000_000n, '125').maximumLamports, 808_000_000n);
  assert.equal(applyReferenceLimit(quote, 100_000_000n, '100').maximumLamports, 812_000_000n);
  assert.throws(() => applyReferenceLimit(quote, 100_000_000n, '126'), /pool_price_above_market_limit/);
});

test('the complete active catalogue is paged, searchable and binds payment by provider ID', async () => {
  const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  const catalogue = [
    { id: 'solana', symbol: 'sol', name: 'Solana', platforms: {} },
    { id: 'usd-coin', symbol: 'usdc', name: 'USDC', platforms: {} },
    { id: 'duplicate-symbol', symbol: 'sol', name: 'Unaffiliated Sol', platforms: { ethereum: '0x123' } },
    { id: 'bonk', symbol: 'bonk', name: 'Bonk', platforms: { solana: mint } },
    { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
    { id: 'jupiter-exchange-solana', symbol: 'jup', name: 'Jupiter' },
    ...Array.from({ length: 29 }, (_, i) => ({ id: `example-${i}`, symbol: `e${i}`, name: `Example ${i}` })),
  ];
  const lookup = (query, page = 1) => searchCoinGeckoCatalogue({ apiKey: 'fixture', query, page,
    fetcher: async (url, init) => {
      assert.equal(new URL(url).searchParams.get('include_platform'), 'true');
      assert.equal(init.headers['x-cg-pro-api-key'], 'fixture');
      return Response.json(catalogue);
    },
  });
  const featured = await lookup('  ');
  assert.deepEqual(featured.items.map(coin => coin.id), ['bitcoin', 'jupiter-exchange-solana']);
  assert.equal(featured.total, 2);
  assert.equal(featured.more, false);
  const first = await lookup('example');
  const second = await lookup('example', 2);
  assert.equal(first.total, 29);
  assert.equal(first.items.length, 24);
  assert.equal(first.more, true);
  assert.equal(second.more, false);
  assert.equal(new Set([...first.items, ...second.items].map(coin => coin.id)).size, 29);
  assert.deepEqual((await lookup('SOL')).items.map(coin => [coin.id, coin.paymentMethod]),
    [['solana', 'sol'], ['jupiter-exchange-solana', null], ['duplicate-symbol', null]]);
  assert.equal((await lookup(mint)).items[0].id, 'bonk');
  assert.equal((await lookup(mint.toLowerCase())).total, 0);
  assert.equal((await lookup('no-result')).total, 0);
  await assert.rejects(searchCoinGeckoCatalogue({ apiKey: 'fixture', query: '', page: 1,
    fetcher: async () => Response.json([{ invalid: true }]),
  }), /catalogue_invalid/);
});

test('logos are matched by CoinGecko ID and a missing image never removes a search result', async () => {
  const items = [
    { id: 'bonk', symbol: 'bonk', name: 'Bonk' },
    { id: 'lookalike', symbol: 'bonk', name: 'Unrelated token' },
  ];
  const logoUrl = 'https://coin-images.coingecko.com/coins/images/28600/small/bonk.jpg?1696527587';
  const lookup = failed => searchCoinGeckoCatalogue({ apiKey: 'fixture', query: 'bonk', page: 1, includeLogos: true,
    fetcher: async url => {
      const endpoint = new URL(url);
      if (endpoint.pathname.endsWith('/list')) return Response.json(items);
      assert.deepEqual(new Set(endpoint.searchParams.get('ids').split(',')), new Set(['bonk', 'lookalike']));
      if (failed) return new Response(null, { status: 429 });
      return Response.json([
        { id: 'bonk', image: logoUrl },
        { id: 'lookalike', image: 'https://elsewhere.example/coins/images/28600/small/bonk.jpg' },
      ]);
    },
  });
  const page = await lookup(false);
  assert.deepEqual(page.items.map(token => [token.id, token.logoUrl, token.paymentMethod]),
    [['bonk', logoUrl, null], ['lookalike', undefined, null]]);
  assert.equal((await lookup(true)).total, 2);
});
