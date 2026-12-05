# STOXS Swap Checkout

Pay for a STOXS purchase with USDC, SOL, or a supported SPL token through the existing checkout. CoinGecko powers token discovery and determines the maximum acceptable swap price. Raydium executes the swap on Solana DevNet. The STOXS order receives the exact amount of test USDC and settles through the existing purchase flow.

[Open the STOXS Test checkout](https://test.stoxs.club/market)

## Buyer journey

1. Open the token selector and search by name or symbol. The dedicated SPL payment routes also support exact DevNet mint searches.
2. Choose **USDC** to pay directly, **SOL** to swap, or a supported DevNet SPL token.
3. Enter the purchase amount in USDC. The swap payment view shows the CoinGecko equivalent and the most the swap can debit. Review the DevNet network and sign with a DevNet wallet.
4. Solana settles the swap and exact USDC transfer in one transaction. STOXS credits the purchase after observing the finalized payment.

## CoinGecko catalogue and price check

The server fetches [Coins List](https://docs.coingecko.com/reference/coins-list) with `include_platform=true`, caches the result in memory for five minutes, and serves search results in pages of 24. The selector intersects the CoinGecko catalogue with the [qualified DevNet payment routes](src/checkout-assets.json). The SPL routes are USDT, PYUSD, JUP, JTO, RAY, mSOL, USDS, LINK, WBTC, WETH, ORCA, KMNO, PYTH, HNT. Each route uses a dedicated DevNet demo mint and funded pool. The canonical CoinGecko IDs `solana` and `usd-coin` identify the payment routes. Ticker collisions and arbitrary addresses cannot enable payments. Catalogue logos use the [Coins List with Market Data](https://docs.coingecko.com/reference/coins-markets) endpoint, matched by CoinGecko ID. SOL and USDC use bundled artwork. The picker displays the token symbol as a fallback.

[Pool by Address](https://docs.coingecko.com/reference/pool-address) provides the reference price in USDC per SOL. The module verifies the known Solana Mainnet pool and the two mint addresses, then requires at least USD 10,000 in liquidity and positive 24-hour volume. A missing or invalid quote blocks the corresponding swap. Only the server reads the API key. [Data by Coingecko API](https://www.coingecko.com/en/api).

The SPL routes use [Coin Price by IDs](https://docs.coingecko.com/reference/simple-price) for both the reference asset and USDC. The server requires recent prices and positive trading volume. It divides their USD prices and applies the input cap in the selected mint?s native units.

The SOL conversion uses integer arithmetic in six-decimal USDC and rounds the result to a whole lamport. For an illustrative 100 USDC order at 125 USDC per SOL, the equivalent is 0.8 SOL and the CoinGecko ceiling is 0.808 SOL. The permitted input is the smaller of the CoinGecko equivalent plus 1% and the exact-output DevNet quote plus 1% execution allowance.

The quote is refused if the DevNet input itself exceeds the CoinGecko ceiling. The wallet request fetches both sources again and can lower the original signed cap. An expired request needs a new quote. The DevNet pool was seeded for the demonstration and can have an exchange ratio materially different from the Mainnet reference.

## Solana transaction and costs

The builder checks the DevNet genesis hash, Raydium program, the pool mints, the liquidity, and the price-impact bound. It uses a single transaction to:

1. Open a temporary wrapped SOL account and ensure the buyer’s test USDC token account exists.
2. Swap exactly the amount of USDC required by the order under the capped SOL input.
3. Pay the original destination with the order’s memo and unique reference.
4. Close the temporary wrapped SOL account, returning unused funds and its rent.

For SPL inputs, the builder takes tokens from the buyer?s associated token account and delivers the exact USDC output and payment in the same transaction. The builder partially signs the temporary account for SOL, simulates the transaction and returns it through Solana Pay. The buyer signs and submits it. The cap covers swap input and the pool fee included in the quote. Network fees and rent for a newly created USDC token account are separate. The flow uses test assets.

## Live DevNet proof

A QA buyer searched the CoinGecko catalogue on the Test checkout, chose SOL and signed the swap. The finalized transaction paid 100 test USDC into the order. STOXS credited 95 STOXS, which remained visible after reloading the purchase page. [Swap and payment](https://explorer.solana.com/tx/R5y6Uj28mLUd12b7W61Ywu3vvu58E7RfLQkLjVK7zL8FUXxULibwv79GNuSvXbDnMhcEKyHYXLtknXSvJpXhDvQ?cluster=devnet) ? [STOXS credit](https://explorer.solana.com/tx/wSjc19ZoackarnKCk5gF69JNnNgz5eZNS7opj4XeaZ9KXattEqYtTjCg3JJWbeExYYb8SqYLxA1AbkhHVjAtuNr?cluster=devnet).

![Test order after reload, showing 100 test USDC received and 95 STOXS credited](docs/sol-order-confirmed.png)

The live checkout also simulated all 14 SPL routes against the same 100 USDC order. A USDT payment then delivered 100 test USDC and credited 95 STOXS, verified after reload. [USDT swap and payment](https://explorer.solana.com/tx/iRBoN1SCZzeNsnxvXwXv67dA6noHAp64DdKmbPVZiwhUrztB3LXxh4f2xKRnc42TqnQhTGV7kgQKpH6WV8wwXPZ?cluster=devnet) ? [STOXS credit](https://explorer.solana.com/tx/3Jq9nbFPVXCFisTM19fYdhaMSdZMjSYeiau9L7WcivscjgDG92eo5Ddmk86X6iU4iZvcbq6JT1Jc7y6j21kPUWcE?cluster=devnet).
