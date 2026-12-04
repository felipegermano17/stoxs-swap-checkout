# STOXS Swap Checkout

STOXS Swap Checkout adds SOL as a payment option to the existing STOXS purchase screen. The order specifies an exact amount of USDC. The test transaction swaps SOL for that amount, pays the original order, and returns unused SOL to the buyer in the same Solana transaction.

This repository contains the Long Tail module developed from December 4, 2026. The STOXS purchase screen and the underlying sale already existed. The module runs on Node 24 and the payment builder targets Solana DevNet.

## How CoinGecko API is used

The server checks a reference SOL/USDC pool by mint. The SOL quote requires enough liquidity and trades in the last 24 hours. If the reference market fails those checks, the checkout shows the reason and withholds the wallet link. A valid quote shows the CoinGecko source, observation time, and maximum SOL input.

The quote uses DevNet reserves. The reference market comes from Solana mainnet. [Data by Coingecko API](https://www.coingecko.com/en/api).

## How Solana is used

The Raydium CPMM quote uses the verified DevNet pool and the original order's USDC mint. One transaction wraps SOL temporarily, requests the exact USDC output under a maximum input, pays the original destination with the original memo and reference, and closes the temporary wrapped SOL account. The builder simulates the transaction before returning it for the buyer's signature. The STOXS order settles after observing the finalized payment.

## DevNet proof

A QA buyer chose SOL in the live STOXS Test checkout and signed the Solana Pay transaction. It swapped SOL and paid the original order for 100 test USDC. The checkout showed the completed purchase after reload, and the DevNet ledger confirmed a credit of 95 STOXS. [STOXS Test](https://test.stoxs.club/market), [swap and payment](https://explorer.solana.com/tx/1qTecF8mX4Ba7uDrpeTJF1cKAL2JF5tp2SJnT6nxQkwiVPc1ep4sqn1hazSjMkhBZdk8NaP4nqMG841ZifwF3Yk?cluster=devnet), [STOXS credit](https://explorer.solana.com/tx/3EC2trVekZSVPuwE7rjkAykLfECY2ewxiQJH86Jpm2vvCWHZ9TW4kgmMNziUHarpggTwocgWsb7V1rGj3p2fdjts?cluster=devnet).

![SOL selected on the STOXS purchase screen](docs/sol-payment-selector.png)

![Completed Test order showing 95 STOXS received and 100 test USDC settled](docs/sol-order-confirmed.png)

## Reproduce the module

```sh
npm ci --ignore-scripts
npm test
npm run pool:check
node --env-file=.env scripts/check-market.mjs
```

Copy `.env.example` to `.env` and add your CoinGecko Pro or Analyst API key to run the official market check. The pool check is read-only and uses the public DevNet RPC. The transaction tests use controlled fixtures. A live STOXS purchase uses an authorized Test order and a Test wallet.
