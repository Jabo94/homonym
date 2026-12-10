import assert from "node:assert/strict";
import test from "node:test";
import { decodeBase58, encodeBase58, isPubkey } from "../src/base58.ts";
import { resetPlanCache } from "../src/coingecko.ts";
import { compareAuthorities, investigate } from "../src/investigate.ts";
import { parseMintAccount, TOKEN_PROGRAM } from "../src/solana.ts";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const BONK_HEX =
  "0000000079595167da480c5ae1344501d211b7736340e3fbdf00ecde63b64dc88acc2f1c2b096fb5ccd61d7a0501000000000000000000000000000000000000000000000000000000000000000000000000";
const LOOKALIKE = "LookalikeMint111111111111111111111111111";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function rpcResponse(base64: string): Response {
  return jsonResponse(200, {
    result: {
      context: { slot: 123 },
      value: {
        owner: TOKEN_PROGRAM,
        data: [base64, "base64"],
      },
    },
  });
}

test("base58 round-trips a Solana mint address", () => {
  const decoded = decodeBase58(BONK);
  assert.ok(decoded);
  assert.equal(decoded.length, 32);
  assert.equal(encodeBase58(decoded), BONK);
  assert.equal(isPubkey(BONK), true);
  assert.equal(isPubkey("not-a-mint"), false);
  assert.equal(isPubkey("TRUMP"), false);
});

test("parses the BONK mint account captured from mainnet", () => {
  const data = Buffer.from(BONK_HEX, "hex");
  assert.equal(data.length, 82);
  assert.equal(data.readUInt32LE(0), 0);
  assert.equal(data[44], 5);
  assert.equal(data[45], 1);
  assert.equal(data.readUInt32LE(46), 0);
  const mint = parseMintAccount(data);
  assert.ok(mint);
  assert.equal(mint.decimals, 5);
  assert.equal(mint.isInitialized, true);
  assert.equal(mint.mintAuthority, null);
  assert.equal(mint.freezeAuthority, null);
  assert.equal(mint.supplyRaw, data.readBigUInt64LE(36).toString());
  assert.equal(compareAuthorities(null, "no", "mint authority")?.includes("empty-authority"), true);
});

test("a missing key reads Solana and does not call CoinGecko", async () => {
  const hosts: string[] = [];
  const report = await investigate(BONK, {
    rpcUrl: "https://api.mainnet-beta.solana.com",
    fetch: async (input) => {
      const url = String(input);
      hosts.push(new URL(url).host);
      assert.equal(url.includes("secret"), false);
      return rpcResponse(Buffer.from(BONK_HEX, "hex").toString("base64"));
    },
    now: () => new Date("2026-12-10T12:00:00.000Z"),
  });
  assert.deepEqual(hosts, ["api.mainnet-beta.solana.com"]);
  assert.equal(report.httpStatus, 200);
  assert.equal(report.code, "partial");
  assert.equal(report.solana?.mint?.decimals, 5);
  assert.equal(report.coingecko?.token, null);
  assert.match(report.coingecko?.error || "", /COINGECKO_API_KEY/);
  assert.equal(report.attribution, "Data by CoinGecko API");
});

test("a ticker without a key is an error and has no invented rows", async () => {
  const report = await investigate("TRUMP", {
    rpcUrl: "https://api.mainnet-beta.solana.com",
    fetch: async () => {
      throw new Error("CoinGecko must not be called without a key");
    },
  });
  assert.equal(report.httpStatus, 503);
  assert.equal(report.code, "missing_api_key");
  assert.equal(report.ticker, undefined);
  assert.match(report.error || "", /COINGECKO_API_KEY/);
});

test("keyed mint check cites the listing match and the other mint", async () => {
  resetPlanCache();
  const data = Buffer.from(BONK_HEX, "hex");
  const supplyUi = parseMintAccount(data)?.supplyUi;
  assert.ok(supplyUi);
  const seen: Array<{ url: string; demo: string | null }> = [];
  const report = await investigate(BONK, {
    apiKey: "test-key",
    plan: "demo",
    rpcUrl: "https://api.mainnet-beta.solana.com",
    fetch: async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seen.push({ url, demo: headers.get("x-cg-demo-api-key") });
      assert.equal(url.includes("test-key"), false);
      if (url.includes("solana.com")) return rpcResponse(data.toString("base64"));
      if (url.includes("/info")) {
        return jsonResponse(200, {
          data: {
            attributes: {
              name: "Bonk",
              symbol: "BONK",
              coingecko_coin_id: "bonk",
              mint_authority: "no",
              freeze_authority: "no",
              gt_score: 40.2,
              description: "A dog coin",
              holders: { count: 12, distribution_percentage: { top_10: "10" }, last_updated: "2026-01-01T00:00:00Z" },
              websites: [],
              categories: [],
            },
          },
        });
      }
      if (url.includes("/tokens/")) {
        return jsonResponse(200, {
          data: {
            attributes: {
              name: "Bonk",
              symbol: "BONK",
              decimals: 5,
              coingecko_coin_id: "bonk",
              price_usd: "0.000012",
              normalized_total_supply: supplyUi,
              volume_usd: { h24: "100" },
            },
          },
          included: [],
        });
      }
      if (url.includes("/coins/bonk")) {
        return jsonResponse(200, { id: "bonk", platforms: { solana: BONK } });
      }
      if (url.includes("/search?")) {
        return jsonResponse(200, {
          coins: [
            { id: "bonk", name: "Bonk", symbol: "BONK", market_cap_rank: 159 },
            { id: "other-bonk", name: "Other Bonk", symbol: "BONK", market_cap_rank: null },
            { id: "dogebonk", name: "DogeBonk", symbol: "DOBO", market_cap_rank: 10 },
          ],
        });
      }
      if (url.includes("/onchain/search/pools")) {
        return jsonResponse(200, {
          data: [
            {
              attributes: { name: "BONK / SOL", address: "pool-self", reserve_in_usd: "1" },
              relationships: { base_token: { data: { id: `solana_${BONK}` } }, dex: { data: { id: "orca" } } },
            },
            {
              attributes: { name: "BONK / USDC", address: "pool-other", reserve_in_usd: "9" },
              relationships: {
                base_token: { data: { id: `solana_${LOOKALIKE}` } },
                dex: { data: { id: "meteora" } },
              },
            },
          ],
          included: [
            { id: `solana_${BONK}`, type: "token", attributes: { address: BONK, symbol: "BONK", name: "Bonk" } },
            {
              id: `solana_${LOOKALIKE}`,
              type: "token",
              attributes: { address: LOOKALIKE, symbol: "BONK", name: "Bonk" },
            },
          ],
        });
      }
      throw new Error(`unexpected url ${url}`);
    },
  });

  assert.equal(report.httpStatus, 200);
  assert.equal(report.code, "ok");
  assert.equal(report.coingecko?.listing?.matchesMint, true);
  assert.equal(report.coingecko?.sameSymbolCoins.length, 2);
  assert.equal(report.coingecko?.otherCoins.length, 1);
  assert.equal(report.coingecko?.sameSymbolMints.length, 1);
  assert.equal(report.coingecko?.sameSymbolMints[0]?.address, LOOKALIKE);
  assert.ok(report.brief.some((line) => line.includes("the same as this mint")));
  assert.ok(report.brief.some((line) => line.includes("empty-authority")));
  assert.ok(report.brief.some((line) => line.includes("two supply figures are equal")));
  assert.ok(seen.some((call) => call.demo === "test-key"));
  assert.equal(JSON.stringify(report).includes("test-key"), false);
});

test("an unset plan retries a demo key after pro returns 401", async () => {
  resetPlanCache();
  const hosts: string[] = [];
  const report = await investigate("BONK", {
    apiKey: "demo-key",
    rpcUrl: "https://api.mainnet-beta.solana.com",
    fetch: async (input, init) => {
      const url = String(input);
      hosts.push(new URL(url).host);
      const headers = new Headers(init?.headers);
      assert.equal(url.includes("demo-key"), false);
      if (url.includes("pro-api.coingecko.com")) {
        assert.equal(headers.get("x-cg-pro-api-key"), "demo-key");
        return jsonResponse(401, { status: { error_message: "invalid key" } });
      }
      assert.equal(headers.get("x-cg-demo-api-key"), "demo-key");
      if (url.includes("/onchain/search/pools")) return jsonResponse(200, { data: [] });
      return jsonResponse(200, { coins: [{ id: "bonk", name: "Bonk", symbol: "BONK", market_cap_rank: 1 }] });
    },
  });
  assert.equal(report.httpStatus, 200);
  assert.ok(hosts.includes("pro-api.coingecko.com"));
  assert.ok(hosts.includes("api.coingecko.com"));
  assert.equal(report.ticker?.exactCoins.length, 1);
});

test("rejects a url instead of a mint", async () => {
  const report = await investigate("https://solscan.io/token/abc", {
    rpcUrl: "https://api.mainnet-beta.solana.com",
    fetch: async () => {
      throw new Error("no network");
    },
  });
  assert.equal(report.httpStatus, 400);
  assert.equal(report.code, "bad_query");
});
