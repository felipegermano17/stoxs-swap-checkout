# STOXS Swap Checkout

STOXS Swap Checkout adds SOL as a payment option to the existing STOXS purchase screen. The order specifies an exact amount of USDC. The test transaction swaps SOL for that amount, pays the original order, and returns unused SOL to the buyer in the same Solana transaction.

This repository contains the Long Tail module developed from December 4, 2026. The STOXS purchase screen and the underlying sale already existed. The module runs on Node 24 and the payment builder targets Solana DevNet.

## How CoinGecko API is used

The server checks a reference SOL/USDC pool by mint, using liquidity and 24-hour volume to decide whether to offer the swap. A missing, invalid, or inactive market disables the SOL option. The checkout displays the COINGECKO source and the maximum buyer input before opening the wallet.

The quote uses DevNet reserves. The reference market comes from Solana mainnet. [Data by Coingecko API](https://www.coingecko.com/en/api).

## How Solana is used

The Raydium CPMM quote uses the verified DevNet pool and the original order's USDC mint. One transaction wraps SOL temporarily, requests the exact USDC output under a maximum input, pays the original destination with the original memo and reference, and closes the temporary wrapped SOL account. The builder simulates the transaction before returning it for the buyer's signature. The STOXS order settles after observing the finalized payment.

## Reproduce the module

```sh
npm ci --ignore-scripts
npm test
npm run pool:check
node --env-file=.env scripts/check-market.mjs
```

Copy `.env.example` to `.env` and add your CoinGecko Pro or Analyst API key to run the official market check. The pool check is read-only and uses the public DevNet RPC. The transaction tests use controlled fixtures. A live STOXS purchase uses an authorized Test order and a Test wallet.
