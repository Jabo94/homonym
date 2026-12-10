export type PlanName = "demo" | "pro";

const PLANS: Record<PlanName, { origin: string; header: string }> = {
  demo: {
    origin: "https://api.coingecko.com/api/v3",
    header: "x-cg-demo-api-key",
  },
  pro: {
    origin: "https://pro-api.coingecko.com/api/v3",
    header: "x-cg-pro-api-key",
  },
};

export class CgError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "CgError";
    this.status = status;
  }
}

let rememberedPlan: PlanName | undefined;

export function resetPlanCache(): void {
  rememberedPlan = undefined;
}

export function planConfig(plan: PlanName): { origin: string; header: string } {
  return PLANS[plan];
}

async function once(
  plan: PlanName,
  pathAndQuery: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const cfg = PLANS[plan];
  const response = await fetchImpl(`${cfg.origin}${pathAndQuery}`, {
    headers: {
      accept: "application/json",
      "user-agent": "Homonym/0.1",
      [cfg.header]: apiKey,
    },
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const record = body && typeof body === "object" ? (body as { status?: { error_message?: string }; error?: string }) : null;
    const message = record?.status?.error_message || record?.error || `CoinGecko returned HTTP ${response.status}`;
    throw new CgError(message, response.status);
  }
  return body;
}

export async function cgGet(
  pathAndQuery: string,
  options: { apiKey: string; plan?: PlanName; fetch: typeof fetch },
): Promise<unknown> {
  if (!pathAndQuery.startsWith("/")) {
    throw new CgError("CoinGecko path must start with /");
  }
  const explicit = options.plan;
  const first: PlanName = explicit ?? rememberedPlan ?? "pro";
  try {
    const body = await once(first, pathAndQuery, options.apiKey, options.fetch);
    if (!explicit) rememberedPlan = first;
    return body;
  } catch (error) {
    const retryOnDemo = !explicit && first === "pro" && error instanceof CgError && error.status === 401;
    if (!retryOnDemo) throw error;
    const body = await once("demo", pathAndQuery, options.apiKey, options.fetch);
    rememberedPlan = "demo";
    return body;
  }
}
