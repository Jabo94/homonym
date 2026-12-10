# Homonym

Homonym is a research desk for the Solana long tail. Paste a mint address or a ticker. It reads that mint account on Solana and places it next to the CoinGecko records that use the same symbol: the onchain token, the listed coin's Solana address, other listed assets, and other Solana mints from pool search.

It is for researchers, community mods, and writers who need to tell two mints with one ticker apart before they cite either one.

Homonym reports identifiers, authorities, and where a symbol shows up. It is not investment advice. It does not predict prices or say what to buy, sell, or hold.

**Track:** Analytics, Data and Media. Hackathon: [Long Tail](https://superteam.fun/earn/hackathon/long-tail) (CoinGecko API × Superteam, build window 1–15 Dec 2026).

## Run

Node.js 22 or newer.

```bash
cp env.example .env
# Put your key in .env. Do not commit .env.
npm install
npm start
```

Open http://127.0.0.1:8787

Try the BONK mint, wrapped SOL, or the ticker `TRUMP`. A check is one request:

```bash
curl -s -X POST http://127.0.0.1:8787/api/investigate \
  -H 'content-type: application/json' \
  -d '{"query":"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"}'
```

`npm test` runs the parser tests, a mocked CoinGecko check, and a live mainnet read of the BONK mint.

## How CoinGecko API is used

The key stays on the server. The browser calls `/api/investigate` only. Every CoinGecko block on the page is labeled **Data by CoinGecko API**.

| What you see | Endpoint | Plan |
| --- | --- | --- |
| Name, symbol, `price_usd`, volume, fdv, market cap, top pools | `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Demo and paid |
| Description, links, `gt_score`, holder count, `mint_authority`, `freeze_authority`, `coingecko_coin_id` | `GET /onchain/networks/solana/tokens/{address}/info` | Demo and paid |
| Whether the listed coin's Solana address is this mint | `GET /coins/{id}` (`platforms.solana`) | Demo, paid, and keyless |
| Other listed assets with the same symbol | `GET /search?query=` | Demo, paid, and keyless |
| Other Solana mints in a pool search for that symbol | `GET /onchain/search/pools?query=&network=solana&include=base_token,dex` | Demo and paid. First page only (up to 20 pools). |

`gt_score`, `is_honeypot`, and holder figures are CoinGecko's fields, printed as returned. Homonym does not turn them into a rating.

### Which key

Set `COINGECKO_API_KEY`. Set `COINGECKO_API_PLAN` to match it:

- `demo` — free Demo key. Host `https://api.coingecko.com/api/v3`, header `x-cg-demo-api-key`. This is enough for every endpoint above. Confirmed against the [Demo onchain docs](https://docs.coingecko.com/demo/reference/token-info-contract-address) and the [pricing table](https://www.coingecko.com/en/api/pricing): token price, token metadata (including holders and authorities), and pool search are on Demo. `/onchain/pools/megafilter` and top-holders history are not, and this app does not call them.
- `pro` — Analyst, Basic, or other paid key, including the hackathon Analyst key. Host `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`.

If `COINGECKO_API_PLAN` is empty, Homonym tries the pro host and, only on HTTP 401, retries that call once on the demo host.

A keyless call to `/onchain` returns 401. Checked on 2026-12-10 against `GET /onchain/networks/solana/tokens/So11111111111111111111111111111111111111112`. The app does not fall back to keyless onchain data or to GeckoTerminal. With no key, a mint check still reads Solana and the CoinGecko sections show the error. A ticker check returns that error and no rows.

## How Solana is used

For a mint address, the server calls mainnet `getAccountInfo` (`SOLANA_RPC_URL`, default `https://api.mainnet-beta.solana.com`) and parses the mint account locally:

- mint authority (`COption` at byte 0; empty means no authority)
- supply (`u64` at byte 36) and decimals (byte 44)
- freeze authority (`COption` at byte 46)

The sourced brief prints those values next to CoinGecko's `mint_authority`, `freeze_authority`, decimals, and `normalized_total_supply`. An account owned by something other than the SPL Token program or Token-2022 is reported as not a mint, and CoinGecko is not called.

No wallet, payment, or custom program is required for this check.

## Environment

See `env.example`. Real keys belong in `.env`, which is gitignored.
