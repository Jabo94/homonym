import assert from "node:assert/strict";
import test from "node:test";
import type { Server } from "node:http";
import { start } from "../src/server.ts";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const server: Server = await start(0);
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

test("live server: BONK mint on mainnet, no invented CoinGecko fields", async () => {
  await withServer(async (base) => {
    const health = (await fetch(`${base}/api/health`).then((response) => response.json())) as {
      coinGeckoKeyConfigured: boolean;
      attribution: string;
    };
    assert.equal(health.attribution, "Data by CoinGecko API");

    const response = await fetch(`${base}/api/investigate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: BONK }),
    });
    const body = (await response.json()) as {
      solana?: { mint?: { decimals?: number; mintAuthority?: string | null; supplyUi?: string } };
      coingecko?: { token?: { symbol?: string; priceUsd?: string } | null; listing?: { matchesMint?: boolean } | null; error?: string };
      coinGeckoKeyConfigured: boolean;
      attribution: string;
      error?: string;
    };
    assert.equal(response.status, 200);
    assert.equal(body.solana?.mint?.decimals, 5);
    assert.equal(body.solana?.mint?.mintAuthority, null);
    assert.match(body.solana?.mint?.supplyUi || "", /^\d+(\.\d+)?$/);
    assert.equal(body.attribution, "Data by CoinGecko API");
    assert.equal(JSON.stringify(body).includes("COINGECKO_API_KEY="), false);

    if (!health.coinGeckoKeyConfigured) {
      assert.equal(body.coingecko?.token, null);
      assert.match(body.coingecko?.error || "", /COINGECKO_API_KEY/);
      const ticker = await fetch(`${base}/api/investigate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "TRUMP" }),
      });
      const tickerBody = (await ticker.json()) as { error?: string; ticker?: unknown };
      assert.equal(ticker.status, 503);
      assert.equal(tickerBody.ticker, undefined);
      assert.match(tickerBody.error || "", /COINGECKO_API_KEY/);
    } else {
      assert.equal(body.coingecko?.token?.symbol?.toLowerCase(), "bonk");
      assert.equal(body.coingecko?.listing?.matchesMint, true);
      assert.equal(typeof body.coingecko?.token?.priceUsd, "string");
    }
  });
});
