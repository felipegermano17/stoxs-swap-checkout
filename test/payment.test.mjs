import assert from 'node:assert/strict';
import { test } from 'node:test';
import BN from 'bn.js';
import { decodeTransferCheckedInstruction, getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Keypair, PublicKey, SystemInstruction } from '@solana/web3.js';
import { composePayment, composeTokenPayment, cpmmProgram, quoteExactPayment, quoteExactTokenSwap } from '../src/payment.mjs';

const key = () => Keypair.generate().publicKey;
const order = {
  cluster: 'devnet',
  buyer: key(),
  usdcMint: key(),
  destination: key(),
  reference: key(),
  paymentUnits: 100_000_000n,
  memo: 'devnet-order-test',
  expiresAtMs: Date.now() + 60_000,
};
const poolId = key();
const pool = {
  programId: cpmmProgram,
  configId: key(), vaultA: key(), vaultB: key(), observationId: key(),
  mintA: NATIVE_MINT, mintB: order.usdcMint, mintProgramA: TOKEN_PROGRAM_ID, mintProgramB: TOKEN_PROGRAM_ID,
  baseReserve: new BN('20000000000'), quoteReserve: new BN('5000000000'),
  status: 0, openTime: new BN(0), enableCreatorFee: false,
  configInfo: { tradeFeeRate: new BN(2500), protocolFeeRate: new BN(0), fundFeeRate: new BN(0) },
};

test('SDK quote refuses a wrong mint, disabled swaps and insufficient depth', () => {
  assert.throws(() => quoteExactPayment(pool, key(), order.paymentUnits), /pool_not_qualified/);
  assert.throws(() => quoteExactPayment({ ...pool, status: 4 }, order.usdcMint, order.paymentUnits), /pool_not_qualified/);
  assert.throws(() => quoteExactPayment(pool, order.usdcMint, 5_000_000_000n), /pool_insufficient_liquidity/);
  assert.throws(() => quoteExactPayment(pool, order.usdcMint, 1_000_000_000n), /pool_price_impact_over_limit/);
});

test('one transaction swaps for exact USDC, pays once and unwraps unused SOL for the buyer', () => {
  const quote = quoteExactPayment(pool, order.usdcMint, order.paymentUnits);
  assert.ok(quote.quotedLamports > 400_000_000n);
  assert.equal(quote.maximumLamports, (quote.quotedLamports * 101n + 99n) / 100n);

  const wrappedSolSigner = Keypair.generate();
  const lifetime = { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 };
  const rent = 2_039_280;
  const tx = composePayment({ order, poolId, pool, quote, lifetime, rent, wrappedSolSigner });
  assert.ok(tx.serialize({ requireAllSignatures: false }).length <= 1232);
  assert.equal(tx.lastValidBlockHeight, 100);
  assert.equal(tx.signatures[0].publicKey.toBase58(), order.buyer.toBase58());
  assert.equal(tx.signatures[0].signature, null);
  assert.ok(tx.signatures[1].signature);

  const [create, , , swap, memo, transfer, close] = tx.instructions;
  const decodedCreate = SystemInstruction.decodeCreateAccount(create);
  assert.equal(BigInt(decodedCreate.lamports), quote.maximumLamports + BigInt(rent));
  assert.equal(swap.programId.toBase58(), cpmmProgram.toBase58());
  assert.equal(swap.data.readBigUInt64LE(8), quote.maximumLamports);
  assert.equal(swap.data.readBigUInt64LE(16), order.paymentUnits);
  const source = getAssociatedTokenAddressSync(order.usdcMint, order.buyer);
  assert.ok(swap.keys[5].pubkey.equals(source));
  assert.equal(memo.data.toString(), order.memo);
  const decodedTransfer = decodeTransferCheckedInstruction(transfer);
  assert.equal(decodedTransfer.data.decimals, 6);
  assert.equal(decodedTransfer.data.amount, order.paymentUnits);
  assert.ok(decodedTransfer.keys.source.pubkey.equals(source));
  assert.ok(decodedTransfer.keys.destination.pubkey.equals(order.destination));
  assert.ok(transfer.keys[4].pubkey.equals(order.reference));
  assert.ok(close.keys[0].pubkey.equals(wrappedSolSigner.publicKey));
  assert.ok(close.keys[1].pubkey.equals(order.buyer));
});

test('expiry prevents a new signature request', () => {
  assert.throws(() => composePayment({ order: { ...order, expiresAtMs: 1 } }), /order_expired/);
});

test('a configured SPL mint is swapped atomically for the remaining order USDC', () => {
  const paymentMint = key();
  const tokenPool = { ...pool, mintA: paymentMint };
  const quote = quoteExactTokenSwap(tokenPool, paymentMint, order.usdcMint, order.paymentUnits);
  const lifetime = { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 };
  const transaction = composeTokenPayment({ order, pool: tokenPool, poolId, quote, paymentMint, lifetime });
  transaction.serialize({ requireAllSignatures: false });
  assert.equal(transaction.signatures.length, 1);
  const [, swap, memo, transfer] = transaction.instructions;
  assert.ok(swap.programId.equals(cpmmProgram));
  assert.ok(swap.keys[4].pubkey.equals(getAssociatedTokenAddressSync(paymentMint, order.buyer)));
  assert.equal(swap.data.readBigUInt64LE(8), quote.maximumUnits);
  assert.equal(swap.data.readBigUInt64LE(16), order.paymentUnits);
  assert.equal(memo.data.toString(), order.memo);
  const payment = decodeTransferCheckedInstruction(transfer);
  assert.equal(payment.data.amount, order.paymentUnits);
  assert.ok(payment.keys.destination.pubkey.equals(order.destination));
  assert.ok(transfer.keys[4].pubkey.equals(order.reference));
});
