import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadEnv } from "./env.ts";
import type { PlanName } from "./coingecko.ts";
import { ATTRIBUTION, investigate, type Report } from "./investigate.ts";

loadEnv();

const publicDir = path.join(import.meta.dirname, "..", "public");
const PORT = Number(process.env.PORT || 8787);
const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function apiKey(): string {
  return process.env.COINGECKO_API_KEY?.trim() || "";
}

function plan(): PlanName | undefined {
  const value = process.env.COINGECKO_API_PLAN?.trim().toLowerCase();
  if (value === "demo" || value === "pro") return value;
  return undefined;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function health() {
  const key = apiKey();
  return {
    ok: true,
    service: "homonym",
    coinGeckoKeyConfigured: key.length > 0,
    coinGeckoPlan: plan() ?? (key ? "auto" : null),
    solanaRpcHost: safeHost(RPC_URL),
    attribution: ATTRIBUTION,
  };
}

function safeHost(rpcUrl: string): string {
  try {
    return new URL(rpcUrl).host;
  } catch {
    return "invalid-rpc-url";
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 4000) throw new Error("body-too-large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function publicReport(report: Report): Omit<Report, "httpStatus"> {
  const { httpStatus: _httpStatus, ...rest } = report;
  return rest;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, health());
    return;
  }
  if (url.pathname === "/api/investigate" && req.method === "POST") {
    let parsed: { query?: unknown };
    try {
      parsed = JSON.parse((await readBody(req)) || "{}") as { query?: unknown };
    } catch (error) {
      const message = error instanceof Error && error.message === "body-too-large" ? "Request body is too large." : "Body must be JSON.";
      sendJson(res, 400, { ok: false, error: message });
      return;
    }
    const query = typeof parsed.query === "string" ? parsed.query : "";
    try {
      const report = await investigate(query, {
        apiKey: apiKey(),
        plan: plan(),
        rpcUrl: RPC_URL,
        fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }),
      });
      sendJson(res, report.httpStatus, publicReport(report));
    } catch (error) {
      console.error("investigate failed", error instanceof Error ? error.name : "error");
      sendJson(res, 500, {
        ok: false,
        error: "The check failed before a report was ready.",
        attribution: ATTRIBUTION,
      });
    }
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { ok: false, error: "Method not allowed." });
    return;
  }

  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = path.normalize(path.join(publicDir, requested));
  if (!file.startsWith(publicDir + path.sep)) {
    sendJson(res, 400, { ok: false, error: "Bad path." });
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "ENOENT") {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    sendJson(res, 500, { ok: false, error: "Could not read that file." });
  }
}

export function start(port = PORT): Promise<Server> {
  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: "Server error." });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, process.env.HOST || "0.0.0.0", () => resolve(server));
  });
}

function ranAsMain(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  return import.meta.url === pathToFileURL(path.resolve(arg)).href;
}

if (ranAsMain()) {
  start(PORT).then((server) => {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : PORT;
    const key = apiKey() ? "CoinGecko key is set" : "COINGECKO_API_KEY is not set";
    console.log(`Homonym listening on port ${port} (${key})`);
  });
}
