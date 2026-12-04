import { Connection, PublicKey } from '@solana/web3.js';
import { Raydium } from '@raydium-io/raydium-sdk-v2';
import { quoteExactPayment } from '../src/payment.mjs';

const connection = new Connection('https://api.devnet.solana.com', 'finalized');
const raydium = await Raydium.load({ connection, cluster: 'devnet', disableLoadToken: true });
const poolId = new PublicKey('DaVHyC1ax3GLy5WsFxjEYmfEpa7RjmknhSbAhR6PMeQH');
const usdcMint = new PublicKey('2Lq8SD5x42N3QuKfVY3WBH8nEkaSEh4yCuwQhMzvpkh2');
const pool = await raydium.cpmm.getRpcPoolInfo(poolId.toBase58(), true);
const quote = quoteExactPayment(pool, usdcMint, 100_000_000n);
console.log(JSON.stringify({
  cluster: 'devnet', pool: poolId.toBase58(), outputUsdc: '100',
  quotedLamports: quote.quotedLamports.toString(), maximumLamports: quote.maximumLamports.toString(),
}));
