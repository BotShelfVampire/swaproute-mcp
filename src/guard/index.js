// Drain guard entry point: verifies an unsigned swap built by any adapter before it is returned to the caller.
import { CHAINS } from "../config.js";
import { checkLifiEvmTx, checkKyberTx, checkParaswapTx, checkCowOrder } from "./evm.js";
import { checkSolanaLifiTx } from "./solana.js";
import { checkCetusKind } from "./sui.js";
import { checkStonfiMessage } from "./ton.js";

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
  } else if (routerId === "kyberswap") res = checkKyberTx(built.transaction, built.approval?.spender, base);
  else if (routerId === "paraswap") res = checkParaswapTx(built.transaction, built.approval?.spender, base);
  else if (routerId === "cowswap") res = checkCowOrder(built.order, base);
  else if (routerId === "cetus") res = await checkCetusKind(built.transaction.transactionKindBase64, base);
  else if (routerId === "stonfi") res = checkStonfiMessage(built.message, { ...base, fromNative: req.from.address === "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c" || req.from.symbol === "TON" });
  else res = { ok: false, why: "no-verifier" };
  return res;
}
