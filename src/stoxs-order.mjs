import { parseURL } from '@solana/pay';
import { decodeTransferCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PublicKey, Transaction } from '@solana/web3.js';

const testOrigin = 'https://test.stoxs.club';
const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

// The envelope is the response from the authenticated STOXS Test order's Solana Pay endpoint.
export async function readTestOrder({ envelope, buyer, usdcMint, fetcher = fetch }) {
  const { url, cluster, amountMinorUnits, expiresAtUnix } = envelope;
  const now = Math.floor(Date.now() / 1000);
  if (cluster !== 'devnet' || typeof url !== 'string' || url.length > 2200 ||
      typeof amountMinorUnits !== 'string' || !/^[1-9]\d{0,19}$/.test(amountMinorUnits) ||
      !Number.isSafeInteger(expiresAtUnix) || expiresAtUnix <= now || expiresAtUnix > now + 180) {
    throw new Error('invalid_test_payment_request');
  }

  const { link } = parseURL(url);
  if (!link || link.origin !== testOrigin || link.username || link.password || link.search || link.hash ||
      !/^\/api\/solana-pay\/[\w.-]+$/.test(link.pathname)) {
    throw new Error('invalid_test_payment_origin');
  }

  const response = await fetcher(link, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: buyer.toBase58() }),
  });
  if (!response.ok) throw new Error('stoxs_payment_unavailable');
  const { transaction } = await response.json();
  if (typeof transaction !== 'string' || transaction.length > 1700) throw new Error('invalid_stoxs_payment_wire');

  const wire = Transaction.from(Buffer.from(transaction, 'base64'));
  const [memoInstruction, transferInstruction] = wire.instructions;
  if (!wire.feePayer?.equals(buyer) || wire.instructions.length !== 2 ||
      !memoInstruction.programId.equals(memoProgram) || memoInstruction.keys.length !== 0 ||
      transferInstruction.keys.length !== 5) {
    throw new Error('invalid_stoxs_payment_wire');
  }

  const transfer = decodeTransferCheckedInstruction(transferInstruction);
  const { source, mint, destination, owner } = transfer.keys;
  const reference = transferInstruction.keys[4];
  const memo = memoInstruction.data.toString('utf8');
  const hash = /^stoxs-sale-v1:([a-f0-9]{64})$/.exec(memo)?.[1];
  if (!hash || reference.isSigner || reference.isWritable ||
      !reference.pubkey.equals(new PublicKey(Buffer.from(hash, 'hex'))) ||
      !owner.pubkey.equals(buyer) || !mint.pubkey.equals(usdcMint) ||
      !source.pubkey.equals(getAssociatedTokenAddressSync(usdcMint, buyer)) ||
      transfer.data.decimals !== 6 || transfer.data.amount.toString() !== amountMinorUnits) {
    throw new Error('stoxs_payment_terms_changed');
  }

  return {
    cluster, buyer, usdcMint, destination: destination.pubkey, reference: reference.pubkey,
    paymentUnits: transfer.data.amount, memo, expiresAtMs: expiresAtUnix * 1000,
  };
}
