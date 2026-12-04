import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { getMarketDecision, solMint } from '../src/market.mjs';

const { values } = parseArgs({ options: { geckoterminal: { type: 'boolean' } } });
const provider = values.geckoterminal ? 'geckoterminal' : 'coingecko';
let apiKey = process.env.COINGECKO_PRO_API_KEY;
if (provider === 'coingecko' && process.env.COINGECKO_API_KEY_FILE) {
  apiKey = (await readFile(process.env.COINGECKO_API_KEY_FILE, 'utf8')).trim();
}

const decision = await getMarketDecision({ mint: solMint, provider, apiKey });
console.log(JSON.stringify(decision, null, 2));
process.exitCode = decision.status === 'eligible' ? 0 : 1;
