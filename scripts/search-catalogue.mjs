import { searchCoinGeckoCatalogue } from '../src/token-catalogue.mjs';

const [query = '', page = '1'] = process.argv.slice(2);
const result = await searchCoinGeckoCatalogue({
  apiKey: process.env.COINGECKO_PRO_API_KEY,
  query,
  page: Number(page),
});
console.log(JSON.stringify(result, null, 2));
