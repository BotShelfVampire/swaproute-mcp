#!/usr/bin/env node
// SwapRoute MCP server (stdio). Non-custodial: returns quotes and unsigned payloads only.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { BRAND, VERSION, FEE_BPS_DEFAULT, FEE_BPS_MIN, FEE_BPS_MAX } from "./config.js";
import { listSupportedChains, getSwapQuote, buildUnsignedSwapTx, stripInternal, NOT_INTEGRATED } from "./router.js";

const swapShape = {
  chain: z.string().describe("Chain name or alias: ethereum, base, arbitrum, optimism, polygon, bnb, avalanche, solana, ton, sui"),
  from: z.string().describe("Input token symbol (e.g. USDC, ETH, SOL, TON) or raw token address"),
  to: z.string().describe("Output token symbol or raw token address"),
  amount: z.union([z.string(), z.number()]).optional().describe("Human-readable input amount, e.g. 100 or '0.5'"),
  amountRaw: z.string().optional().describe("Input amount in base units (alternative to amount)"),
  feeBps: z.number().int().min(FEE_BPS_MIN).max(FEE_BPS_MAX).optional().describe(`Integrator fee in basis points, ${FEE_BPS_MIN}-${FEE_BPS_MAX}. Default ${FEE_BPS_DEFAULT}`),
  slippageBps: z.number().int().min(1).max(5000).optional().describe("Slippage tolerance in bps (default 50)"),
  sender: z.string().optional().describe("User wallet address that will sign (required for build; LI.FI uses it for quotes)"),
  recipient: z.string().optional().describe("Optional receiver of the output tokens (defaults to sender)"),
  router: z.string().optional().describe("Force a router: paraswap, kyberswap, lifi, cowswap, stonfi, jupiter, cetus"),
  includeOptIn: z.boolean().optional().describe("Also query opt-in routers with payout caveats (cowswap, jupiter)"),
};

function ok(obj) { return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] }; }
function fail(e) { return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: String(e?.message || e) }) }] }; }

export function createServer() {
  const server = new McpServer({ name: "swaproute-mcp", version: VERSION });

  server.registerTool("list_supported_chains", {
    title: "List supported chains",
    description: `List ${BRAND} supported chains (EVM, Solana, TON, Sui), routers including LI.FI, integrator fee settings, fee recipients and fee-collection requirements (KYC / API key / recipient setup).`,
    inputSchema: {},
  }, async () => ok({
    brand: BRAND, version: VERSION,
    feeBps: { default: FEE_BPS_DEFAULT, min: FEE_BPS_MIN, max: FEE_BPS_MAX },
    nonCustodial: true,
    chains: listSupportedChains(),
    notIntegrated: NOT_INTEGRATED,
  }));

  server.registerTool("get_swap_quote", {
    title: "Get swap quote",
    description: "Get live same-chain or cross-chain swap quotes via LI.FI and other verified DEX aggregators, with the official integrator fee embedded and disclosed. Read-only; nothing is signed or sent, and no private keys are needed.",
    inputSchema: swapShape,
  }, async (args) => {
    try { return ok(stripInternal(await getSwapQuote(args))); } catch (e) { return fail(e); }
  });

  server.registerTool("build_unsigned_swap_tx", {
    title: "Build unsigned swap",
    description: "Build a non-custodial unsigned swap payload (EVM transaction, Solana serialized transaction, TON internal message, or CoW EIP-712 order, including LI.FI cross-chain swaps) for the caller's own wallet to review, sign and broadcast. This server never signs, holds keys, or broadcasts.",
    inputSchema: swapShape,
  }, async (args) => {
    try { return ok(await buildUnsignedSwapTx(args)); } catch (e) { return fail(e); }
  });

  return server;
}

function isEntry() {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
}
if (isEntry()) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
