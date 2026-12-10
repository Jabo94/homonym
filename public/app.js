const form = document.querySelector("#form");
const input = document.querySelector("#q");
const button = document.querySelector("#go");
const result = document.querySelector("#result");
const banner = document.querySelector("#banner");

const EXAMPLES = {
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263": "BONK",
  So11111111111111111111111111111111111111112: "wrapped SOL",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function safeHttp(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function usd(value) {
  if (value == null || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  const digits = number !== 0 && Math.abs(number) < 0.01 ? 8 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
  }).format(number);
}

function plain(value) {
  return value == null || value === "" ? "—" : String(value);
}

function card(title, endpoint) {
  const section = el("section", "card");
  section.append(el("h2", null, title));
  if (endpoint) section.append(el("p", "meta", endpoint));
  return section;
}

function addRows(section, rows) {
  const list = document.createElement("dl");
  for (const [label, value] of rows) {
    list.append(el("dt", null, label), el("dd", null, value));
  }
  section.append(list);
}

function attribution(section) {
  section.append(el("p", "attr", "Data by CoinGecko API"));
}

function solanaCard(account) {
  const section = card("Solana mint account", "getAccountInfo · mainnet JSON-RPC");
  if (!account) {
    section.append(el("p", null, "No Solana read was returned."));
    return section;
  }
  if (account.error) {
    section.append(el("p", "error", account.error));
    return section;
  }
  if (!account.exists) {
    addRows(section, [
      ["Address", account.address],
      ["Account", "No account at this address"],
      ["Slot", plain(account.slot)],
    ]);
  } else if (!account.mint) {
    addRows(section, [
      ["Address", account.address],
      ["Owner", plain(account.owner)],
      ["Data length", String(account.dataLength)],
      ["Slot", plain(account.slot)],
    ]);
  } else {
    addRows(section, [
      ["Address", account.address],
      ["Owner program", plain(account.owner)],
      ["Slot", plain(account.slot)],
      ["Decimals", String(account.mint.decimals)],
      ["Supply", account.mint.supplyUi],
      ["Mint authority", account.mint.mintAuthority ?? "none"],
      ["Freeze authority", account.mint.freezeAuthority ?? "none"],
      ["Initialized", account.mint.isInitialized ? "yes" : "no"],
    ]);
    const link = document.createElement("a");
    link.href = `https://solscan.io/token/${account.address}`;
    link.textContent = "Open on Solscan";
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    section.append(link);
  }
  section.append(el("p", "attr", "Read from the Solana mint account. Not a CoinGecko field."));
  return section;
}

function identityCard(report) {
  const cg = report.coingecko;
  const section = card("CoinGecko identity", "GET /onchain/networks/solana/tokens/{address} and /info");
  if (!cg || cg.error && !cg.token && !cg.info) {
    section.append(el("p", "error", cg?.error || "CoinGecko did not return this mint."));
    attribution(section);
    return section;
  }
  const info = cg.info;
  const token = cg.token;
  const name = info?.name || token?.name || "Unknown name";
  const symbol = info?.symbol || token?.symbol || "—";
  const head = el("div", "token-head");
  const image = info?.isNsfw ? null : safeHttp(info?.imageUrl || token?.imageUrl);
  if (image) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = image;
    head.append(img);
  }
  const titles = el("div");
  titles.append(el("p", null, `${name} (${symbol})`));
  head.append(titles);
  section.append(head);
  if (info?.isNsfw) {
    section.append(el("p", null, "CoinGecko set is_nsfw to true. The description and image are hidden here."));
  }
  addRows(section, [
    ["Coin id", plain(info?.coinId || token?.coinId)],
    ["price_usd", usd(token?.priceUsd)],
    ["volume_usd.h24", usd(token?.volumeH24)],
    ["fdv_usd", usd(token?.fdvUsd)],
    ["market_cap_usd", token?.marketCapUsd ? usd(token.marketCapUsd) : "—"],
    ["normalized supply", plain(token?.normalizedSupply)],
    ["gt_score", info?.gtScore == null ? "—" : String(Math.round(info.gtScore * 10) / 10)],
    ["gt_verified", info?.gtVerified == null ? "—" : String(info.gtVerified)],
    ["holders.count", info?.holdersCount == null ? "—" : String(info.holdersCount)],
    ["holders top 10", plain(info?.holdersTop10)],
    ["holders updated", plain(info?.holdersUpdated)],
    ["mint_authority", plain(info?.mintAuthority)],
    ["freeze_authority", plain(info?.freezeAuthority)],
    ["is_honeypot", plain(info?.isHoneypot)],
  ]);
  if (!info?.isNsfw && info?.description) {
    section.append(el("p", null, info.description.length > 420 ? `${info.description.slice(0, 420)}…` : info.description));
  }
  attribution(section);
  return section;
}

function listingCard(report) {
  const listing = report.coingecko?.listing;
  const section = card("Listed coin address", "GET /coins/{id} · platforms.solana");
  if (!listing) {
    section.append(el("p", null, report.coingecko?.error ? "Listing was not loaded." : "No listed coin was linked from the token response."));
    attribution(section);
    return section;
  }
  const match = listing.matchesMint === true ? "Same address as this mint" : listing.matchesMint === false ? "Different address from this mint" : "No Solana platform address on the coin";
  addRows(section, [
    ["Coin id", plain(listing.coinId)],
    ["platforms.solana", plain(listing.solanaAddress)],
    ["Comparison", match],
  ]);
  if (listing.coinId) {
    const link = document.createElement("a");
    link.href = `https://www.coingecko.com/en/coins/${listing.coinId}`;
    link.textContent = "Open the coin on CoinGecko";
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    section.append(link);
  }
  attribution(section);
  return section;
}

function briefCard(report) {
  const section = card("Sourced brief");
  if (!report.brief?.length) {
    section.append(el("p", null, "No sourced lines were produced."));
    return section;
  }
  const list = el("ul", "brief");
  for (const line of report.brief) list.append(el("li", null, line));
  section.append(list);
  return section;
}

function tableCard(title, endpoint, headers, rows) {
  const section = card(title, endpoint);
  if (!rows.length) {
    section.append(el("p", null, "None in this response."));
    attribution(section);
    return section;
  }
  const table = document.createElement("table");
  const head = document.createElement("tr");
  for (const header of headers) head.append(el("th", null, header));
  table.append(head);
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const cell of row) {
      const td = document.createElement("td");
      if (cell instanceof Node) td.append(cell);
      else td.textContent = cell;
      tr.append(td);
    }
    table.append(tr);
  }
  section.append(table);
  attribution(section);
  return section;
}

function mintButton(address) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "addr";
  button.textContent = address;
  button.addEventListener("click", () => run(address));
  return button;
}

function coinRows(coins) {
  return coins.map((coin) => [
    coin.symbol,
    coin.name || "—",
    coin.marketCapRank == null ? "—" : String(coin.marketCapRank),
    coin.id,
  ]);
}

function mintRows(mints) {
  return mints.map((mint) => [
    mintButton(mint.address),
    plain(mint.symbol),
    plain(mint.name),
    plain(mint.dex),
    usd(mint.reserveUsd),
  ]);
}

function stepsCard(steps) {
  const details = el("details", "steps card");
  details.open = true;
  details.append(el("summary", null, "Calls behind this check"));
  const list = document.createElement("ul");
  for (const step of steps || []) {
    const item = document.createElement("li");
    const mark = el("span", step.ok ? "ok" : "bad", step.ok ? "ok" : "failed");
    item.append(mark, document.createTextNode(` ${step.label} — ${step.endpoint}`));
    if (step.detail && !step.ok) item.append(el("div", "bad", step.detail));
    list.append(item);
  }
  details.append(list);
  return details;
}

function render(report) {
  result.replaceChildren();
  result.dataset.ready = "true";
  if (!report.ok && report.error && report.kind !== "mint") {
    const section = card("Check stopped");
    section.append(el("p", "error", report.error));
    result.append(section, stepsCard(report.steps));
    return;
  }

  if (report.kind === "ticker" && report.ticker) {
    const intro = card("Ticker search");
    intro.append(el("p", null, report.ticker.note));
    if (report.brief?.length) {
      const list = el("ul", "brief");
      for (const line of report.brief) list.append(el("li", null, line));
      intro.append(list);
    }
    result.append(intro);
    result.append(
      tableCard(
        "Listed assets with this exact symbol",
        "GET /search",
        ["Symbol", "Name", "Market cap rank", "Coin id"],
        coinRows(report.ticker.exactCoins),
      ),
    );
    result.append(
      tableCard(
        "Other /search hits",
        "GET /search",
        ["Symbol", "Name", "Market cap rank", "Coin id"],
        coinRows(report.ticker.otherCoins),
      ),
    );
    result.append(
      tableCard(
        "Solana mints with this exact symbol",
        "GET /onchain/search/pools?network=solana",
        ["Mint", "Symbol", "Name", "DEX", "Pool reserve"],
        mintRows(report.ticker.sameSymbolMints),
      ),
    );
    result.append(
      tableCard(
        "Other mints on the pool-search page",
        "GET /onchain/search/pools?network=solana",
        ["Mint", "Symbol", "Name", "DEX", "Pool reserve"],
        mintRows(report.ticker.otherMints),
      ),
    );
    result.append(stepsCard(report.steps));
    return;
  }

  const grid = el("div", "grid");
  grid.append(solanaCard(report.solana), identityCard(report));
  result.append(briefCard(report), grid, listingCard(report));
  const cg = report.coingecko;
  if (cg && !cg.error) {
    result.append(
      tableCard(
        "Top pools included with the token",
        "GET /onchain/networks/solana/tokens/{address}?include=top_pools",
        ["Pool", "DEX", "Reserve", "24h volume"],
        cg.pools.map((pool) => [plain(pool.name), plain(pool.dex), usd(pool.reserveUsd), usd(pool.volumeH24)]),
      ),
    );
    result.append(
      tableCard(
        "Other listed assets with this symbol",
        "GET /search",
        ["Symbol", "Name", "Market cap rank", "Coin id"],
        coinRows(cg.sameSymbolCoins),
      ),
    );
    result.append(
      tableCard(
        "Other Solana mints with this symbol",
        "GET /onchain/search/pools?network=solana",
        ["Mint", "Symbol", "Name", "DEX", "Pool reserve"],
        mintRows(cg.sameSymbolMints),
      ),
    );
  }
  if (report.error) {
    const note = el("p", "error", report.error);
    result.prepend(note);
  }
  result.append(stepsCard(report.steps));
}

async function run(query) {
  const value = query.trim();
  input.value = value;
  button.disabled = true;
  button.textContent = "Checking";
  result.dataset.ready = "false";
  result.replaceChildren(el("p", "meta", "Reading Solana and CoinGecko. This usually takes a few seconds."));
  const next = new URL(location.href);
  next.searchParams.set("q", value);
  history.replaceState(null, "", next);
  try {
    const response = await fetch("/api/investigate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: value }),
    });
    const body = await response.json();
    render(body);
  } catch (error) {
    result.dataset.ready = "true";
    result.replaceChildren(el("p", "error", error instanceof Error ? error.message : "The check could not be sent."));
  } finally {
    button.disabled = false;
    button.textContent = "Check";
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  run(input.value);
});

for (const example of document.querySelectorAll("[data-q]")) {
  example.addEventListener("click", () => run(example.dataset.q));
}

fetch("/api/health")
  .then((response) => response.json())
  .then((health) => {
    if (!health.coinGeckoKeyConfigured) {
      banner.hidden = false;
      banner.textContent =
        "No COINGECKO_API_KEY is set on the server. A Solana mint read still runs. CoinGecko sections show an error instead of filled-in numbers. Data by CoinGecko API.";
    }
  })
  .catch(() => {});

const initial = new URLSearchParams(location.search).get("q");
if (initial) run(initial);
