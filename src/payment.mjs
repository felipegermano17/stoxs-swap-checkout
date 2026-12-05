import BN from 'bn.js';
import {
  CurveCalculator, DEVNET_PROGRAM_ID, getPdaPoolAuthority, makeSwapCpmmBaseOutInstruction, Raydium,
} from '@raydium-io/raydium-sdk-v2';
import {
  ACCOUNT_SIZE, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction,
  createInitializeAccount3Instruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync,
  NATIVE_MINT, TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from '@solana/web3.js';
import { getMarketDecision, solMint } from './market.mjs';
import { applyReferenceLimit } from './reference-limit.mjs';
import { readTokenReference } from './token-reference.mjs';

const devnetGenesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const cpmmProgram = DEVNET_PROGRAM_ID.CREATE_CPMM_POOL_PROGRAM;
const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const u64Max = (1n << 64n) - 1n;

export function quoteExactPayment(pool, usdcMint, paymentUnits) {
  const quote = quoteExactTokenSwap(pool, NATIVE_MINT, usdcMint, paymentUnits);
  return { quotedLamports: quote.quotedUnits, maximumLamports: quote.maximumUnits, solIsMintA: quote.inputIsMintA };
}

export function quoteExactTokenSwap(pool, paymentMint, usdcMint, paymentUnits) {
  const inputIsMintA = pool.mintA.equals(paymentMint);
  const [inputMint, outputMint] = inputIsMintA ? [pool.mintA, pool.mintB] : [pool.mintB, pool.mintA];
  if (!pool.programId.equals(cpmmProgram) || !inputMint.equals(paymentMint) || !outputMint.equals(usdcMint) ||
      !pool.mintProgramA.equals(TOKEN_PROGRAM_ID) || !pool.mintProgramB.equals(TOKEN_PROGRAM_ID) ||
      pool.enableCreatorFee || !pool.configInfo || (pool.status & 4) !== 0 ||
      pool.openTime.gt(new BN(Math.floor(Date.now() / 1000)))) {
    throw new Error('pool_not_qualified');
  }

  const [inputReserve, outputReserve] = inputIsMintA
    ? [pool.baseReserve, pool.quoteReserve]
    : [pool.quoteReserve, pool.baseReserve];
  if (paymentUnits <= 0n || paymentUnits > u64Max || inputReserve.lten(0) ||
      outputReserve.lte(new BN(paymentUnits.toString()))) {
    throw new Error('pool_insufficient_liquidity');
  }

  const { tradeFeeRate, protocolFeeRate, fundFeeRate } = pool.configInfo;
  const desired = new BN(paymentUnits.toString());
  const { inputAmount } = CurveCalculator.swapBaseOutput(
    desired, inputReserve, outputReserve, tradeFeeRate, new BN(0), protocolFeeRate, fundFeeRate, true,
  );
  if (inputAmount.mul(outputReserve).muln(100).gt(desired.mul(inputReserve).muln(105))) {
    throw new Error('pool_price_impact_over_limit');
  }
  const quotedUnits = BigInt(inputAmount.toString());
  const maximumUnits = (quotedUnits * 101n + 99n) / 100n;
  if (quotedUnits <= 0n || maximumUnits > u64Max) throw Error('amount_over_limit');
  return { quotedUnits, maximumUnits, inputIsMintA };
}

export function composePayment({ order, poolId, pool, quote, lifetime, rent, wrappedSolSigner }) {
  const { buyer, usdcMint, destination, paymentUnits, memo, reference } = order;
  if (Date.now() >= order.expiresAtMs) throw new Error('order_expired');

  const buyerUsdc = getAssociatedTokenAddressSync(usdcMint, buyer);
  if (buyerUsdc.equals(destination)) throw new Error('invalid_payment_destination');
  const wrapAccount = wrappedSolSigner.publicKey;
  const fundedLamports = quote.maximumLamports + BigInt(rent);
  if (fundedLamports > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('amount_over_limit');
  const [inputVault, outputVault] = quote.solIsMintA ? [pool.vaultA, pool.vaultB] : [pool.vaultB, pool.vaultA];

  const swap = makeSwapCpmmBaseOutInstruction(
    cpmmProgram, buyer, getPdaPoolAuthority(cpmmProgram).publicKey, pool.configId, poolId, wrapAccount, buyerUsdc,
    inputVault, outputVault, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, NATIVE_MINT, usdcMint, pool.observationId,
    new BN(quote.maximumLamports.toString()), new BN(paymentUnits.toString()),
  );
  const payment = createTransferCheckedInstruction(buyerUsdc, usdcMint, destination, buyer, paymentUnits, 6);
  payment.keys.push({ pubkey: reference, isSigner: false, isWritable: false });

  const transaction = new Transaction({ feePayer: buyer, ...lifetime }).add(
    SystemProgram.createAccount({
      fromPubkey: buyer, newAccountPubkey: wrapAccount, lamports: Number(fundedLamports),
      space: ACCOUNT_SIZE, programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeAccount3Instruction(wrapAccount, NATIVE_MINT, buyer),
    createAssociatedTokenAccountIdempotentInstruction(buyer, buyerUsdc, buyer, usdcMint),
    swap,
    new TransactionInstruction({ programId: memoProgram, keys: [], data: Buffer.from(memo) }),
    payment,
    createCloseAccountInstruction(wrapAccount, buyer, buyer),
  );
  transaction.partialSign(wrappedSolSigner);
  return transaction;
}

export async function inspectPaymentQuote({ connection, poolId, usdcMint, paymentUnits, apiKey }) {
  const market = await getMarketDecision({ mint: solMint, apiKey });
  if (market.status !== 'eligible') throw new Error(market.reason);
  if (await connection.getGenesisHash() !== devnetGenesis) throw new Error('wrong_execution_network');
  const raydium = await Raydium.load({ connection, cluster: 'devnet', disableLoadToken: true });
  const pool = await raydium.cpmm.getRpcPoolInfo(poolId.toBase58(), true);
  const quote = quoteExactPayment(pool, usdcMint, paymentUnits);
  return { pool, quote: applyReferenceLimit(quote, paymentUnits, market.evidence.usdcPerSol), market: market.evidence };
}

export async function inspectTokenPaymentQuote({ connection, asset, usdcMint, paymentUnits, apiKey }) {
  if (await connection.getGenesisHash() !== devnetGenesis) throw Error('wrong_execution_network');
  const paymentMint = new PublicKey(asset.mint);
  const poolId = new PublicKey(asset.pool);
  const raydium = await Raydium.load({ connection, cluster: 'devnet', disableLoadToken: true });
  const [pool, market] = await Promise.all([
    raydium.cpmm.getRpcPoolInfo(poolId.toBase58(), true),
    readTokenReference({ asset, usdcUnits: paymentUnits, apiKey }),
  ]);
  const quote = quoteExactTokenSwap(pool, paymentMint, usdcMint, paymentUnits);
  if (quote.quotedUnits > market.referenceMaximumUnits) throw Error('pool_price_above_market_limit');
  quote.maximumUnits = quote.maximumUnits < market.referenceMaximumUnits ? quote.maximumUnits : market.referenceMaximumUnits;
  return { pool, poolId, paymentMint, quote, market };
}

export function composeTokenPayment({ order, pool, poolId, quote, paymentMint, lifetime }) {
  const { buyer, usdcMint, destination, paymentUnits, memo, reference } = order;
  if (Date.now() >= order.expiresAtMs) throw Error('order_expired');
  const buyerToken = getAssociatedTokenAddressSync(paymentMint, buyer);
  const buyerUsdc = getAssociatedTokenAddressSync(usdcMint, buyer);
  if (buyerUsdc.equals(destination)) throw Error('invalid_payment_destination');
  const [inputVault, outputVault] = quote.inputIsMintA ? [pool.vaultA, pool.vaultB] : [pool.vaultB, pool.vaultA];
  const swap = makeSwapCpmmBaseOutInstruction(
    cpmmProgram, buyer, getPdaPoolAuthority(cpmmProgram).publicKey, pool.configId, poolId, buyerToken, buyerUsdc,
    inputVault, outputVault, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, paymentMint, usdcMint, pool.observationId,
    new BN(quote.maximumUnits.toString()), new BN(paymentUnits.toString()),
  );
  const payment = createTransferCheckedInstruction(buyerUsdc, usdcMint, destination, buyer, paymentUnits, 6);
  payment.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
  return new Transaction({ feePayer: buyer, ...lifetime }).add(
    createAssociatedTokenAccountIdempotentInstruction(buyer, buyerUsdc, buyer, usdcMint),
    swap,
    new TransactionInstruction({ programId: memoProgram, keys: [], data: Buffer.from(memo) }),
    payment,
  );
}

export async function prepareTokenPayment({ connection, asset, order, apiKey, approvedMaximumUnits }) {
  if (order.cluster !== 'devnet' || !Number.isSafeInteger(order.expiresAtMs) || Date.now() >= order.expiresAtMs) {
    throw Error('invalid_test_order');
  }
  const context = await inspectTokenPaymentQuote({
    connection, asset, usdcMint: order.usdcMint, paymentUnits: order.paymentUnits, apiKey,
  });
  const { quote } = context;
  if (quote.quotedUnits > approvedMaximumUnits) throw Error('approved_maximum_exceeded');
  if (quote.maximumUnits > approvedMaximumUnits) quote.maximumUnits = approvedMaximumUnits;
  const lifetime = await connection.getLatestBlockhash('confirmed');
  const transaction = composeTokenPayment({ ...context, order, lifetime });
  await simulatePayment(connection, transaction, order);
  return transaction;
}

async function simulatePayment(connection, transaction, order) {
  const result = await connection.simulateTransaction(new VersionedTransaction(transaction.compileMessage()), {
    commitment: 'confirmed', sigVerify: false, replaceRecentBlockhash: false,
  });
  if (result.value.err) throw Error('payment_simulation_failed');
  if (Date.now() >= order.expiresAtMs) throw Error('order_expired');
}

// The trusted STOXS checkout adapter supplies the canonical order. This builder never broadcasts.
export async function preparePayment({ connection, poolId, order, apiKey, approvedMaximumLamports }) {
  if (order.cluster !== 'devnet' || !Number.isSafeInteger(order.expiresAtMs) || Date.now() >= order.expiresAtMs) {
    throw new Error('invalid_test_order');
  }
  const { pool, quote: current } = await inspectPaymentQuote({ connection, poolId, usdcMint: order.usdcMint, paymentUnits: order.paymentUnits, apiKey });
  if (current.quotedLamports > approvedMaximumLamports) throw new Error('approved_maximum_exceeded');
  const quote = { ...current, maximumLamports: current.maximumLamports < approvedMaximumLamports ? current.maximumLamports : approvedMaximumLamports };

  const [lifetime, rent] = await Promise.all([
    connection.getLatestBlockhash('confirmed'),
    connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE, 'confirmed'),
  ]);
  const wrappedSolSigner = Keypair.generate();
  const transaction = composePayment({ order, poolId, pool, quote, lifetime, rent, wrappedSolSigner });
  await simulatePayment(connection, transaction, order);
  return { quote, transaction, lifetime, expiresAtMs: order.expiresAtMs };
}
