# STOXS Swap Checkout

Pay for a STOXS purchase with SOL through the existing checkout. CoinGecko powers token discovery and determines the maximum acceptable swap price. Raydium executes the swap on Solana DevNet. The STOXS order receives the exact amount of test USDC and settles through the existing purchase flow.

This is the public Long Tail hackathon module. Work on it began December 4, 2026. The STOXS purchase screen and sale already existed.

## Buyer journey

1. In the Test checkout, open the token selector and search by name, symbol, or exact Solana mint. The selector uses CoinGecko’s full active coin listing, including tokens from other networks.
2. Choose **SOL** to swap or **USDC** to pay directly. These two tokens have a DevNet payment route. Other results show their availability for discovery.
3. Enter the purchase amount in USDC. The SOL payment view shows the CoinGecko equivalent and the most the swap can debit. Review the DevNet network and sign with a DevNet wallet.
4. Solana settles the swap and exact USDC transfer in one transaction. STOXS credits the purchase after observing the finalized payment.

The temporary Test variant hides Pix and automatically admits eligible authenticated buyers during the hackathon. Explicit revocations and blocked accounts retain their purchase restrictions. Temporary admission creates no durable approval. The variant is designed to stop issuing new SOL quotes and temporary admissions at **00:00 UTC on December 16, 2026**. Deployment and restoration are handled in the private application.

![The new searchable token selector on the STOXS purchase form, rendered locally with example data](docs/token-picker-demo.png)

## CoinGecko catalogue and price check

The server fetches [Coins List](https://docs.coingecko.com/reference/coins-list) with `include_platform=true`, caches the result in memory for five minutes, and serves pages of 24. The canonical CoinGecko IDs `solana` and `usd-coin` identify the payment routes. Ticker collisions and arbitrary addresses cannot enable payments.

[Pool by Address](https://docs.coingecko.com/reference/pool-address) provides the reference price in USDC per SOL. The module verifies the known Solana Mainnet pool and the two mint addresses, then requires at least USD 10,000 in liquidity and positive 24-hour volume. A missing or invalid quote closes the SOL route. Only the server reads the API key. [Data by Coingecko API](https://www.coingecko.com/en/api).

Conversion uses integer arithmetic in six-decimal USDC and rounds the result to a whole lamport. For an illustrative 100 USDC order at 125 USDC per SOL, the equivalent is 0.8 SOL and the CoinGecko ceiling is 0.808 SOL. The permitted input is the smaller of the CoinGecko equivalent plus 1% and the exact-output DevNet quote plus 1% execution allowance.

The quote is refused if the DevNet input itself exceeds the CoinGecko ceiling. The wallet request fetches both sources again and can lower the original signed cap. An expired request needs a new quote. The DevNet pool was seeded for the demonstration and can have an exchange ratio materially different from the Mainnet reference.

## Solana transaction and costs

The builder checks the DevNet genesis hash, Raydium program, the pool mints, the liquidity, and the price-impact bound. It uses a single transaction to:

1. Open a temporary wrapped SOL account and ensure the buyer’s test USDC token account exists.
2. Swap exactly the amount of USDC required by the order under the capped SOL input.
3. Pay the original destination with the order’s memo and unique reference.
4. Close the temporary wrapped SOL account, returning unused funds and its rent.

The builder partially signs for the temporary account, simulates the transaction and returns it through Solana Pay. The buyer signs and submits it. The cap covers swap input and the pool fee included in the quote. Network fees and rent for a newly created USDC token account are separate. The flow uses test assets.

## Previous live DevNet proof

In the first Test release, a QA buyer selected SOL on the purchase screen. The transaction paid 100 test USDC after the swap, and the order showed 95 STOXS after reload. The receipts and screenshots below are from that release, before the searchable catalogue and CoinGecko price ceiling introduced here. [STOXS Test](https://test.stoxs.club/market), [swap and payment](https://explorer.solana.com/tx/1qTecF8mX4Ba7uDrpeTJF1cKAL2JF5tp2SJnT6nxQkwiVPc1ep4sqn1hazSjMkhBZdk8NaP4nqMG841ZifwF3Yk?cluster=devnet), [STOXS credit](https://explorer.solana.com/tx/3EC2trVekZSVPuwE7rjkAykLfECY2ewxiQJH86Jpm2vvCWHZ9TW4kgmMNziUHarpggTwocgWsb7V1rGj3p2fdjts?cluster=devnet).

![SOL selected in the first version of the Test checkout](docs/sol-payment-selector.png)

![Completed Test order with 95 STOXS credited and 100 test USDC paid](docs/sol-order-confirmed.png)

## Run the public module

Use Node 24. Copy `.env.example` to `.env` and set your own CoinGecko Pro or Analyst key for authenticated checks.

```sh
npm ci --ignore-scripts
npm test
npm run pool:check
node --env-file=.env scripts/check-market.mjs
node --env-file=.env scripts/search-catalogue.mjs "solana" 1
```

The tests use controlled market and transaction fixtures. The pool command reads public DevNet accounts. A live purchase uses the Test application, an authenticated order and a DevNet wallet.
