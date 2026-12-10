import { cgGet, CgError, type PlanName } from "./coingecko.ts";
import { asRecord, num, str } from "./json.ts";
import { isPubkey } from "./base58.ts";
import { readSolanaAccount, type SolanaAccount } from "./solana.ts";

export const ATTRIBUTION = "Data by CoinGecko API";
export const DISCLAIMER =
  "Homonym reports identifiers, authorities, and where a symbol shows up. It is not investment advice. It does not predict prices or say what to buy, sell, or hold.";

const MISSING_KEY =
  "COINGECKO_API_KEY is not set. Homonym will not invent CoinGecko data. Copy env.example to .env, add a Demo or Analyst key, and restart.";

export type Step = {
  id: string;
  label: string;
  endpoint: string;
  ok: boolean;
  status?: number;
  detail?: string;
  ms: number;
};

export type CoinHit = {
  id: string;
  name: string | null;
  symbol: string;
  marketCapRank: number | null;
};

export type PoolRow = {
  address: string | null;
  name: string | null;
  dex: string | null;
  reserveUsd: string | null;
  volumeH24: string | null;
  createdAt: string | null;
};

export type OtherMint = {
  address: string;
  name: string | null;
  symbol: string | null;
  poolName: string | null;
  poolAddress: string | null;
  dex: string | null;
  reserveUsd: string | null;
  volumeH24: string | null;
};

export type TokenMarket = {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coinId: string | null;
  priceUsd: string | null;
  fdvUsd: string | null;
  marketCapUsd: string | null;
  reserveUsd: string | null;
  volumeH24: string | null;
  normalizedSupply: string | null;
};

export type TokenInfo = {
  name: string | null;
  symbol: string | null;
  description: string | null;
  coinId: string | null;
  imageUrl: string | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  holdersCount: number | null;
  holdersTop10: string | null;
  holdersUpdated: string | null;
  websites: string[];
  twitter: string | null;
  isHoneypot: string | null;
  isNsfw: boolean;
  categories: string[];
};

export type Listing = {
  coinId: string | null;
  solanaAddress: string | null;
  matchesMint: boolean | null;
};

export type Report = {
  ok: boolean;
  code: "ok" | "partial" | "missing_api_key" | "bad_query" | "not_a_mint" | "upstream_failed";
  httpStatus: number;
  query: string;
  kind: "mint" | "ticker" | "invalid";
  retrievedAt: string;
  attribution: typeof ATTRIBUTION;
  disclaimer: string;
  coinGeckoKeyConfigured: boolean;
  error?: string;
  steps: Step[];
  brief: string[];
  solana?: SolanaAccount;
  coingecko?: {
    token: TokenMarket | null;
    info: TokenInfo | null;
    listing: Listing | null;
    pools: PoolRow[];
    sameSymbolCoins: CoinHit[];
    otherCoins: CoinHit[];
    sameSymbolMints: OtherMint[];
    otherMints: OtherMint[];
    error?: string;
  };
  ticker?: {
    exactCoins: CoinHit[];
    otherCoins: CoinHit[];
    sameSymbolMints: OtherMint[];
    otherMints: OtherMint[];
    note: string;
  };
};

export type InvestigateOptions = {
  apiKey?: string;
  plan?: PlanName;
  rpcUrl: string;
  fetch: typeof fetch;
  now?: () => Date;
};

function canonDecimal(value: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return value;
  const negative = value.startsWith("-");
  const [whole, frac = ""] = (negative ? value.slice(1) : value).split(".");
  const trimmedWhole = whole.replace(/^0+/, "") || "0";
  const trimmedFrac = frac.replace(/0+$/, "");
  const text = trimmedFrac ? `${trimmedWhole}.${trimmedFrac}` : trimmedWhole;
  return negative ? `-${text}` : text;
}

function emptyAuthority(value: string | null | undefined): boolean {
  if (value == null) return true;
  const text = value.trim().toLowerCase();
  return text === "" || text === "no" || text === "none" || text === "null" || text === "disabled";
}

function authorityLabel(value: string | null): string {
  return value == null || value === "" ? "none" : value;
}

export function compareAuthorities(rpc: string | null, coingecko: string | null, field: string): string | null {
  if (coingecko == null) return null;
  const rpcEmpty = emptyAuthority(rpc);
  const cgEmpty = emptyAuthority(coingecko);
  if (rpcEmpty && cgEmpty) {
    return `Solana mint ${field} is empty. CoinGecko ${field} is "${coingecko}". Both are the empty-authority value for their source.`;
  }
  if (!rpcEmpty && !cgEmpty && rpc === coingecko) {
    return `Solana mint ${field} and CoinGecko ${field} are both ${coingecko}.`;
  }
  return `Solana mint ${field} is ${authorityLabel(rpc)}. CoinGecko ${field} is "${coingecko}". These values are not the same.`;
}

function safeCoinId(id: string): boolean {
  return /^[a-z0-9-]{1,120}$/.test(id);
}

function normalizeQuery(raw: string): { query: string; error?: string } {
  const query = raw.trim().replace(/^\$/, "");
  if (!query) return { query, error: "Enter a mint address or a ticker." };
  if (query.length > 50) return { query, error: "That input is too long. Paste a mint address or a short ticker." };
  if (/[\s/?#]/.test(query)) {
    return { query, error: "Paste a mint address or a ticker, not a URL or a sentence." };
  }
  return { query };
}

async function timed<T>(
  steps: Step[],
  spec: { id: string; label: string; endpoint: string },
  fn: () => Promise<T>,
): Promise<T | undefined> {
  const started = Date.now();
  try {
    const value = await fn();
    steps.push({ ...spec, ok: true, ms: Date.now() - started });
    return value;
  } catch (error) {
    const status = error instanceof CgError ? error.status : undefined;
    const detail = error instanceof Error ? error.message : "Request failed";
    steps.push({ ...spec, ok: false, status, detail, ms: Date.now() - started });
    return undefined;
  }
}

function tokenFrom(payload: unknown): TokenMarket | null {
  const attr = asRecord(asRecord(asRecord(payload)?.data)?.attributes);
  if (!attr) return null;
  const volume = asRecord(attr.volume_usd);
  return {
    name: str(attr.name),
    symbol: str(attr.symbol),
    decimals: num(attr.decimals),
    imageUrl: str(attr.image_url),
    coinId: str(attr.coingecko_coin_id),
    priceUsd: str(attr.price_usd),
    fdvUsd: str(attr.fdv_usd),
    marketCapUsd: str(attr.market_cap_usd),
    reserveUsd: str(attr.total_reserve_in_usd),
    volumeH24: str(volume?.h24),
    normalizedSupply: str(attr.normalized_total_supply),
  };
}

function infoFrom(payload: unknown): TokenInfo | null {
  const attr = asRecord(asRecord(asRecord(payload)?.data)?.attributes);
  if (!attr) return null;
  const holders = asRecord(attr.holders);
  const distribution = asRecord(holders?.distribution_percentage);
  const websites = Array.isArray(attr.websites)
    ? attr.websites.filter((item): item is string => typeof item === "string").slice(0, 4)
    : [];
  const categories = Array.isArray(attr.categories)
    ? attr.categories.filter((item): item is string => typeof item === "string").slice(0, 6)
    : [];
  return {
    name: str(attr.name),
    symbol: str(attr.symbol),
    description: str(attr.description),
    coinId: str(attr.coingecko_coin_id),
    imageUrl: str(attr.image_url),
    gtScore: num(attr.gt_score),
    gtVerified: typeof attr.gt_verified === "boolean" ? attr.gt_verified : null,
    mintAuthority: attr.mint_authority == null ? null : String(attr.mint_authority),
    freezeAuthority: attr.freeze_authority == null ? null : String(attr.freeze_authority),
    holdersCount: num(holders?.count),
    holdersTop10: str(distribution?.top_10),
    holdersUpdated: str(holders?.last_updated),
    websites,
    twitter: str(attr.twitter_handle),
    isHoneypot: attr.is_honeypot == null ? null : String(attr.is_honeypot),
    isNsfw: attr.is_nsfw === true,
    categories,
  };
}

function poolsFrom(payload: unknown): PoolRow[] {
  const included = asRecord(payload)?.included;
  if (!Array.isArray(included)) return [];
  const rows: PoolRow[] = [];
  for (const item of included) {
    const record = asRecord(item);
    if (!record || record.type !== "pool") continue;
    const attr = asRecord(record.attributes) ?? {};
    const dex = asRecord(asRecord(asRecord(record.relationships)?.dex)?.data);
    rows.push({
      address: str(attr.address),
      name: str(attr.name),
      dex: str(dex?.id),
      reserveUsd: str(attr.reserve_in_usd),
      volumeH24: str(asRecord(attr.volume_usd)?.h24),
      createdAt: str(attr.pool_created_at),
    });
  }
  return rows.slice(0, 8);
}

function listingFrom(payload: unknown, mint: string): Listing | null {
  const root = asRecord(payload);
  if (!root) return null;
  const platforms = asRecord(root.platforms);
  const detail = asRecord(asRecord(root.detail_platforms)?.solana);
  const solanaAddress = str(platforms?.solana) || str(detail?.contract_address);
  return {
    coinId: str(root.id),
    solanaAddress,
    matchesMint: solanaAddress ? solanaAddress === mint : null,
  };
}

function coinsFrom(payload: unknown): CoinHit[] {
  const coins = asRecord(payload)?.coins;
  if (!Array.isArray(coins)) return [];
  const hits: CoinHit[] = [];
  for (const coin of coins.slice(0, 25)) {
    const record = asRecord(coin);
    const id = str(record?.id);
    const symbol = str(record?.symbol);
    if (!id || !symbol) continue;
    hits.push({
      id,
      name: str(record?.name),
      symbol,
      marketCapRank: num(record?.market_cap_rank),
    });
  }
  return hits;
}

function splitCoins(hits: CoinHit[], symbol: string): { exact: CoinHit[]; other: CoinHit[] } {
  const wanted = symbol.toLowerCase();
  const exact: CoinHit[] = [];
  const other: CoinHit[] = [];
  for (const hit of hits) {
    if (hit.symbol.toLowerCase() === wanted) exact.push(hit);
    else other.push(hit);
  }
  return { exact: exact.slice(0, 12), other: other.slice(0, 8) };
}

export function mintsFromPoolSearch(payload: unknown, currentMint: string | null): OtherMint[] {
  const root = asRecord(payload);
  const data = root?.data;
  if (!Array.isArray(data)) return [];
  const included = new Map<string, Record<string, unknown>>();
  if (Array.isArray(root?.included)) {
    for (const item of root.included) {
      const record = asRecord(item);
      const id = str(record?.id);
      if (record && id) included.set(id, record);
    }
  }
  const seen = new Set<string>();
  const rows: OtherMint[] = [];
  for (const item of data) {
    const pool = asRecord(item);
    if (!pool) continue;
    const relId = str(asRecord(asRecord(asRecord(pool.relationships)?.base_token)?.data)?.id);
    if (!relId) continue;
    const address = relId.startsWith("solana_") ? relId.slice("solana_".length) : relId;
    if (!address || address === currentMint || seen.has(address)) continue;
    seen.add(address);
    const token = included.get(relId);
    const attr = asRecord(token?.attributes);
    const poolAttr = asRecord(pool.attributes) ?? {};
    rows.push({
      address,
      name: str(attr?.name),
      symbol: str(attr?.symbol),
      poolName: str(poolAttr.name),
      poolAddress: str(poolAttr.address),
      dex: str(asRecord(asRecord(asRecord(pool.relationships)?.dex)?.data)?.id),
      reserveUsd: str(poolAttr.reserve_in_usd),
      volumeH24: str(asRecord(poolAttr.volume_usd)?.h24),
    });
    if (rows.length >= 15) break;
  }
  return rows;
}

function splitMints(rows: OtherMint[], symbol: string | null): { same: OtherMint[]; other: OtherMint[] } {
  if (!symbol) return { same: [], other: rows };
  const wanted = symbol.toLowerCase();
  const same: OtherMint[] = [];
  const other: OtherMint[] = [];
  for (const row of rows) {
    if (row.symbol && row.symbol.toLowerCase() === wanted) same.push(row);
    else if (!row.symbol) other.push(row);
    else other.push(row);
  }
  return { same, other };
}

function baseReport(query: string, kind: Report["kind"], now: Date, keyConfigured: boolean): Report {
  return {
    ok: false,
    code: "upstream_failed",
    httpStatus: 502,
    query,
    kind,
    retrievedAt: now.toISOString(),
    attribution: ATTRIBUTION,
    disclaimer: DISCLAIMER,
    coinGeckoKeyConfigured: keyConfigured,
    steps: [],
    brief: [],
  };
}

export async function investigate(raw: string, options: InvestigateOptions): Promise<Report> {
  const now = options.now ?? (() => new Date());
  const key = options.apiKey?.trim() || "";
  const keyConfigured = key.length > 0;
  const normalized = normalizeQuery(raw);
  if (normalized.error) {
    const report = baseReport(normalized.query, "invalid", now(), keyConfigured);
    report.code = "bad_query";
    report.httpStatus = 400;
    report.error = normalized.error;
    return report;
  }

  const query = normalized.query;
  if (!isPubkey(query)) return investigateTicker(query, options, key, now());
  return investigateMint(query, options, key, now());
}

async function investigateTicker(query: string, options: InvestigateOptions, key: string, now: Date): Promise<Report> {
  const report = baseReport(query, "ticker", now, key.length > 0);
  if (!key) {
    report.code = "missing_api_key";
    report.httpStatus = 503;
    report.error = MISSING_KEY;
    report.steps.push({
      id: "search",
      label: "Search listed assets and Solana pools",
      endpoint: "/search and /onchain/search/pools",
      ok: false,
      detail: MISSING_KEY,
      ms: 0,
    });
    return report;
  }

  const cg = (path: string) => cgGet(path, { apiKey: key, plan: options.plan, fetch: options.fetch });
  const searchPath = `/search?query=${encodeURIComponent(query)}`;
  const poolPath = `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token,dex`;
  const [searchBody, poolBody] = await Promise.all([
    timed(report.steps, { id: "search", label: "Listed assets matching this ticker", endpoint: searchPath }, () => cg(searchPath)),
    timed(report.steps, { id: "pools", label: "Solana pools matching this ticker", endpoint: poolPath }, () => cg(poolPath)),
  ]);

  if (!searchBody && !poolBody) {
    report.code = "upstream_failed";
    report.httpStatus = 502;
    report.error = failedMessage(report.steps);
    return report;
  }

  const coins = searchBody ? coinsFrom(searchBody) : [];
  const split = splitCoins(coins, query);
  const mints = poolBody ? splitMints(mintsFromPoolSearch(poolBody, null), query) : { same: [], other: [] };
  report.ticker = {
    exactCoins: split.exact,
    otherCoins: split.other,
    sameSymbolMints: mints.same,
    otherMints: mints.other,
    note: "Pool search is the first page only, up to 20 pools. Symbols come from included base tokens when CoinGecko sent them.",
  };
  if (searchBody) {
    report.brief.push(`CoinGecko /search returned ${split.exact.length} listed assets with the exact symbol ${query}.`);
  }
  if (poolBody) {
    report.brief.push(
      `The first page of /onchain/search/pools on Solana returned ${mints.same.length} mints with that exact symbol and ${mints.other.length} further mints.`,
    );
  }
  report.ok = true;
  report.code = searchBody && poolBody ? "ok" : "partial";
  report.httpStatus = 200;
  return report;
}

async function investigateMint(mint: string, options: InvestigateOptions, key: string, now: Date): Promise<Report> {
  const report = baseReport(mint, "mint", now, key.length > 0);
  const rpcHost = safeHost(options.rpcUrl);
  const account = await timed(
    report.steps,
    { id: "mint-account", label: "Read the Solana mint account", endpoint: `getAccountInfo ${rpcHost}` },
    () => readSolanaAccount(mint, options.rpcUrl, options.fetch),
  );

  if (!account) {
    report.code = "upstream_failed";
    report.httpStatus = 502;
    report.error = report.steps.find((step) => step.id === "mint-account")?.detail || "Solana RPC did not return the mint account.";
    return report;
  }
  report.solana = account;

  if (account.exists && !account.tokenProgram) {
    report.ok = false;
    report.code = "not_a_mint";
    report.httpStatus = 200;
    report.error = `This account is owned by ${account.owner}, so it is not an SPL mint. Paste the token mint address.`;
    report.coingecko = emptyCg("CoinGecko was not called because this account is not an SPL mint.");
    report.brief.push(`Solana account ${mint} is owned by ${account.owner}.`);
    return report;
  }
  if (account.exists && account.tokenProgram && !account.mint) {
    report.ok = false;
    report.code = "not_a_mint";
    report.httpStatus = 200;
    report.error = `This token-program account is ${account.dataLength} bytes. A mint account is at least 82 bytes.`;
    report.coingecko = emptyCg("CoinGecko was not called because this account is not an SPL mint.");
    return report;
  }

  if (account.mint) {
    const mintAuth = authorityLabel(account.mint.mintAuthority);
    const freezeAuth = authorityLabel(account.mint.freezeAuthority);
    report.brief.push(
      `Solana mint account at slot ${account.slot ?? "unknown"}: decimals ${account.mint.decimals}, supply ${account.mint.supplyUi}, mint authority ${mintAuth}, freeze authority ${freezeAuth}.`,
    );
  } else if (!account.exists) {
    report.brief.push(`No account exists at ${mint} on this Solana RPC. CoinGecko was still asked, when a key is set.`);
  }

  if (!key) {
    report.coingecko = emptyCg(MISSING_KEY);
    report.steps.push({
      id: "coingecko",
      label: "CoinGecko onchain token, info, listing, and same-symbol search",
      endpoint: "/onchain/networks/solana/tokens/{address}",
      ok: false,
      detail: MISSING_KEY,
      ms: 0,
    });
    report.ok = Boolean(account.mint);
    report.code = account.mint ? "partial" : "missing_api_key";
    report.httpStatus = account.mint ? 200 : 503;
    if (!account.mint) report.error = MISSING_KEY;
    return report;
  }

  const cg = (path: string) => cgGet(path, { apiKey: key, plan: options.plan, fetch: options.fetch });
  const tokenPath = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`;
  const infoPath = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`;
  const [tokenBody, infoBody] = await Promise.all([
    timed(report.steps, { id: "token", label: "Onchain token data", endpoint: tokenPath }, () => cg(tokenPath)),
    timed(report.steps, { id: "info", label: "Onchain token info", endpoint: infoPath }, () => cg(infoPath)),
  ]);

  const token = tokenBody ? tokenFrom(tokenBody) : null;
  const info = infoBody ? infoFrom(infoBody) : null;
  const symbol = info?.symbol || token?.symbol || null;
  const coinId = info?.coinId || token?.coinId || null;

  const listingPath = coinId && safeCoinId(coinId)
    ? `/coins/${coinId}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`
    : null;
  const searchPath = symbol ? `/search?query=${encodeURIComponent(symbol)}` : null;
  const poolPath = symbol
    ? `/onchain/search/pools?query=${encodeURIComponent(symbol)}&network=solana&include=base_token,dex`
    : null;

  if (!symbol) {
    report.steps.push({
      id: "search",
      label: "Same-symbol search",
      endpoint: "/search",
      ok: false,
      detail: "No symbol was present on the CoinGecko token responses, so the same-symbol search was not run.",
      ms: 0,
    });
  }

  const [coinBody, searchBody, poolBody] = await Promise.all([
    listingPath
      ? timed(report.steps, { id: "listing", label: "Listed coin platform address", endpoint: listingPath }, () => cg(listingPath))
      : Promise.resolve(undefined),
    searchPath
      ? timed(report.steps, { id: "search", label: "Listed assets with this symbol", endpoint: searchPath }, () => cg(searchPath))
      : Promise.resolve(undefined),
    poolPath
      ? timed(report.steps, { id: "pool-search", label: "Solana pools with this symbol", endpoint: poolPath }, () => cg(poolPath))
      : Promise.resolve(undefined),
  ]);

  const listing = coinBody ? listingFrom(coinBody, mint) : null;
  const coinSplit = searchBody && symbol ? splitCoins(coinsFrom(searchBody), symbol) : { exact: [], other: [] };
  const mintSplit = poolBody ? splitMints(mintsFromPoolSearch(poolBody, mint), symbol) : { same: [], other: [] };
  const pools = tokenBody ? poolsFrom(tokenBody) : [];

  report.coingecko = {
    token,
    info,
    listing,
    pools,
    sameSymbolCoins: coinSplit.exact,
    otherCoins: coinSplit.other,
    sameSymbolMints: mintSplit.same,
    otherMints: mintSplit.other,
  };

  if (token?.name || token?.symbol) {
    report.brief.push(`CoinGecko onchain token lists this mint as ${token.name ?? "unknown name"} (${token.symbol ?? "no symbol"}).`);
  }
  if (token?.priceUsd) {
    report.brief.push(`CoinGecko price_usd at retrieval: ${token.priceUsd}. 24h volume_usd: ${token.volumeH24 ?? "not in the response"}.`);
  }
  if (!coinId) {
    report.brief.push("CoinGecko did not link this mint to a listed coin id.");
  } else if (!listing) {
    report.brief.push(`CoinGecko linked coin id ${coinId}, and the /coins/${coinId} call did not return a listing.`);
  } else if (listing.matchesMint === true) {
    report.brief.push(`Listed coin ${listing.coinId ?? coinId} has Solana platform address ${listing.solanaAddress}, the same as this mint.`);
  } else if (listing.matchesMint === false) {
    report.brief.push(`Listed coin ${listing.coinId ?? coinId} has Solana platform address ${listing.solanaAddress ?? "empty"}. It is not this mint.`);
  } else {
    report.brief.push(`Listed coin ${listing.coinId ?? coinId} did not include a Solana platform address.`);
  }

  if (info && account.mint) {
    const mintLine = compareAuthorities(account.mint.mintAuthority, info.mintAuthority, "mint authority");
    const freezeLine = compareAuthorities(account.mint.freezeAuthority, info.freezeAuthority, "freeze authority");
    if (mintLine) report.brief.push(mintLine);
    if (freezeLine) report.brief.push(freezeLine);
  }
  if (token?.normalizedSupply && account.mint) {
    const same = canonDecimal(token.normalizedSupply) === canonDecimal(account.mint.supplyUi);
    report.brief.push(
      `CoinGecko normalized_total_supply is ${token.normalizedSupply}. The mint account supply is ${account.mint.supplyUi}. ${same ? "The two supply figures are equal." : "The two supply figures are not equal."}`,
    );
  }
  if (token?.decimals != null && account.mint && token.decimals !== account.mint.decimals) {
    report.brief.push(`CoinGecko decimals is ${token.decimals}. The mint account decimals byte is ${account.mint.decimals}.`);
  }
  if (searchBody && symbol) {
    report.brief.push(`CoinGecko /search returned ${coinSplit.exact.length} listed assets with the exact symbol ${symbol}.`);
  }
  if (poolBody && symbol) {
    report.brief.push(
      `The first page of Solana pool search returned ${mintSplit.same.length} other mints with the exact symbol ${symbol} and ${mintSplit.other.length} further mints.`,
    );
  }

  const cgFailed = report.steps.some((step) => step.id !== "mint-account" && !step.ok);
  const cgWorked = Boolean(token || info || listing || searchBody || poolBody);
  if (!cgWorked && !account.mint) {
    report.ok = false;
    report.code = "upstream_failed";
    report.httpStatus = 502;
    report.error = failedMessage(report.steps);
    return report;
  }
  report.ok = true;
  report.code = cgFailed ? "partial" : "ok";
  report.httpStatus = 200;
  if (!cgWorked) report.coingecko.error = failedMessage(report.steps);
  return report;
}

function emptyCg(error: string): NonNullable<Report["coingecko"]> {
  return {
    token: null,
    info: null,
    listing: null,
    pools: [],
    sameSymbolCoins: [],
    otherCoins: [],
    sameSymbolMints: [],
    otherMints: [],
    error,
  };
}

function failedMessage(steps: Step[]): string {
  const failed = steps.filter((step) => !step.ok && step.detail);
  if (failed.length === 0) return "CoinGecko did not return a usable body.";
  return failed.map((step) => `${step.label}: ${step.detail}`).join(" ");
}

function safeHost(rpcUrl: string): string {
  try {
    return new URL(rpcUrl).host;
  } catch {
    return "solana-rpc";
  }
}
