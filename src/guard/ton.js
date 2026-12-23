// Drain guard for STON.fi (TON) swap messages.
// Decodes the jetton/pTON transfer body and the inner swap body. The offered amount must equal the entered amount,
// attached TON must be the offer plus bounded gas (TON input) or bounded gas only (jetton input), and the swap
// receiver must be the user. Undecodable bodies are refused.
import { Cell, Address } from "@ton/core";

const TRANSFER_OPS = new Set([0x0f8a7ea5, 0x01f3835d]); // jetton transfer, pTON v2 ton_transfer
const STON_SWAP_V2 = 0x6664de2a;
const STON_SWAP = 0x25938561;
const PTON_SWAP_WRAPPER = 0x40b06e04;
const GAS_CAP_NANO = 500_000_000n; // 0.5 TON attached gas ceiling

const nb = (a) => (a ? a.toString({ bounceable: false }) : null);
function same(a, b) {
  try { return Address.parse(a).equals(Address.parse(b)); } catch { return false; }
}

/** expect: { user, amountRaw, fromNative } */
export function checkStonfiMessage(message, expect) {
  try {
    const amount = BigInt(expect.amountRaw);
    const value = BigInt(message.valueNano);
    const c = Cell.fromBoc(Buffer.from(message.bodyBocBase64, "base64"))[0];
    const s = c.beginParse();
    const topOp = s.loadUint(32);
    if (!TRANSFER_OPS.has(topOp)) return { ok: false, why: "opcode" };
    s.loadUintBig(64);
    const offered = s.loadCoins();
    let inRef;
    if (topOp === 0x01f3835d) {
      // pTON v2 ton_transfer: refund address, then forward payload flag.
      const refund = s.loadMaybeAddress();
      if (refund && !same(nb(refund), expect.user)) return { ok: false, why: "refund-address" };
      inRef = s.loadBit();
    } else {
      s.loadAddress(); // destination (router jetton wallet)
      const response = s.loadMaybeAddress();
      if (response && !same(nb(response), expect.user)) return { ok: false, why: "response-destination" };
      s.loadBit();
      s.loadCoins(); // forward ton amount
      inRef = s.loadBit();
    }
    if (!inRef && s.remainingBits === 0) return { ok: false, why: "no-swap-payload" };
    const p = inRef ? s.loadRef().beginParse() : s;
    let op = p.loadUint(32);
    if (op === PTON_SWAP_WRAPPER) { p.loadBit(); op = p.loadUint(32); }
    if (op !== STON_SWAP && op !== STON_SWAP_V2) return { ok: false, why: "swap-opcode" };
    const isV2 = op === STON_SWAP_V2;
    if (offered !== amount) return { ok: false, why: "amount" };
    if (expect.fromNative) { if (value < amount || value > amount + GAS_CAP_NANO) return { ok: false, why: "value" }; }
    else if (value > GAS_CAP_NANO) return { ok: false, why: "value" };
    p.loadAddress(); // ask jetton wallet
    let receiver;
    // DEX v1: minAskAmount, userWalletAddress. DEX v2: refund, excesses, deadline, ref(minAsk, receiver, ...)
    const probe = p.clone();
    let v1 = null;
    try { probe.loadCoins(); v1 = probe.loadMaybeAddress(); } catch { v1 = undefined; }
    if (!isV2) {
      p.loadCoins();
      receiver = p.loadMaybeAddress();
    } else {
      const refund = p.loadMaybeAddress();
      if (refund && !same(nb(refund), expect.user)) return { ok: false, why: "refund-address" };
      p.loadMaybeAddress();
      p.loadUintBig(64);
      const q = p.loadRef().beginParse();
      q.loadCoins();
      receiver = q.loadMaybeAddress();
    }
    const recv = receiver ? nb(receiver) : expect.user;
    if (!same(recv, expect.recipient || expect.user)) return { ok: false, why: "receiver" };
    return { ok: true };
  } catch (e) {
    return { ok: false, why: "decode: " + String(e?.message || e).slice(0, 120) };
  }
}
