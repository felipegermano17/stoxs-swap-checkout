import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getMarketDecision, solMint } from '../src/market.mjs';

const poolId = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const pool = {
  id: `solana_${poolId}`,
  attributes: { base_token_price_quote_token: '125', reserve_in_usd: '10000', volume_usd: { h24: '2500' } },
  relationships: {
    base_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } },
    quote_token: { data: { id: 'solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' } },
  },
};

test('identified SOL/USDC market meets the eligibility floor', async () => {
  const decision = await getMarketDecision({
    mint: solMint,
    apiKey: 'test-value',
    fetcher(url, options) {
      assert.equal(url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/${poolId}`);
      assert.equal(options.headers['x-cg-pro-api-key'], 'test-value');
      assert.equal(options.redirect, 'error');
      return Response.json({ data: pool });
    },
  });
  assert.equal(decision.status, 'eligible');
  assert.equal(decision.evidence.network, 'solana-mainnet');
  assert.equal(decision.evidence.attribution, 'Data by Coingecko API');
  assert.equal(decision.evidence.liquidityUsd, 10_000);
  assert.equal(decision.evidence.volume24hUsd, 2500);
  assert.equal(decision.evidence.usdcPerSol, '125');
  assert.match(decision.evidence.observedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('liquidity below the threshold and absence of trading close the SOL option', async () => {
  for (const [reserve, volume, reason] of [
    ['9999.99', '2500', 'market_liquidity_below_threshold'],
    ['10000', '0', 'market_no_volume_24h'],
  ]) {
    const attributes = { reserve_in_usd: reserve, volume_usd: { h24: volume } };
    const decision = await getMarketDecision({
      mint: solMint,
      apiKey: 'test-value',
      fetcher: () => Response.json({ data: { ...pool, attributes } }),
    });
    assert.equal(decision.status, 'ineligible');
    assert.equal(decision.reason, reason);
  }
});

test('missing data, mismatched mint and upstream outage each close the SOL option', async () => {
  const mismatch = structuredClone(pool);
  mismatch.relationships.quote_token.data.id = `solana_${solMint}`;
  for (const [response, expected] of [
    [new Response(null, { status: 404 }), { status: 'ineligible', reason: 'market_pool_missing' }],
    [new Response(null, { status: 429 }), { status: 'unavailable', reason: 'market_source_unavailable' }],
    [Response.json({ data: mismatch }), { status: 'unavailable', reason: 'market_data_invalid' }],
  ]) {
    assert.deepEqual(await getMarketDecision({
      mint: solMint,
      apiKey: 'test-value',
      fetcher: () => response,
    }), expected);
  }
});

test('unconfigured provider and unsupported asset require no network call', async () => {
  let calls = 0;
  const fetcher = () => { calls += 1; };
  assert.deepEqual(await getMarketDecision({ mint: solMint, fetcher }), {
    status: 'unavailable', reason: 'market_source_unconfigured',
  });
  assert.deepEqual(await getMarketDecision({ mint: 'unrecognized', fetcher }), {
    status: 'ineligible', reason: 'asset_not_supported',
  });
  assert.equal(calls, 0);
});
