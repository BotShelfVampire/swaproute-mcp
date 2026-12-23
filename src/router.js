// Best-quote router across verified adapters.
import {
  CHAINS, TOKENS, normalizeChain, resolveToken, parseFeeBps, toBaseUnits, fromBaseUnits, feeRecipientFor,
} from "./config.js";
import { paraswap } from "./adapters/paraswap.js";
import { kyberswap } from "./adapters/kyberswap.js";
import { lifi, lifiStatus, lifiChainKey } from "./adapters/lifi.js";
import { cowswap } from "./adapters/cow.js";
import { stonfi } from "./adapters/stonfi.js";
import { jupiter } from "./adapters/jupiter.js";
import { cetus } from "./adapters/cetus.js";
import { guardBuiltSwap } from "./guard/index.js";
import { across, acrossEligible } from "./adapters/across.js";

export const ADAPTERS = { paraswap, kyberswap, lifi, across, cowswap, stonfi, jupiter, cetus };

// Chains LI.FI can bridge between (cross-chain routes).
export const CROSS_CHAIN_CHAINS = Object.keys(CHAINS).filter((n) => CHAINS[n].routers.includes("lifi"));

// Protocols evaluated but not integrated for fee routing (kept here so the matrix is explicit).
export const NOT_INTEGRATED = {};
export function listSupportedChains() {
  return Object.entries(CHAINS).map(([name, c]) => ({
    chain: name,
    family: c.family,
    chainId: c.chainId ?? null,
    nativeToken: c.native,
    tokens: Object.keys(TOKENS[name] || {}),
    feeRecipient: feeRecipientFor(name),
    crossChain: c.routers.includes("lifi")
      ? { supported: true, via: c.family === "evm" ? ["across", "lifi"] : ["lifi"], destinations: CROSS_CHAIN_CHAINS.filter((d) => d !== name) }
      : { supported: false, reason: "Cross-chain routes use LI.FI, which is not integrated for this chain" },
    routers: c.routers.map((id) => {
      const a = ADAPTERS[id];
      return { id, name: a.name, optIn: !!a.optIn, quoteOnly: !!a.quoteOnly, fee: a.fee };
    }),
    status: c.routers.length ? "live" : "quote available from third parties, integrator fee not integrated",
  }));
}

function prepare(input) {
  const chain = normalizeChain(input.chain);
  const toChainInput = input.toChain ?? input.to_chain;
  const toChain = toChainInput === undefined || toChainInput === null || toChainInput === "" ? chain : normalizeChain(toChainInput);
  const crossChain = toChain !== chain;
  const from = resolveToken(chain, input.from ?? input.fromToken);
  // The output token is resolved on the destination chain (symbols map to that chain's contract address).
  const to = resolveToken(toChain, input.to ?? input.toToken);
  if (!crossChain && from.address === to.address) throw new Error("from and to tokens must differ");
  if (crossChain) {
    for (const c of [chain, toChain]) {
      if (!CHAINS[c].routers.includes("lifi")) throw new Error(`Cross-chain swaps need LI.FI on both chains; ${c} is not supported for cross-chain. Cross-chain chains: ${CROSS_CHAIN_CHAINS.join(", ")}`);
    }
    if (input.router && !["lifi", "across"].includes(String(input.router).toLowerCase())) throw new Error(`Cross-chain swaps are routed via LI.FI or Across; router "${input.router}" is same-chain`);
  }
  const feeBps = input.noFee ? 0 : parseFeeBps(input.feeBps);
  let amountRaw;
  if (input.amountRaw !== undefined && input.amountRaw !== null && input.amountRaw !== "") {
    if (!/^\d+$/.test(String(input.amountRaw))) throw new Error("amountRaw must be an integer in base units");
    amountRaw = String(input.amountRaw);
  } else {
    if (input.amount === undefined || input.amount === null || input.amount === "") throw new Error("amount is required");
    amountRaw = toBaseUnits(input.amount, from.decimals);
  }
  if (BigInt(amountRaw) <= 0n) throw new Error("amount must be positive");
  const slippageBps = input.slippageBps === undefined || input.slippageBps === "" ? undefined : Number(input.slippageBps);
  if (slippageBps !== undefined && (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 5000)) throw new Error("slippageBps must be an integer 1..5000");
  const recipient = input.recipient || undefined;
  if (recipient && crossChain) {
    const fam = CHAINS[toChain].family;
    if (fam === "evm" && !/^0x[0-9a-fA-F]{40}$/.test(recipient)) throw new Error(`recipient must be an EVM address on ${toChain}`);
    if (fam === "solana" && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(recipient)) throw new Error(`recipient must be a Solana address on ${toChain}`);
  }
  return {
    chain, toChain, crossChain, from, to, amountRaw, feeBps,
    // Distribution fee is collected on the source chain.
    feeRecipient: feeRecipientFor(chain),
    sender: input.sender || input.fromAddress || undefined,
    recipient,
    slippageBps,
    stonV1Only: input.stonV1Only,
    jupiterFeeAccount: input.jupiterFeeAccount,
  };
}

function selectAdapters(chain, input, crossChain, req) {
  if (crossChain) {
    const want = input.router ? String(input.router).toLowerCase() : null;
    if (want === "lifi") return [lifi];
    if (want === "across") return [across];
    // Across is offered when it can serve the route; otherwise LI.FI only (unchanged behaviour).
    return req && acrossEligible(req).ok ? [across, lifi] : [lifi];
  }
  const ids = CHAINS[chain].routers;
  if (input.router) {
    const want = String(input.router).toLowerCase();
    if (!ids.includes(want)) throw new Error(`Router "${input.router}" is not available on ${chain}. Available: ${ids.join(", ") || "none"}`);
    return [ADAPTERS[want]];
  }
  return ids.map((id) => ADAPTERS[id]).filter((a) => input.includeOptIn || !a.optIn);
}

function fmt(raw, tok) { return fromBaseUnits(raw, tok.decimals); }

function normalizeQuote(req, q) {
  return {
    router: q.router,
    amountIn: fmt(q.amountInRaw, req.from),
    amountInRaw: q.amountInRaw,
    amountOut: fmt(q.amountOutRaw, req.to),
    amountOutRaw: q.amountOutRaw,
    amountOutMinRaw: q.amountOutMinRaw ?? null,
    fee: q.fee,
    ...(q.tool ? { tool: q.tool } : {}),
    ...(q.executionDurationSec !== undefined && q.executionDurationSec !== null ? { executionDurationSec: q.executionDurationSec } : {}),
    ...(q.gasEstimate ? { gasEstimate: q.gasEstimate } : {}),
    ...(q.approvalSpender !== undefined ? { approvalSpender: q.approvalSpender } : {}),
  };
}

function routeHeader(req) {
  return {
    chain: req.chain,
    ...(req.crossChain ? { toChain: req.toChain, crossChain: true, routeType: "cross-chain bridge/swap via Across or LI.FI", destinationFamily: CHAINS[req.toChain].family } : { toChain: req.chain, crossChain: false }),
    from: { symbol: req.from.symbol, address: req.from.address, decimals: req.from.decimals, chain: req.chain },
    to: { symbol: req.to.symbol, address: req.to.address, decimals: req.to.decimals, chain: req.toChain },
  };
}

function needsDestinationRecipient(req) {
  return req.crossChain && !req.recipient && CHAINS[req.toChain].family !== CHAINS[req.chain].family;
}

export async function getSwapQuote(input) {
  const req = prepare(input);
  const adapters = selectAdapters(req.chain, input, req.crossChain, req);
  if (!adapters.length) {
    const ni = Object.values(NOT_INTEGRATED).find((x) => x.chain === req.chain);
    throw new Error(`No integrator-fee router is integrated for ${req.chain}. ${ni ? ni.reason : ""}`.trim());
  }
  const settled = await Promise.allSettled(adapters.map((a) => a.quote(req)));
  const quotes = [];
  const errors = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") quotes.push(s.value);
    else errors.push({ router: adapters[i].id, error: String(s.reason?.message || s.reason) });
  });
  if (!quotes.length) {
    const e = new Error(`All routers failed for ${req.chain}${req.crossChain ? " -> " + req.toChain : ""}: ${errors.map((x) => x.router + ": " + x.error).join(" | ")}`);
    e.errors = errors;
    throw e;
  }
  quotes.sort((a, b) => (BigInt(b.amountOutRaw) > BigInt(a.amountOutRaw) ? 1 : BigInt(b.amountOutRaw) < BigInt(a.amountOutRaw) ? -1 : 0));
  return {
    ...routeHeader(req),
    feeBps: req.feeBps,
    feePercent: req.feeBps / 100,
    feeRecipient: req.feeBps ? req.feeRecipient : null,
    best: normalizeQuote(req, quotes[0]),
    quotes: quotes.map((q) => normalizeQuote(req, q)),
    errors,
    ...(needsDestinationRecipient(req) ? { recipientNote: `Provide recipient (a ${CHAINS[req.toChain].family} address on ${req.toChain}) when building the unsigned transaction.` } : {}),
    nonCustodial: true,
    _req: req,
    _rawBest: quotes[0],
  };
}

export async function buildUnsignedSwapTx(input) {
  const pre = prepare(input);
  if (needsDestinationRecipient(pre)) throw new Error(`recipient is required for ${pre.chain} -> ${pre.toChain}: pass the ${CHAINS[pre.toChain].family} address that should receive the tokens on ${pre.toChain}`);
  const quoteRes = await getSwapQuote(input);
  const req = quoteRes._req;
  if (!req.sender) throw new Error("sender (user wallet address) is required to build an unsigned swap");
  // Re-quote the chosen adapters to obtain fresh raw route data, best output first.
  const order = quoteRes.quotes.map((q) => q.router);
  let built = null, used = null, lastErr = null;
  for (const id of order) {
    const adapter = ADAPTERS[id];
    if (adapter.quoteOnly) continue;
    try {
      const q = await adapter.quote(req);
      const candidate = await adapter.build(req, q);
      const guard = await guardBuiltSwap(req, id, candidate);
      if (!guard.ok) throw new Error(id + ": unsigned transaction refused by the drain guard (" + guard.why + "); it could move more than the entered amount or pay someone other than the recipient");
      built = { ...candidate, drainGuard: "passed" };
      used = q;
      break;
    } catch (e) { lastErr = e; }
  }
  if (!built) throw new Error(`Could not build an unsigned swap: ${lastErr ? lastErr.message : "no buildable router"}`);
  const { _req, _rawBest, ...quote } = quoteRes;
  return {
    ...quote,
    selectedRouter: used.router,
    selectedQuote: normalizeQuote(req, used),
    unsignedSwap: built,
    sender: req.sender,
    ...(req.crossChain ? {
      recipient: req.recipient || (CHAINS[req.toChain].family === CHAINS[req.chain].family ? req.sender : null),
      statusCheck: { tool: "check_swap_status", arguments: { txHash: "<source tx hash after broadcast>", fromChain: req.chain, toChain: req.toChain } },
    } : {}),
    nonCustodial: true,
    custodyNote: "SwapRoute never holds keys or funds. Sign and broadcast this payload with your own wallet.",
  };
}

// Read-only status of a broadcast LI.FI swap/bridge (same-chain or cross-chain).
export async function checkSwapStatus(input) {
  const txHash = input.txHash ?? input.hash;
  if (!txHash) throw new Error("txHash is required");
  const fromChain = input.fromChain ?? input.chain;
  const toChain = input.toChain;
  const from = fromChain ? normalizeChain(fromChain) : undefined;
  const to = toChain ? normalizeChain(toChain) : undefined;
  const res = await lifiStatus({
    txHash: String(txHash),
    fromChain: from ? lifiChainKey(from) : undefined,
    toChain: to ? lifiChainKey(to) : undefined,
    bridge: input.bridge,
  });
  return { ...res, fromChain: from ?? null, toChain: to ?? null, provider: "LI.FI status API (public, no API key)" };
}

export function stripInternal(obj) {
  const { _req, _rawBest, ...rest } = obj;
  return rest;
}
