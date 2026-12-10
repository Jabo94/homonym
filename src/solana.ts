import { encodeBase58, isPubkey } from "./base58.ts";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export type MintFields = {
  decimals: number;
  supplyRaw: string;
  supplyUi: string;
  isInitialized: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
};

export type SolanaAccount = {
  address: string;
  exists: boolean;
  slot: number | null;
  owner: string | null;
  tokenProgram: boolean;
  dataLength: number;
  mint: MintFields | null;
  error?: string;
};

export function formatSupply(supply: bigint, decimals: number): string {
  const negative = supply < 0n;
  const abs = negative ? -supply : supply;
  const digits = abs.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals).replace(/0+$/, "");
  const text = frac ? `${whole}.${frac}` : whole;
  return negative ? `-${text}` : text;
}

function authority(data: Buffer, optionAt: number, keyAt: number): string | null {
  const option = data.readUInt32LE(optionAt);
  if (option === 0) return null;
  return encodeBase58(data.subarray(keyAt, keyAt + 32));
}

export function parseMintAccount(data: Buffer): MintFields | null {
  if (data.length < 82) return null;
  const supply = data.readBigUInt64LE(36);
  const decimals = data[44];
  return {
    decimals,
    supplyRaw: supply.toString(),
    supplyUi: formatSupply(supply, decimals),
    isInitialized: data[45] === 1,
    mintAuthority: authority(data, 0, 4),
    freezeAuthority: authority(data, 46, 50),
  };
}

export async function readSolanaAccount(
  address: string,
  rpcUrl: string,
  fetchImpl: typeof fetch,
): Promise<SolanaAccount> {
  if (!isPubkey(address)) {
    return {
      address,
      exists: false,
      slot: null,
      owner: null,
      tokenProgram: false,
      dataLength: 0,
      mint: null,
      error: "Not a Solana address.",
    };
  }

  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "user-agent": "Homonym/0.1",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getAccountInfo",
      params: [address, { encoding: "base64" }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Solana RPC returned HTTP ${response.status}.`);
  }

  const body = (await response.json()) as {
    error?: { message?: string };
    result?: { context?: { slot?: number }; value?: { owner?: string; data?: [string, string] } | null };
  };
  if (body.error) {
    throw new Error(body.error.message || "Solana RPC error");
  }

  const slot = typeof body.result?.context?.slot === "number" ? body.result.context.slot : null;
  const value = body.result?.value;
  if (!value) {
    return {
      address,
      exists: false,
      slot,
      owner: null,
      tokenProgram: false,
      dataLength: 0,
      mint: null,
    };
  }

  const owner = typeof value.owner === "string" ? value.owner : null;
  const encoded = Array.isArray(value.data) ? value.data[0] : "";
  const data = Buffer.from(encoded || "", "base64");
  const tokenProgram = owner === TOKEN_PROGRAM || owner === TOKEN_2022_PROGRAM;
  return {
    address,
    exists: true,
    slot,
    owner,
    tokenProgram,
    dataLength: data.length,
    mint: tokenProgram ? parseMintAccount(data) : null,
  };
}
