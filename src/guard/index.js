// Drain guard entry point: verifies an unsigned swap built by any adapter before it is returned to the caller.
import { CHAINS } from "../config.js";
import { checkLifiEvmTx, checkKyberTx, checkParaswapTx, checkCowOrder } from "./evm.js";
import { checkSolanaLifiTx } from "./solana.js";
import { checkCetusKind } from "./sui.js";
import { checkStonfiMessage } from "./ton.js";
import { createRequire } from "node:module";

// Byte-identical copy of the cross-chain web page guard (cross-chain/cross-chain-swap.js).
const acrossSite = createRequire(import.meta.url)("./across-site.cjs");
const ACROSS_PERIPHERY = "0x97ccdbea4632140639ad5ea9b944aa034eb15fd4";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58ToHex32(s) {
  let n = 0n;
  const str = String(s || "");
  for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) return ""; n = n * 58n + BigInt(v); }
  let h = n.toString(16);
  if (h.length % 2) h = "0" + h;
  let zeros = 0;
  for (const ch of str) { if (ch === "1") zeros++; else break; }
  const full = "00".repeat(zeros) + (n === 0n ? "" : h);
  return full.length <= 64 ? full.padStart(64, "0") : "";
}

export async function guardBuiltSwap(req, routerId, built) {
  const fromFam = CHAINS[req.chain].family;
  const toChain = req.toChain || req.chain;
  const toFam = CHAINS[toChain].family;
  const sameFamily = fromFam === toFam;
  const recipient = req.recipient || (sameFamily ? req.sender : null);
  const base = { user: req.sender, recipient: recipient || req.sender, fromToken: req.from.address, toToken: req.to.address, amountRaw: req.amountRaw, feeRecipient: req.feeBps > 0 ? req.feeRecipient : null };
  let res;
  if (routerId === "lifi" && fromFam === "evm") {
    const destBytes = toFam === "solana" && recipient ? base58ToHex32(recipient) : "";
    res = checkLifiEvmTx(built.transaction, built.approval?.spender, { ...base, fromChainId: CHAINS[req.chain].chainId, toChainId: toFam === "solana" ? "1151111081099710" : String(CHAINS[toChain].chainId), toFamily: toFam, destBytes });
  } else if (routerId === "lifi" && fromFam === "solana") {
    if (toFam === "evm") {
      const { solanaTxContainsEvmRecipient } = await import("../adapters/lifi.js");
      let found = false;
      try { found = !!req.recipient && await solanaTxContainsEvmRecipient(built.transaction.serializedBase64, req.recipient); } catch { found = false; }
      if (!found) return { ok: false, why: "destination-recipient-not-encoded" };
    } else if (toFam !== "solana") return { ok: false, why: "unsupported-destination" };
    res = await checkSolanaLifiTx(built.transaction.serializedBase64, {
      user: req.sender, fromMint: req.from.address, fromNative: !!req.from.native || req.from.address === "11111111111111111111111111111111",
      amountRaw: req.amountRaw, sameChain: toFam === "solana", toMint: req.to.address, toNative: !!req.to.native, recipient,
    });
  } else if (routerId === "across") res = checkAcrossBuilt(req, built);
  else if (routerId === "kyberswap") res = checkKyberTx(built.transaction, built.approval?.spender, base);
  else if (routerId === "paraswap") res = checkParaswapTx(built.transaction, built.approval?.spender, base);
  else if (routerId === "cowswap") res = checkCowOrder(built.order, base);
  else if (routerId === "cetus") res = await checkCetusKind(built.transaction.transactionKindBase64, base);
  else if (routerId === "stonfi") res = checkStonfiMessage(built.message, { ...base, fromNative: req.from.address === "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c" || req.from.symbol === "TON" });
  else res = { ok: false, why: "no-verifier" };
  return res;
}

// Across: re-run the website's drain guard on the returned unsigned transaction and on the locally built approval.
function checkAcrossBuilt(req, built) {
  try {
    const site = acrossSite;
    const key = (chain, tok) => {
      const c = site.CHAINS[chain];
      if (!c) return null;
      const a = String(tok.address || "").toLowerCase();
      for (const [k, [addr]] of Object.entries(c.tokens)) {
        if (k === "ETH") { if (tok.native || a === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" || a === addr) return "ETH"; }
        else if (a === addr) return k;
      }
      return null;
    };
    const fk = key(req.chain, req.from), tk = key(req.toChain, req.to);
    if (!fk || !tk) return { ok: false, why: "across-token" };
    if (!req.sender || !/^0x[0-9a-fA-F]{40}$/.test(req.sender)) return { ok: false, why: "across-sender" };
    if (req.recipient && String(req.recipient).toLowerCase() !== String(req.sender).toLowerCase()) return { ok: false, why: "across-recipient" };
    if (req.feeBps !== 25) return { ok: false, why: "across-fee-bps" };
    if (String(req.feeRecipient || "").toLowerCase() !== "0xa22bbf67c85264e2606e133315858f9567deff8d") return { ok: false, why: "across-fee-recipient" };
    const q = { fromChain: req.chain, toChain: req.toChain, fromToken: fk, toToken: tk, amountRaw: String(req.amountRaw) };
    const x = site.buildExpect(q, req.sender);
    const t = built.transaction || {};
    if (Number(t.chainId) !== x.src.id) return { ok: false, why: "across-chainid" };
    if (String(t.from || "").toLowerCase() !== String(req.sender).toLowerCase()) return { ok: false, why: "across-from" };
    const tx = { to: String(t.to || "").toLowerCase(), data: String(t.data || "").toLowerCase(), value: t.value === undefined || t.value === null || t.value === "" ? "0" : BigInt(t.value).toString() };
    const originSwap = fk !== tk && tx.data.slice(0, 10) === "0x110560ad";
    x.spender = originSwap ? ACROSS_PERIPHERY : x.src.spoke;
    const g = site.guardRoute(tx, x, q);
    if (!g.ok) return { ok: false, why: "across-" + g.why };
    if (req.from.native) {
      if (built.approval) return { ok: false, why: "across-unexpected-approval" };
    } else {
      const ap = built.approval;
      if (!ap || !ap.transaction) return { ok: false, why: "across-approval-missing" };
      if (String(ap.spender || "").toLowerCase() !== String(x.spender).toLowerCase()) return { ok: false, why: "across-approval-spender" };
      if (String(ap.amountRaw) !== String(req.amountRaw)) return { ok: false, why: "across-approval-amount" };
      const at = ap.transaction;
      if (Number(at.chainId) !== x.src.id) return { ok: false, why: "across-approval-chainid" };
      if (!site.guardApproval({ to: at.to, data: at.data, value: at.value }, x, false)) return { ok: false, why: "across-approval" };
    }
    return { ok: true };
  } catch (e) { return { ok: false, why: "across-decode" }; }
}
