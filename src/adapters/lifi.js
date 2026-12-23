// LI.FI adapter.
// The integrator "fee" parameter pays the fee wallet configured for a registered integrator in the LI.FI Portal,
// so it is NOT used here. Instead we use "distributionFees", which LI.FI documents as payable to explicit receiver
// addresses supplied per request and sendable without integrator/fee (verified live: feeCosts contains a
// "Distributions" entry naming the receiver, and the receiver appears in transactionRequest.data).
// No API key, no registration, no KYC. LI.FI charges its own fixed fee separately.
//
// Cross-chain: when req.toChain differs from req.chain, fromChain/toChain are different LI.FI chain keys and LI.FI
// returns a bridge (+swap) route. The distribution fee is collected on the SOURCE chain, so the receiver is the
// source-chain fee recipient (EVM address for EVM sources, Solana address for Solana sources).
//
// The keyless GET /quote endpoint has a small quota. When it answers HTTP 429, the adapter falls back to the keyless
// two-call flow POST /advanced/routes (+ POST /advanced/stepTransaction for the unsigned transaction), which accepts
// the same distributionFees entries as options.distributionFees.
import { CHAINS } from "../config.js";
import { httpJson } from "../http.js";

const BASE = "https://li.quest/v1";

export function lifiChainKey(chain) {
  const c = CHAINS[chain];
  if (!c) throw new Error("Unknown chain: " + chain);
  return c.family === "solana" ? "SOL" : String(c.chainId);
}

function is429(e) { return e?.status === 429 || /HTTP 429/.test(String(e?.message)); }

function feeEvidence(est, req) {
  const dist = (est.feeCosts || []).find((f) => f.name === "Distributions");
  const recips = dist?.feeSplit?.recipients || [];
  const verified = req.feeBps > 0
    ? !!dist && recips.some((r) => String(r.walletAddress).toLowerCase() === req.feeRecipient.toLowerCase())
    : null;
  return {
    bps: req.feeBps,
    recipient: req.feeBps > 0 ? req.feeRecipient : null,
    chargedIn: "source token",
    amountRaw: dist?.amount ?? "0",
    verifiedInResponse: verified,
    responseEvidence: {
      distributions: dist ? { amount: dist.amount, percentage: dist.percentage, recipients: recips, lifiFee: dist.feeSplit?.lifiFee ?? null, integratorFee: dist.feeSplit?.integratorFee ?? null } : null,
      lifiFeeCosts: (est.feeCosts || []).filter((f) => f.name !== "Distributions").map((f) => ({ name: f.name, amount: f.amount, percentage: f.percentage })),
    },
  };
}

// LI.FI treats the wrapped-SOL mint as wSOL (an SPL token the wallet must already hold). Native SOL must be
// requested with the symbol "SOL" so the route wraps native lamports instead.
const WSOL_MINT = "So11111111111111111111111111111111111111112";
function lifiToken(req, chain, tok) {
  // Same-chain Solana keeps the wrapped-SOL mint (verified to build); cross-chain Solana sources need native "SOL".
  if (req.crossChain && CHAINS[chain]?.family === "solana" && tok.address === WSOL_MINT && (tok.native || tok.symbol === "SOL")) return "SOL";
  return tok.address;
}

function endpoints(req) {
  const toChain = req.toChain || req.chain;
  return { fromKey: lifiChainKey(req.chain), toKey: lifiChainKey(toChain), crossChain: toChain !== req.chain };
}

// Destination receiver. Same-family routes default to the sender; cross-family routes (EVM <-> Solana) need an
// address of the destination family, passed as recipient.
function toAddressFor(req) {
  const toChain = req.toChain || req.chain;
  const sameFamily = CHAINS[toChain].family === CHAINS[req.chain].family;
  if (req.recipient) return req.recipient;
  if (sameFamily) return req.sender || undefined;
  return undefined;
}

function fromStep(req, step, status, source) {
  const est = step.estimate || {};
  const cross = (step.includedSteps || []).find((s) => s.type === "cross");
  return {
    router: "lifi",
    httpStatus: status,
    source,
    amountInRaw: est.fromAmount ?? step.action?.fromAmount,
    amountOutRaw: est.toAmount,
    amountOutMinRaw: est.toAmountMin,
    fee: feeEvidence(est, req),
    tool: cross?.tool || step.tool,
    executionDurationSec: est.executionDuration ?? null,
    approvalSpender: req.from.native ? null : (est.approvalAddress || null),
    placeholderSender: !req.sender,
    toAddress: step.action?.toAddress ?? null,
    raw: step,
  };
}

async function routesRequest(req) {
  const { fromKey, toKey } = endpoints(req);
  const body = {
    fromChainId: fromKey === "SOL" ? "SOL" : Number(fromKey),
    toChainId: toKey === "SOL" ? "SOL" : Number(toKey),
    fromTokenAddress: lifiToken(req, req.chain, req.from),
    toTokenAddress: lifiToken(req, req.toChain || req.chain, req.to),
    fromAmount: req.amountRaw,
    fromAddress: req.sender || req.feeRecipient,
    options: { slippage: (req.slippageBps ?? 50) / 10000, order: "RECOMMENDED" },
  };
  const toAddress = toAddressFor(req);
  if (toAddress) body.toAddress = toAddress;
  if (req.feeBps > 0) body.options.distributionFees = [{ receiver: req.feeRecipient, percentage: req.feeBps / 10000 }];
  const { status, json } = await httpJson(`${BASE}/advanced/routes`, { method: "POST", body, timeoutMs: 40000 });
  const routes = json.routes || [];
  if (!routes.length) throw new Error("LI.FI: no routes returned");
  const sorted = [...routes].sort((a, b) => (BigInt(b.toAmount) > BigInt(a.toAmount) ? 1 : BigInt(b.toAmount) < BigInt(a.toAmount) ? -1 : 0));
  const recommended = routes.find((r) => (r.tags || []).includes("RECOMMENDED"));
  return { status, ordered: recommended ? [recommended, ...sorted.filter((r) => r !== recommended)] : sorted };
}

async function quoteViaRoutes(req, buildTx) {
  const { status, ordered } = await routesRequest(req);
  if (!buildTx) {
    // Quote only: /advanced/routes steps carry the estimate but no transaction payload.
    const r = ordered[0];
    const step = { ...r.steps[0] };
    if (!step.estimate?.toAmount) step.estimate = { ...(step.estimate || {}), toAmount: r.toAmount, toAmountMin: r.toAmountMin, fromAmount: r.fromAmount };
    return fromStep(req, step, status, "advanced/routes");
  }
  let lastErr = null;
  for (const r of ordered.slice(0, 4)) {
    try {
      const res = await httpJson(`${BASE}/advanced/stepTransaction`, { method: "POST", body: r.steps[0], timeoutMs: 40000 });
      if (res.json?.transactionRequest?.data) return fromStep(req, res.json, res.status, "advanced/routes+stepTransaction");
      lastErr = new Error("LI.FI: stepTransaction returned no transaction");
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("LI.FI: could not build a transaction for any route");
}

export const lifi = {
  id: "lifi",
  name: "LI.FI (distributionFees)",
  family: "evm+solana",
  fee: {
    mechanism: "distributionFees[0][receiver] + distributionFees[0][percentage] on /quote (integrator 'fee' needs Portal registration and is not used)",
    payout: "EVM: forwarded on-chain by the FeeForwarder in the same transaction. Solana: per-receiver transfer instructions.",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: "EVM: no. Solana: quote lists Rent Exemption Deposit entries (included: false); whether the receiver token account rent is charged is unverified",
    directToRecipient: true,
    crossChain: "Supported between EVM chains and Solana via LI.FI bridges; the distribution fee is charged on the source chain and paid to the source-chain fee recipient.",
    note: "Public (keyless) LI.FI access is rate limited; on HTTP 429 from /quote the adapter falls back to POST /advanced/routes.",
  },
  supports(chain) { return CHAINS[chain]?.routers.includes("lifi"); },

  async quote(req) {
    const { fromKey, toKey } = endpoints(req);
    // fromAddress only shapes the returned transaction; for quotes fall back to the fee recipient as a placeholder.
    const fromAddress = req.sender || req.feeRecipient;
    const qs = new URLSearchParams({
      fromChain: fromKey, toChain: toKey,
      fromToken: lifiToken(req, req.chain, req.from), toToken: lifiToken(req, req.toChain || req.chain, req.to),
      fromAmount: req.amountRaw, fromAddress,
      slippage: String((req.slippageBps ?? 50) / 10000),
    });
    const toAddress = toAddressFor(req);
    if (toAddress && toAddress !== fromAddress) qs.set("toAddress", toAddress);
    if (req.feeBps > 0) {
      qs.set("distributionFees[0][receiver]", req.feeRecipient);
      qs.set("distributionFees[0][percentage]", String(req.feeBps / 10000));
    }
    let status, json;
    try {
      ({ status, json } = await httpJson(`${BASE}/quote?${qs}`));
    } catch (e) {
      if (is429(e)) {
        try { return await quoteViaRoutes(req, false); }
        catch (e2) { if (is429(e2)) throw e; throw e2; }
      }
      throw e;
    }
    if (!json.estimate) throw new Error("LI.FI: no estimate");
    return fromStep(req, json, status, "quote");
  },

  async build(req, quote) {
    let q = quote.raw;
    let httpStatus = quote.httpStatus;
    let approvalSpender = quote.approvalSpender;
    if (!q?.transactionRequest?.data) {
      // Quote came from /advanced/routes (no transaction payload): populate it, trying alternative routes on failure.
      const fresh = await quoteViaRoutes(req, true);
      q = fresh.raw;
      httpStatus = fresh.httpStatus;
      approvalSpender = fresh.approvalSpender;
    }
    const tx = q.transactionRequest;
    if (CHAINS[req.chain].family === "solana") {
      if (!tx?.data) throw new Error("LI.FI: quote has no Solana transaction");
      return {
        httpStatus,
        type: "solana_versioned_transaction",
        unsigned: true,
        transaction: { serializedBase64: tx.data, svmTransactionVersion: tx.svmTransactionVersion ?? null },
        minAmountOutRaw: q.estimate?.toAmountMin ?? null,
        note: "Deserialize, sign with the user's Solana wallet and broadcast. Built for sender " + req.sender + "." + (req.crossChain ? " After broadcast, track the bridge with check_swap_status." : ""),
      };
    }
    if (!tx) throw new Error("LI.FI: quote has no transactionRequest");
    return {
      httpStatus,
      type: "evm_transaction",
      unsigned: true,
      transaction: { chainId: tx.chainId, from: tx.from, to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0).toString(), gasLimit: tx.gasLimit ? BigInt(tx.gasLimit).toString() : undefined, gasPrice: tx.gasPrice ? BigInt(tx.gasPrice).toString() : undefined },
      minAmountOutRaw: q.estimate?.toAmountMin ?? null,
      feeRecipientInCalldata: req.feeBps > 0 ? tx.data.toLowerCase().includes(req.feeRecipient.slice(2).toLowerCase()) : null,
      approval: approvalSpender && !req.from.native ? { token: req.from.address, spender: approvalSpender, amountRaw: req.amountRaw } : null,
      ...(req.crossChain ? { note: "Sign on the source chain with the user's wallet. If the input token is not native, approve the spender first. Track delivery with check_swap_status using the broadcast tx hash." } : {}),
    };
  },
};

// Read-only transfer status via the public LI.FI status endpoint (no API key).
export async function lifiStatus({ txHash, fromChain, toChain, bridge }) {
  if (!txHash || typeof txHash !== "string") throw new Error("txHash is required");
  const qs = new URLSearchParams({ txHash: txHash.trim() });
  if (fromChain) qs.set("fromChain", fromChain);
  if (toChain) qs.set("toChain", toChain);
  if (bridge) qs.set("bridge", bridge);
  try {
    const { json } = await httpJson(`${BASE}/status?${qs}`);
    const side = (s) => s ? {
      txHash: s.txHash ?? null, txLink: s.txLink ?? null, chainId: s.chainId ?? null,
      token: s.token ? { symbol: s.token.symbol, address: s.token.address, decimals: s.token.decimals } : null,
      amount: s.amount ?? null, amountUSD: s.amountUSD ?? null,
      timestamp: s.timestamp ? new Date(s.timestamp * 1000).toISOString() : null,
    } : null;
    return {
      txHash, status: json.status ?? null, substatus: json.substatus ?? null, substatusMessage: json.substatusMessage ?? null,
      tool: json.tool ?? null, transactionId: json.transactionId ?? null,
      sending: side(json.sending), receiving: side(json.receiving),
      fromAddress: json.fromAddress ?? null, toAddress: json.toAddress ?? null,
      explorerLink: json.lifiExplorerLink ?? null,
      done: json.status === "DONE",
      readOnly: true,
    };
  } catch (e) {
    if (e?.status === 404) {
      return { txHash, status: "NOT_FOUND", substatus: null, substatusMessage: String(e.body?.message || "Transaction not found"), done: false, readOnly: true, hint: "The transaction may not be indexed yet; retry in 30-60 seconds. Pass fromChain/toChain to narrow the lookup." };
    }
    throw e;
  }
}
