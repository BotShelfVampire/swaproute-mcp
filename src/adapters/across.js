// Across adapter (cross-chain EVM -> EVM only).
// Uses the public Across swap API (https://app.across.to/api/swap/approval), the same endpoint as the
// SwapRoute cross-chain web page (https://botshelfvampire.github.io/cross-chain/). The 0.25% SwapRoute fee is
// requested with appFee=0.0025 and appFeeRecipient = the EVM fee recipient; Across pays it on the destination
// chain through the pinned MulticallHandler instructions.
// Every unsigned transaction returned here is decoded by the website's own Across calldata drain guard
// (src/guard/across-site.cjs, a byte-identical copy of cross-chain/cross-chain-swap.js): pinned target per chain,
// depositor = sender, input token and amount = entered, value = amount for native and 0 for tokens, destination
// chain and output token = selected, recipient = pinned MulticallHandler, handler calls = expected 0.25% fee
// payment plus drains to the sender plus the event emitter. Unknown selectors or trailing data are refused.
// The token approval is built locally for exactly the entered amount (Across's own approvalTxns are unlimited and
// are never returned), and checked by the same guard's approval check.
// Non-custodial: only unsigned payloads are returned; nothing is signed or sent.
import { createRequire } from "node:module";
import { CHAINS, NATIVE_EVM } from "../config.js";
import { httpJson } from "../http.js";

const require = createRequire(import.meta.url);
export const acrossSite = require("../guard/across-site.cjs");

const API = "https://app.across.to/api/swap/approval";
const PERIPHERY = "0x97ccdbea4632140639ad5ea9b944aa034eb15fd4";
const PLACEHOLDER = "0x0000000000000000000000000000000000000001";
export const ACROSS_CHAINS = Object.keys(acrossSite.CHAINS);

const lc = (a) => String(a || "").toLowerCase();
const pad32 = (h) => String(h).replace(/^0x/, "").toLowerCase().padStart(64, "0");

// Maps an MCP token (symbol or raw address, native sentinel) to the website token key (USDC, USDT, ETH) on that chain.
export function acrossTokenKey(chain, tok) {
  const c = acrossSite.CHAINS[chain];
  if (!c) return null;
  const a = lc(tok.address);
  for (const [k, [addr]] of Object.entries(c.tokens)) {
    if (k === "ETH") { if (tok.native || a === lc(NATIVE_EVM) || a === addr) return "ETH"; }
    else if (a === addr) return k;
    // The MCP registry lists an invalid Avalanche USDT address; accept the symbol so the site's pinned address is used.
    else if (tok.symbol === k) return k;
  }
  return null;
}

export function acrossEligible(req) {
  if (!req.crossChain) return { ok: false, why: "Across is used for cross-chain routes only" };
  for (const c of [req.chain, req.toChain]) {
    if (CHAINS[c].family !== "evm" || !acrossSite.CHAINS[c]) return { ok: false, why: `Across routes are EVM to EVM only; ${c} is not an Across chain` };
  }
  if (req.feeBps !== 25) return { ok: false, why: "Across routes carry the fixed 0.25% (25 bps) SwapRoute fee; use feeBps 25 or router lifi" };
  const fk = acrossTokenKey(req.chain, req.from);
  const tk = acrossTokenKey(req.toChain, req.to);
  if (!fk) return { ok: false, why: `Across routes support USDC, USDT and ETH on ${req.chain}; ${req.from.symbol || req.from.address} is not supported` };
  if (!tk) return { ok: false, why: `Across routes support USDC, USDT and ETH on ${req.toChain}; ${req.to.symbol || req.to.address} is not supported` };
  if (req.sender && !/^0x[0-9a-fA-F]{40}$/.test(req.sender)) return { ok: false, why: "sender must be an EVM address" };
  if (req.recipient && (!req.sender || lc(req.recipient) !== lc(req.sender))) return { ok: false, why: "Across routes deliver to the sender's own wallet on the destination chain; a different recipient is not supported (use router lifi)" };
  return { ok: true, fromKey: fk, toKey: tk };
}

function expectFor(req, el, user) {
  const q = { fromChain: req.chain, toChain: req.toChain, fromToken: el.fromKey, toToken: el.toKey, amountRaw: req.amountRaw };
  return { q, x: acrossSite.buildExpect(q, user) };
}

async function fetchAcross(req, el, user) {
  const src = acrossSite.CHAINS[req.chain], dst = acrossSite.CHAINS[req.toChain];
  const p = new URLSearchParams({
    tradeType: "exactInput", amount: String(req.amountRaw),
    inputToken: src.tokens[el.fromKey][0], outputToken: dst.tokens[el.toKey][0],
    originChainId: String(src.id), destinationChainId: String(dst.id),
    depositor: user, recipient: user, appFee: "0.0025", appFeeRecipient: req.feeRecipient,
  });
  const { status, json } = await httpJson(`${API}?${p}`, { timeoutMs: 30000 });
  if (!json?.swapTx?.data) throw new Error("Across: no route returned" + (json?.message ? " (" + String(json.message).slice(0, 120) + ")" : ""));
  const crossAsset = el.fromKey !== el.toKey;
  const type = json.crossSwapType;
  if (crossAsset ? (type !== "anyToBridgeable" && type !== "bridgeableToAny") : type !== "bridgeableToBridgeable") throw new Error("Across: unexpected route type " + type);
  if (String(json.inputAmount) !== String(req.amountRaw)) throw new Error("Across: response input amount differs from the entered amount");
  if (Number(json.swapTx.chainId) !== src.id) throw new Error("Across: response chain differs from the source chain");
  if (lc(json.inputToken?.address) !== lc(src.tokens[el.fromKey][0]) || lc(json.outputToken?.address) !== lc(dst.tokens[el.toKey][0])) throw new Error("Across: response tokens differ from the requested tokens");
  return { status, json };
}

function pct(v) { try { return Number(v) / 1e16; } catch { return null; } }

export const across = {
  id: "across",
  name: "Across",
  fee: "0.25% SwapRoute fee (appFee 0.0025, paid on the destination chain to the EVM fee recipient) plus the Across bridge fee",
  crossChainOnly: true,

  async quote(req) {
    const el = acrossEligible(req);
    if (!el.ok) throw new Error("Across: " + el.why);
    const user = req.sender || PLACEHOLDER;
    const { status, json } = await fetchAcross(req, el, user);
    const { q, x } = expectFor(req, el, user);
    // Decode the quote's transaction too, so a tampered quote is never ranked as best.
    x.spender = el.fromKey !== el.toKey && lc(json.swapTx.data).slice(0, 10) === "0x110560ad" ? PERIPHERY : x.src.spoke;
    const tx = { to: lc(json.swapTx.to), data: lc(json.swapTx.data), value: json.swapTx.value ? BigInt(json.swapTx.value).toString() : "0" };
    const g = acrossSite.guardRoute(tx, x, q);
    if (!g.ok) throw new Error("Across: quote transaction refused by the drain guard (" + g.why + ")");
    const out = String(json.expectedOutputAmount);
    if (!/^\d+$/.test(out) || BigInt(out) <= 0n) throw new Error("Across: no output amount");
    const det = json.fees?.total?.details || {};
    const app = det.app || {};
    const appToFee = lc(app.recipient || req.feeRecipient) === lc(req.feeRecipient);
    return {
      router: "across",
      httpStatus: status,
      amountInRaw: String(req.amountRaw),
      amountOutRaw: out,
      amountOutMinRaw: json.minOutputAmount ? String(json.minOutputAmount) : null,
      tool: "across",
      executionDurationSec: json.expectedFillTime ?? null,
      approvalSpender: req.from.native ? null : x.spender,
      fee: {
        bps: 25,
        recipient: req.feeRecipient,
        chargedIn: "destination token",
        amountRaw: g.fee !== undefined ? g.fee.toString() : null,
        verifiedInResponse: app.amount !== undefined ? BigInt(app.amount) > 0n && appToFee : null,
        responseEvidence: {
          appFee: app.amount !== undefined ? { amount: app.amount, pct: pct(app.pct) } : null,
          bridgeFee: det.bridge ? { amount: det.bridge.amount, pct: pct(det.bridge.pct) } : null,
          totalPct: pct(json.fees?.total?.pct),
        },
        drainGuardQuoteCheck: "passed",
      },
      raw: json,
      _el: el,
    };
  },

  async build(req, quote) {
    if (!req.sender) throw new Error("sender (user wallet address) is required to build a transaction");
    const el = acrossEligible(req);
    if (!el.ok) throw new Error("Across: " + el.why);
    // Fresh quote bound to the real sender (the deposit encodes the depositor).
    const { status, json } = await fetchAcross(req, el, req.sender);
    const { q, x } = expectFor(req, el, req.sender);
    const originSwap = el.fromKey !== el.toKey && lc(json.swapTx.data).slice(0, 10) === "0x110560ad";
    x.spender = originSwap ? PERIPHERY : x.src.spoke;
    const tx = { to: lc(json.swapTx.to), data: lc(json.swapTx.data), value: json.swapTx.value ? BigInt(json.swapTx.value).toString() : "0" };
    const g = acrossSite.guardRoute(tx, x, q);
    if (!g.ok) throw new Error("Across: unsigned transaction refused by the drain guard (" + g.why + ")");
    let approval = null, approvalTx = null;
    if (!req.from.native) {
      const data = "0x095ea7b3" + pad32(x.spender) + BigInt(req.amountRaw).toString(16).padStart(64, "0");
      approvalTx = { chainId: CHAINS[req.chain].chainId, from: req.sender, to: x.srcToken, data, value: "0" };
      if (!acrossSite.guardApproval(approvalTx, x, false)) throw new Error("Across: approval refused by the drain guard");
      approval = { token: x.srcToken, spender: x.spender, amountRaw: String(req.amountRaw), transaction: approvalTx, note: "Approve exactly the entered amount. Across's own approval transactions are unlimited and are not used." };
    }
    return {
      httpStatus: status,
      type: "evm_transaction",
      unsigned: true,
      transaction: { chainId: CHAINS[req.chain].chainId, from: req.sender, to: tx.to, data: tx.data, value: tx.value },
      amountOutRaw: String(json.expectedOutputAmount),
      minAmountOutRaw: json.minOutputAmount ? String(json.minOutputAmount) : null,
      feeRecipientInCalldata: tx.data.includes(lc(req.feeRecipient).slice(2)),
      approval,
      drainGuardDetail: { guard: "across-site", outputAmountBeforeFeeRaw: g.outputAmount !== undefined ? g.outputAmount.toString() : null, feeRaw: g.fee !== undefined ? g.fee.toString() : null },
      note: "Sign on the source chain with your own wallet. If the input token is not native, approve the spender first (exact amount). The output arrives in your own wallet on the destination chain.",
    };
  },
};
