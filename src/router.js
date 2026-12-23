// Best-quote router across verified adapters.
import {
  CHAINS, TOKENS, normalizeChain, resolveToken, parseFeeBps, toBaseUnits, fromBaseUnits, feeRecipientFor,
} from "./config.js";
import { paraswap } from "./adapters/paraswap.js";
import { kyberswap } from "./adapters/kyberswap.js";
import { lifi } from "./adapters/lifi.js";
import { cowswap } from "./adapters/cow.js";
import { stonfi } from "./adapters/stonfi.js";
import { jupiter } from "./adapters/jupiter.js";
import { cetus } from "./adapters/cetus.js";

export const ADAPTERS = { paraswap, kyberswap, lifi, cowswap, stonfi, jupiter, cetus };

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
    routers: c.routers.map((id) => {
      const a = ADAPTERS[id];
      return { id, name: a.name, optIn: !!a.optIn, quoteOnly: !!a.quoteOnly, fee: a.fee };
    }),
    status: c.routers.length ? "live" : "quote available from third parties, integrator fee not integrated",
  }));
}

function prepare(input) {
  const chain = normalizeChain(input.chain);
  const from = resolveToken(chain, input.from ?? input.fromToken);
  const to = resolveToken(chain, input.to ?? input.toToken);
  if (from.address === to.address) throw new Error("from and to tokens must differ");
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
  return {
    chain, from, to, amountRaw, feeBps,
    feeRecipient: feeRecipientFor(chain),
    sender: input.sender || input.fromAddress || undefined,
    recipient: input.recipient || undefined,
    slippageBps,
    stonV1Only: input.stonV1Only,
    jupiterFeeAccount: input.jupiterFeeAccount,
  };
}

function selectAdapters(chain, input) {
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
    ...(q.gasEstimate ? { gasEstimate: q.gasEstimate } : {}),
    ...(q.approvalSpender !== undefined ? { approvalSpender: q.approvalSpender } : {}),
  };
}

export async function getSwapQuote(input) {
  const req = prepare(input);
  const adapters = selectAdapters(req.chain, input);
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
    const e = new Error(`All routers failed for ${req.chain}: ${errors.map((x) => x.router + ": " + x.error).join(" | ")}`);
    e.errors = errors;
    throw e;
  }
  quotes.sort((a, b) => (BigInt(b.amountOutRaw) > BigInt(a.amountOutRaw) ? 1 : BigInt(b.amountOutRaw) < BigInt(a.amountOutRaw) ? -1 : 0));
  return {
    chain: req.chain,
    from: { symbol: req.from.symbol, address: req.from.address, decimals: req.from.decimals },
    to: { symbol: req.to.symbol, address: req.to.address, decimals: req.to.decimals },
    feeBps: req.feeBps,
    feePercent: req.feeBps / 100,
    feeRecipient: req.feeBps ? req.feeRecipient : null,
    best: normalizeQuote(req, quotes[0]),
    quotes: quotes.map((q) => normalizeQuote(req, q)),
    errors,
    nonCustodial: true,
    _req: req,
    _rawBest: quotes[0],
  };
}

export async function buildUnsignedSwapTx(input) {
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
      built = await adapter.build(req, q);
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
    nonCustodial: true,
    custodyNote: "SwapRoute never holds keys or funds. Sign and broadcast this payload with your own wallet.",
  };
}

export function stripInternal(obj) {
  const { _req, _rawBest, ...rest } = obj;
  return rest;
}
