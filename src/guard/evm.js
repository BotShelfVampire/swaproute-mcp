// Drain guard for EVM unsigned transactions.
// Refuses any transaction that could move more than the entered amount out of the user's wallet,
// approve a spender other than the pinned router, or pay the output to anyone other than the intended recipient.
// Every check decodes the calldata itself; nothing is trusted from the API response except what is re-derived here.

export const LIFI_DIAMOND = "1231deb6f5749ef6ce6943a275a1d3e7486f4eae";
export const KYBER_ROUTER = "6131b5fae19ea4f9d964eac0408e4408b66337b5";
export const PARASWAP_AUGUSTUS = "6a000f20005980200259b80c5102003040001068";
const EEEE = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const ZERO = "0".repeat(40);

const LIFI_SEL = {"0xc5d60e97": "other", "0x72dd147e": "other", "0x36b92404": "other", "0x7260352d": "other", "0xa1f1ce43": "bridge", "0x1794958f": "swapbridge", "0x6a90d66e": "bridge", "0x9b054bc4": "swapbridge", "0x6a51e9a9": "bridge", "0x63267469": "swapbridge", "0x8dc9932d": "bridge", "0x83f31917": "swapbridge", "0x90f21c80": "other", "0xecda1c0e": "other", "0x3abdecb4": "other", "0x698fbb56": "other", "0xc9851d0b": "bridge", "0x3cc9517b": "swapbridge", "0xbe3d05be": "other", "0xe0a4201c": "bridge", "0x4f3b0759": "swapbridge", "0x0315138f": "bridge", "0x8fd4d4dd": "swapbridge", "0x0ad553b3": "bridge", "0xee3314a1": "swapbridge", "0x02d452ab": "bridge", "0xe9017dc5": "swapbridge", "0x4004633e": "bridge", "0x2c7d2db0": "swapbridge", "0x5fcb0260": "bridge", "0xbe3d5ec5": "swapbridge", "0x05c54990": "bridge", "0x8352664c": "swapbridge", "0x678786ea": "bridge", "0x07b8e4c7": "swapbridge", "0x5f9af35d": "bridge", "0x76ad76fe": "swapbridge", "0xfc5f1003": "bridge", "0x606326ff": "swapbridge", "0x4666fc80": "swap", "0x733214a3": "swap", "0xaf7060fd": "swap", "0x2c57e884": "swap", "0x5fd9ae2e": "swap", "0x736eac0b": "swap", "0x6f9206ba": "bridge", "0x9c4b6dd9": "swapbridge", "0xf66fe519": "bridge", "0x7bf96e0a": "swapbridge", "0x02cba4a3": "bridge", "0xa9d0550f": "swapbridge", "0x8bf6ef99": "bridge", "0x9feb6731": "swapbridge", "0x9b6ee8e4": "bridge", "0x55206216": "swapbridge", "0xee9e98e0": "bridge", "0x4c279d6b": "swapbridge", "0x7dbcf1d9": "bridge", "0x6d21c5df": "swapbridge", "0x65782c4b": "bridge", "0xb9eaf86d": "swapbridge", "0x51ba4f75": "bridge", "0x2201536d": "swapbridge", "0xb4875292": "bridge", "0x80c65808": "swapbridge", "0x4213dfff": "bridge", "0x22256e89": "swapbridge", "0xef55f6dd": "bridge", "0xa342d3ff": "swapbridge", "0x4698f032": "bridge", "0x02631b09": "swapbridge", "0xc9fb76b1": "bridge", "0x9c70d7e6": "swapbridge", "0x782621d8": "bridge", "0x95726782": "swapbridge", "0xce8a97a5": "bridge", "0x5bb5d448": "swapbridge", "0xbab2bcfd": "bridge", "0x4f5e54b8": "swapbridge", "0xaf62c7d6": "bridge", "0xb4f37581": "swapbridge", "0xf434d6ca": "bridge", "0x17917a4e": "swapbridge", "0x092e8fa4": "bridge", "0xa3443faa": "swapbridge", "0x3f313808": "bridge", "0xa8f66666": "swapbridge", "0x14d53077": "bridge", "0xa6010a66": "swapbridge", "0x0691ff78": "bridge", "0xf26e657f": "swapbridge", "0xe23b7a08": "bridge", "0xc46059b2": "swapbridge", "0x9700ad75": "bridge", "0x7d9dd78b": "swapbridge", "0x2541ec57": "bridge", "0xad673d88": "swapbridge", "0x64261d58": "bridge", "0x21a3af52": "swapbridge", "0x65c958d4": "bridge", "0xac3dcc95": "swapbridge"};
const POLYMER = new Set(["0xf434d6ca", "0x17917a4e"]);
const RELAY = new Set(["0x092e8fa4", "0xa3443faa"]);

const fail = (why) => ({ ok: false, why });

export function lc(a) { return String(a ?? "").toLowerCase().replace(/^0x/, ""); }
export function normEvm(a) { const s = lc(a); return s === EEEE ? ZERO : s; }
export function toBig(v) {
  if (v === undefined || v === null || v === "") return 0n;
  if (typeof v === "bigint") return v;
  const s = String(v).trim();
  if (/^0x[0-9a-fA-F]*$/.test(s)) return s.length === 2 ? 0n : BigInt(s);
  if (/^\d+$/.test(s)) return BigInt(s);
  throw new Error("bad number");
}

class Reader {
  constructor(hex) { this.h = hex; }
  word(byteOff) {
    if (!Number.isSafeInteger(byteOff) || byteOff < 0 || (byteOff + 32) * 2 > this.h.length) throw new Error("short");
    return this.h.slice(byteOff * 2, (byteOff + 32) * 2);
  }
  uint(byteOff) { return BigInt("0x" + this.word(byteOff)); }
  addr(byteOff) { const w = this.word(byteOff); if (!/^0{24}/.test(w)) throw new Error("dirty address"); return w.slice(24); }
  off(byteOff) { const v = this.uint(byteOff); if (v > 1000000n || v % 32n !== 0n) throw new Error("bad offset"); return Number(v); }
  bytesLen(byteOff) { const v = this.uint(byteOff); if (v > 1000000n) throw new Error("bad length"); return Number(v); }
}

function decodeSwapStruct(r, base) {
  return {
    sending: r.addr(base + 64),
    fromAmount: r.uint(base + 128),
    requiresDeposit: r.uint(base + 192) !== 0n,
  };
}
// LibSwap.SwapData[] located at absolute byte offset `at` (points at the length word).
function decodeSwapArrayAt(r, at, multiple) {
  if (!multiple) return [decodeSwapStruct(r, at)];
  const n = Number(r.uint(at));
  if (n > 20) throw new Error("bad swap count");
  const out = [];
  for (let i = 0; i < n; i++) out.push(decodeSwapStruct(r, at + 32 + r.off(at + 32 + 32 * i)));
  return out;
}

/**
 * expect: { user, recipient, fromToken, amountRaw, value, toChainId, toFamily: 'evm'|'solana', destBytes }
 * recipient defaults to user. destBytes: 64 hex chars of the 32-byte destination address for non-EVM destinations.
 */
export function inspectLifiCalldata(data, expect) {
  const raw = String(data || "").toLowerCase();
  if (!/^0x[0-9a-f]+$/.test(raw) || raw.length < 10) return fail("calldata");
  const sel = raw.slice(0, 10);
  const hex = raw.slice(10);
  if (hex.length % 64 !== 0) return fail("calldata");
  const kind = LIFI_SEL[sel];
  if (!kind) return fail("selector");
  if (RELAY.has(sel)) return fail("unverifiable-relay-receiver");
  const user = normEvm(expect.user);
  const recipient = normEvm(expect.recipient || expect.user);
  const fromTok = normEvm(expect.fromToken);
  let amount, value;
  try { amount = toBig(expect.amountRaw); value = toBig(expect.value); } catch { return fail("amount"); }
  const nativeFrom = fromTok === ZERO;
  if (nativeFrom ? value !== amount : value !== 0n) return fail("value");
  const toFamily = expect.toFamily || "evm";
  const destBytes = String(expect.destBytes || "").toLowerCase();
  if (toFamily !== "evm" && !/^[0-9a-f]{64}$/.test(destBytes)) return fail("receiver");
  const r = new Reader(hex);
  const sameAddr = (a, b) => a === b;
  try {
    if (kind === "swap") {
      const recv = r.addr(96);
      if (!sameAddr(recv, recipient)) return fail("receiver");
      if (r.uint(128) <= 0n) return fail("min");
      const multiple = sel === "0x2c57e884" || sel === "0x5fd9ae2e" || sel === "0x736eac0b";
      const at = r.off(160);
      const swaps = decodeSwapArrayAt(r, multiple ? at : at, multiple);
      let pulled = 0n;
      for (const s of swaps) {
        if (!s.requiresDeposit) continue;
        if (s.sending !== fromTok) return fail("asset");
        pulled += s.fromAmount;
      }
      if (!nativeFrom && pulled !== amount) return fail("amount");
      if (nativeFrom && pulled > amount) return fail("amount");
      return { ok: true };
    }
    if (kind === "bridge" || kind === "swapbridge") {
      const b = r.off(0);
      const sending = r.addr(b + 128);
      const receiverB = r.addr(b + 160);
      const minAmount = r.uint(b + 192);
      const dest = r.uint(b + 224);
      if (r.uint(b + 288) !== 0n) return fail("destination-call");
      if (String(dest) !== String(expect.toChainId)) return fail("destination");
      if (toFamily === "evm") {
        if (receiverB !== recipient) return fail("receiver");
      } else if (POLYMER.has(sel)) {
        // Polymer CCTP: the real destination is polymerData.mintRecipient (bytes32), word 2 of the 3rd argument.
        const p = r.off(64);
        if (r.word(p + 64) !== destBytes) return fail("receiver");
      } else {
        return fail("unverifiable-non-evm-receiver");
      }
      if (kind === "bridge") {
        if (sending !== fromTok) return fail("asset");
        if (minAmount !== amount) return fail("amount");
      } else {
        const at = r.off(32);
        const sw = decodeSwapArrayAt(r, at, true);
        let dep = 0n;
        for (const s of sw) {
          if (!s.requiresDeposit) continue;
          if (s.sending !== fromTok) return fail("asset");
          dep += s.fromAmount;
        }
        if (dep !== amount) return fail("amount");
        if (minAmount > amount) return fail("amount");
      }
      return { ok: true };
    }
    // Packed Across / Amarok / GasZip entry points. Non-EVM destinations are refused for these encodings.
    const bytes = raw.slice(2);
    const sliceBytes = (from, to) => bytes.slice(from * 2, to * 2);
    const word = (i) => r.word(32 * i);
    if (toFamily !== "evm") return fail("unverifiable-non-evm-receiver");
    if (sel === "0xc5d60e97") {
      if (sliceBytes(12, 44).slice(24) !== user) return fail("depositor");
      if (sliceBytes(44, 76).slice(24) !== recipient) return fail("receiver");
      return { ok: true };
    }
    if (sel === "0x36b92404") {
      if (sliceBytes(12, 44).slice(24) !== user) return fail("depositor");
      if (sliceBytes(44, 76).slice(24) !== recipient) return fail("receiver");
      if (sliceBytes(76, 108).slice(24) !== fromTok || BigInt("0x" + sliceBytes(140, 156)) !== amount) return fail("amount");
      return { ok: true };
    }
    if (sel === "0x72dd147e") {
      const p = r.off(0);
      if (r.addr(p + 64) !== user) return fail("depositor");
      if (r.addr(p + 32) !== recipient) return fail("receiver");
      return { ok: true };
    }
    if (sel === "0x7260352d") {
      const p = r.off(0);
      if (r.addr(p + 64) !== user) return fail("depositor");
      if (r.addr(p + 32) !== recipient) return fail("receiver");
      if (r.addr(32) !== fromTok || r.uint(64) !== amount) return fail("amount");
      return { ok: true };
    }
    if (sel === "0x90f21c80" || sel === "0xecda1c0e") {
      if (sliceBytes(12, 32) !== recipient || sliceBytes(32, 52) !== fromTok || BigInt("0x" + sliceBytes(52, 68)) !== amount) return fail("amount");
      return { ok: true };
    }
    if (sel === "0x3abdecb4" || sel === "0x698fbb56") {
      if (r.addr(32) !== recipient) return fail("receiver");
      if (r.addr(64) !== fromTok || r.uint(96) !== amount) return fail("amount");
      return { ok: true };
    }
    if (sel === "0xbe3d05be") {
      const off = r.off(0);
      const len = r.bytesLen(off);
      const inner = "0x" + hex.slice((off + 32) * 2, (off + 32 + len) * 2);
      if (inner.length !== 2 + len * 2) return fail("calldata");
      return inspectLifiCalldata(inner, expect);
    }
    void word;
  } catch { return fail("decode"); }
  return fail("selector");
}

export function checkLifiEvmTx(tx, approvalSpender, expect) {
  if (lc(tx?.to) !== LIFI_DIAMOND) return fail("target");
  if (approvalSpender && lc(approvalSpender) !== LIFI_DIAMOND) return fail("approval-spender");
  if (tx.chainId !== undefined && tx.chainId !== null && expect.fromChainId !== undefined && Number(tx.chainId) !== Number(expect.fromChainId)) return fail("chain");
  if (tx.from && lc(tx.from) !== lc(expect.user)) return fail("sender");
  return inspectLifiCalldata(tx.data, { ...expect, value: tx.value ?? 0 });
}

// ---- KyberSwap MetaAggregationRouterV2 swap(SwapExecutionParams) ----
export function decodeKyber(data) {
  const raw = String(data || "").toLowerCase();
  if (!/^0x[0-9a-f]+$/.test(raw) || raw.slice(0, 10) !== "0xe21fd0e9") throw new Error("selector");
  const r = new Reader(raw.slice(10));
  const P = r.off(0);
  const callTarget = r.addr(P);
  const D = P + r.off(P + 96);
  const arrAddr = (at) => { const n = Number(r.uint(at)); if (n > 20) throw new Error("n"); return Array.from({ length: n }, (_, i) => r.addr(at + 32 + 32 * i)); };
  const arrU = (at) => { const n = Number(r.uint(at)); if (n > 20) throw new Error("n"); return Array.from({ length: n }, (_, i) => r.uint(at + 32 + 32 * i)); };
  const permitAt = D + r.off(D + 320);
  return {
    callTarget,
    approveTarget: r.addr(P + 32),
    srcToken: r.addr(D),
    dstToken: r.addr(D + 32),
    srcReceivers: arrAddr(D + r.off(D + 64)),
    srcAmounts: arrU(D + r.off(D + 96)),
    feeReceivers: arrAddr(D + r.off(D + 128)),
    feeAmounts: arrU(D + r.off(D + 160)),
    dstReceiver: r.addr(D + 192),
    amount: r.uint(D + 224),
    minReturn: r.uint(D + 256),
    flags: r.uint(D + 288),
    permitLen: r.bytesLen(permitAt),
  };
}

/** expect: { user, recipient, fromToken, toToken, amountRaw, value, feeRecipient } */
export function checkKyberTx(tx, approvalSpender, expect) {
  if (lc(tx?.to) !== KYBER_ROUTER) return fail("target");
  const fromTok = normEvm(expect.fromToken);
  const native = fromTok === ZERO;
  if (!native && approvalSpender && lc(approvalSpender) !== KYBER_ROUTER) return fail("approval-spender");
  let d, amount, value;
  try { d = decodeKyber(tx.data); amount = toBig(expect.amountRaw); value = toBig(tx.value ?? expect.value ?? 0); } catch { return fail("decode"); }
  const user = normEvm(expect.user);
  const recipient = normEvm(expect.recipient || expect.user);
  if (native ? value !== amount : value !== 0n) return fail("value");
  if (d.flags & 0x02n) return fail("extra-eth");
  if (normEvm(d.srcToken) !== fromTok) return fail("asset");
  if (expect.toToken && normEvm(d.dstToken) !== normEvm(expect.toToken)) return fail("asset-out");
  if (d.amount !== amount) return fail("amount");
  if (!(d.dstReceiver === recipient || (d.dstReceiver === ZERO && recipient === user))) return fail("receiver");
  if (d.permitLen !== 0) return fail("permit");
  if (d.minReturn <= 0n) return fail("min");
  const feeOnDst = (d.flags & 0x40n) !== 0n;
  const inBps = (d.flags & 0x80n) !== 0n;
  let fee = 0n;
  if (!feeOnDst) {
    for (let i = 0; i < d.feeAmounts.length; i++) fee += inBps ? (amount * d.feeAmounts[i]) / 10000n : d.feeAmounts[i];
    if (expect.feeRecipient && d.feeReceivers.some((f) => f !== lc(expect.feeRecipient))) return fail("fee-receiver");
  }
  const simple = (d.flags & 0x20n) !== 0n;
  if (!simple && !native) {
    const sum = d.srcAmounts.reduce((a, b) => a + b, 0n);
    if (sum + fee !== amount) return fail("amount");
    if (d.srcReceivers.some((a) => a !== d.callTarget)) return fail("src-receiver");
  }
  if (!simple && native) {
    // Native input is forwarded with the call; any listed srcReceivers must still add up to the input.
    const sum = d.srcAmounts.reduce((a, b) => a + b, 0n);
    if (d.srcAmounts.length && sum + fee !== amount) return fail("amount");
  }
  return { ok: true };
}

// ---- ParaSwap / Velora Augustus v6.2 ----
const PS_GENERIC = "0xe3ead59e"; // swapExactAmountIn(executor, GenericData, ...)
const PS_STRUCT_AT_0 = {
  "0xe8bb3b6c": 0, // swapExactAmountInOnUniswapV2
  "0x876a02f6": 0, // swapExactAmountInOnUniswapV3
};
const PS_CURVE_V1 = "0x1a01c532";
const PS_CURVE_V2 = "0xe37ed256";

/** expect: { user, recipient, fromToken, toToken, amountRaw } */
export function checkParaswapTx(tx, approvalSpender, expect) {
  if (lc(tx?.to) !== PARASWAP_AUGUSTUS) return fail("target");
  const raw = String(tx.data || "").toLowerCase();
  if (!/^0x[0-9a-f]+$/.test(raw) || raw.length < 10 || false) return fail("calldata");
  const sel = raw.slice(0, 10);
  const r = new Reader(raw.slice(10));
  const fromTok = normEvm(expect.fromToken);
  const native = fromTok === ZERO;
  if (!native && approvalSpender && lc(approvalSpender) !== PARASWAP_AUGUSTUS) return fail("approval-spender");
  let amount, value;
  try { amount = toBig(expect.amountRaw); value = toBig(tx.value ?? 0); } catch { return fail("amount"); }
  if (native ? value !== amount : value !== 0n) return fail("value");
  const user = normEvm(expect.user);
  const recipient = normEvm(expect.recipient || expect.user);
  let base, permitAt;
  try {
    if (sel === PS_GENERIC) { base = 32; permitAt = r.off(9 * 32); }
    else if (sel in PS_STRUCT_AT_0) { base = r.off(0); permitAt = r.off(64); }
    else if (sel === PS_CURVE_V1) { base = r.off(0) + 64; permitAt = r.off(64); }
    else if (sel === PS_CURVE_V2) { base = r.off(0) + 128; permitAt = r.off(64); }
    else return fail("selector");
    const src = r.addr(base);
    const dst = r.addr(base + 32);
    const fromAmount = r.uint(base + 64);
    const minOut = r.uint(base + 96);
    const beneficiary = r.addr(base + 192);
    if (normEvm(src) !== fromTok) return fail("asset");
    if (expect.toToken && normEvm(dst) !== normEvm(expect.toToken)) return fail("asset-out");
    if (fromAmount !== amount) return fail("amount");
    if (minOut <= 0n) return fail("min");
    if (!(beneficiary === recipient || (beneficiary === ZERO && recipient === user))) return fail("receiver");
    if (r.bytesLen(permitAt) !== 0) return fail("permit");
  } catch { return fail("decode"); }
  return { ok: true };
}

// ---- CoW Protocol EIP-712 order ----
/** expect: { user, recipient, fromToken, toToken, amountRaw } */
export function checkCowOrder(order, expect) {
  try {
    const user = lc(expect.user);
    const recipient = lc(expect.recipient || expect.user);
    if (lc(order.sellToken) !== lc(expect.fromToken) || lc(order.buyToken) !== lc(expect.toToken)) return fail("asset");
    const recv = order.receiver ? lc(order.receiver) : ZERO;
    if (!(recv === recipient || (recv === ZERO && recipient === user))) return fail("receiver");
    if (order.kind !== "sell") return fail("kind");
    if (order.sellTokenBalance && order.sellTokenBalance !== "erc20") return fail("balance-source");
    const sell = toBig(order.sellAmount), fee = toBig(order.feeAmount ?? 0);
    if (sell <= 0n || sell + fee !== toBig(expect.amountRaw)) return fail("amount");
    if (toBig(order.buyAmount) <= 0n) return fail("min");
  } catch { return fail("decode"); }
  return { ok: true };
}
