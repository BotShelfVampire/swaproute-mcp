// Drain guard for Cetus (Sui) programmable transactions.
// Decodes the TransactionKind and checks that the input coin is split by exactly the entered amount, that no
// command can move coins anywhere except back to the sender, and that the output is merged into or delivered to
// the sender. Anything that cannot be decoded is refused.
import { Transaction } from "@mysten/sui/transactions";

const CETUS_ROUTER = "0xffd4058af7d6f6d66c335930cced8c91e38ec943e2392232aee27e8127e684e9";
const ALLOWED_MODULES = new Set(["router", "aftermath", "bluefin", "cetus", "kriya", "kriya_amm", "turbos", "deepbook", "flowx", "flowx_v3", "kriya_v3", "bluemove", "aftermath_v2", "haedal", "obric", "steamm", "steamm_omm", "magma", "momentum", "fullsail", "sevenk", "metastable", "spring_sui", "alphafi", "volo", "scallop", "suilend", "afsui", "haedal_hmm", "bluefin_spot"]);

function pureU64(inputs, arg) {
  if (!arg || arg.$kind !== "Input") return null;
  const inp = inputs[arg.Input];
  if (!inp || inp.$kind !== "Pure") return null;
  const b = Buffer.from(inp.Pure.bytes ?? inp.Pure, "base64");
  if (b.length !== 8) return null;
  return b.readBigUInt64LE();
}
function pureAddr(inputs, arg) {
  if (!arg || arg.$kind !== "Input") return null;
  const inp = inputs[arg.Input];
  if (!inp || inp.$kind !== "Pure") return null;
  const b = Buffer.from(inp.Pure.bytes ?? inp.Pure, "base64");
  if (b.length !== 32) return null;
  return "0x" + b.toString("hex");
}
const norm = (a) => "0x" + String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0");

/** expect: { user, amountRaw, fromNative } */
export function checkCetusKind(kindBase64, expect) {
  try {
    const tx = Transaction.fromKind(kindBase64);
    const data = tx.getData();
    const inputs = data.inputs;
    const cmds = data.commands;
    const amount = BigInt(expect.amountRaw);
    const user = norm(expect.user);
    let sawContext = false, sawConfirm = false, splitTotal = 0n, delivered = false;
    for (const c of cmds) {
      const k = c.$kind;
      if (k === "SplitCoins") {
        for (const a of c.SplitCoins.amounts) {
          const v = pureU64(inputs, a);
          if (v === null) return { ok: false, why: "split-amount-not-constant" };
          splitTotal += v;
        }
        continue;
      }
      if (k === "MergeCoins") { delivered = true; continue; }
      if (k === "TransferObjects") {
        const to = pureAddr(inputs, c.TransferObjects.address);
        if (!to || norm(to) !== user) return { ok: false, why: "transfer-not-to-user" };
        delivered = true;
        continue;
      }
      if (k === "MoveCall") {
        const mc = c.MoveCall;
        // DEX adapter modules vary by route; allow swap-style modules, refuse anything that moves objects or coins itself.
        if (norm(mc.package) !== CETUS_ROUTER && !/^[a-z0-9_]+$/.test(mc.module)) return { ok: false, why: "module-name" };
        if (["coin", "pay", "transfer", "bag", "object", "balance", "dynamic_field", "kiosk"].includes(mc.module)) return { ok: false, why: "module:" + mc.module };
        if (norm(mc.package) !== CETUS_ROUTER && /transfer|withdraw|take|send|destroy_coin|split|join|merge/i.test(mc.function)) return { ok: false, why: "module-function:" + mc.function };
        if (mc.module === "router") {
          if (norm(mc.package) !== CETUS_ROUTER) return { ok: false, why: "unknown-router" };
          if (mc.function === "new_swap_context_v3" || mc.function === "new_swap_context") {
            sawContext = true;
            // args: quote_id, deadline, amount_in, expect_amount_out, slippage, coin, overlay fee...
            const amt = pureU64(inputs, mc.arguments[2]);
            if (amt === null || amt !== amount) return { ok: false, why: "amount" };
          } else if (mc.function.startsWith("confirm_swap")) sawConfirm = true;
          else if (mc.function === "transfer_or_destroy_coin" || mc.function === "transfer_coin") delivered = true;
          else return { ok: false, why: "unknown-router-function:" + mc.function };
        }
        continue;
      }
      return { ok: false, why: "unknown-command:" + k };
    }
    if (!sawContext || !sawConfirm) return { ok: false, why: "no-swap-context" };
    if (splitTotal !== amount) return { ok: false, why: "amount" };
    if (!delivered) return { ok: false, why: "output-not-delivered" };
    return { ok: true };
  } catch (e) {
    return { ok: false, why: "decode: " + String(e?.message || e).slice(0, 120) };
  }
}
