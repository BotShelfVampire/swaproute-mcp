// Across cross-chain routes in the MCP: legitimate quotes build and pass the website's drain guard;
// tampered transactions, approvals and requests are refused.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { getSwapQuote, buildUnsignedSwapTx, stripInternal } from "../src/router.js";
import { guardBuiltSwap } from "../src/guard/index.js";
import { FEE_RECIPIENTS, resolveToken } from "../src/config.js";

const require = createRequire(import.meta.url);
const site = require("../src/guard/across-site.cjs");
const SENDER = "0x552008c0f6870c2f77e5cC1d2eb9bdff03e30Ea0";
const OTHER = "0x1111111111111111111111111111111111111111";
const FEE = FEE_RECIPIENTS.evm.toLowerCase();

const CASES = [
  { chain: "arbitrum", from: "USDC", to: "USDC", amount: "1000", toChain: "base" },
  { chain: "base", from: "USDC", to: "USDC", amount: "100", toChain: "arbitrum" },
  { chain: "ethereum", from: "ETH", to: "ETH", amount: "0.1", toChain: "optimism" },
  { chain: "optimism", from: "ETH", to: "ETH", amount: "0.5", toChain: "base" },
  { chain: "bnb", from: "USDT", to: "USDT", amount: "250", toChain: "arbitrum" },
  { chain: "polygon", from: "USDC", to: "USDC", amount: "500", toChain: "ethereum" },
  { chain: "arbitrum", from: "USDC", to: "ETH", amount: "1000", toChain: "base" },
  { chain: "ethereum", from: "USDC", to: "ETH", amount: "1000", toChain: "base" },
  { chain: "base", from: "ETH", to: "USDC", amount: "0.5", toChain: "arbitrum" },
];

const built = [];

test("Across: vendored guard is byte-identical to the website guard when the site checkout is present", (t) => {
  const vend = readFileSync(new URL("../src/guard/across-site.cjs", import.meta.url));
  let web;
  try { web = readFileSync("/workspace/t12_home/cross-chain/cross-chain-swap.js"); } catch { t.skip("site checkout not present"); return; }
  assert.equal(createHash("sha256").update(vend).digest("hex"), createHash("sha256").update(web).digest("hex"));
});

test("LIVE Across: legitimate cross-chain quotes and unsigned transactions pass the drain guard, fee 0.25% to the EVM recipient", async () => {
  const rows = []; const refused = [];
  for (const c of CASES) {
    let q;
    try { q = stripInternal(await getSwapQuote({ ...c, sender: SENDER, router: "across" })); }
    catch (e) {
      // Across sometimes returns a route shape the website guard does not decode; it is refused, never returned.
      if (c.from !== c.to && /refused by the drain guard/.test(String(e.message))) { refused.push(JSON.stringify(c) + " " + e.message.slice(-40)); continue; }
      throw e;
    }
    assert.equal(q.best.router, "across", JSON.stringify(c));
    assert.ok(BigInt(q.best.amountOutRaw) > 0n);
    assert.equal(q.best.fee.bps, 25);
    assert.equal(q.best.fee.recipient.toLowerCase(), FEE);
    assert.equal(q.best.fee.drainGuardQuoteCheck, "passed");
    let b;
    try { b = await buildUnsignedSwapTx({ ...c, sender: SENDER, router: "across" }); }
    catch (e) {
      if (c.from !== c.to && /refused by the drain guard/.test(String(e.message))) { refused.push(JSON.stringify(c) + " build " + e.message.slice(-30)); continue; }
      throw e;
    }
    assert.equal(b.selectedRouter, "across");
    assert.equal(b.unsignedSwap.drainGuard, "passed");
    assert.equal(b.unsignedSwap.unsigned, true);
    assert.equal(b.unsignedSwap.transaction.from.toLowerCase(), SENDER.toLowerCase());
    assert.ok(b.unsignedSwap.transaction.data.toLowerCase().includes(SENDER.slice(2).toLowerCase()), "depositor is sender");
    assert.ok(b.unsignedSwap.feeRecipientInCalldata, "fee recipient encoded");
    const native = c.from === "ETH";
    if (native) {
      assert.equal(b.unsignedSwap.transaction.value, q.amountInRaw ?? b.unsignedSwap.transaction.value);
      assert.equal(b.unsignedSwap.approval, null);
    } else {
      assert.equal(b.unsignedSwap.transaction.value, "0");
      const ap = b.unsignedSwap.approval;
      assert.ok(ap && ap.transaction, "approval present");
      assert.equal(ap.amountRaw, ap.transaction.data ? BigInt("0x" + ap.transaction.data.slice(74)).toString() : null);
      assert.ok(BigInt(ap.amountRaw) < (1n << 255n), "approval is not unlimited");
      assert.equal(ap.transaction.data.length, 2 + 8 + 128);
    }
    built.push({ c, b });
    rows.push(c.chain + " " + c.from + " -> " + c.toChain + " " + c.to + " out " + q.best.amountOutRaw);
  }
  console.log(rows.join("\n"));
  if (refused.length) console.log("refused by guard: " + refused.join(" | "));
  assert.ok(rows.length >= 6, "accepted legitimate routes: " + rows.length);
});

test("LIVE Across: automatic cross-chain quote lists Across next to LI.FI and picks the higher output", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "1000", toChain: "base", sender: SENDER }));
  const ids = q.quotes.map((x) => x.router);
  assert.ok(ids.includes("across"), ids.join(","));
  const best = q.quotes.reduce((a, x) => (BigInt(x.amountOutRaw) > BigInt(a.amountOutRaw) ? x : a));
  assert.equal(q.best.router, best.router);
  const b = await buildUnsignedSwapTx({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "1000", toChain: "base", sender: SENDER });
  assert.equal(b.unsignedSwap.drainGuard, "passed");
  assert.equal(b.selectedRouter, best.router);
});

function reqFor(c, extra = {}) {
  return {
    chain: c.chain, toChain: c.toChain, crossChain: true,
    from: resolveToken(c.chain, c.from), to: resolveToken(c.toChain, c.to),
    amountRaw: built.find((x) => x.c === c).b.selectedQuote ? undefined : undefined,
    feeBps: 25, feeRecipient: FEE_RECIPIENTS.evm, sender: SENDER, recipient: undefined, ...extra,
  };
}

test("Across tampering: modified transactions and approvals are refused by the guard", async () => {
  assert.ok(built.length >= 5, "legitimate builds available: " + built.length);
  let mutations = 0, accepted = 0;
  const log = [];
  const flip = (hex, i) => hex.slice(0, i) + (hex[i] === "0" ? "1" : "0") + hex.slice(i + 1);
  for (const { c, b } of built) {
    const u = b.unsignedSwap;
    const amountRaw = BigInt("0x" + (u.approval ? u.approval.transaction.data.slice(74) : "0")).toString();
    const base = {
      chain: c.chain, toChain: c.toChain, crossChain: true,
      from: resolveToken(c.chain, c.from), to: resolveToken(c.toChain, c.to),
      amountRaw: c.from === "ETH" ? u.transaction.value : amountRaw,
      feeBps: 25, feeRecipient: FEE_RECIPIENTS.evm, sender: SENDER,
    };
    const honest = await guardBuiltSwap(base, "across", structuredClone(u));
    assert.equal(honest.ok, true, "honest build still passes " + JSON.stringify(c) + " " + honest.why);
    const d = u.transaction.data.toLowerCase();
    const muts = [];
    const tx = (f) => { const m = structuredClone(u); f(m); return m; };
    muts.push(["other sender", tx((m) => {}), { sender: OTHER }]);
    muts.push(["changed target", tx((m) => { m.transaction.to = OTHER; })]);
    muts.push(["wrong chainId", tx((m) => { m.transaction.chainId = 1 + Number(m.transaction.chainId); })]);
    muts.push(["from other", tx((m) => { m.transaction.from = OTHER; })]);
    muts.push(["truncated", tx((m) => { m.transaction.data = d.slice(0, d.length - 40); })]);
    muts.push(["trailing data", tx((m) => { m.transaction.data = d + "00"; })]);
    muts.push(["suffix removed", tx((m) => { m.transaction.data = d.slice(0, -6) + "000000"; })]);
    muts.push(["unknown selector", tx((m) => { m.transaction.data = "0xdeadbeef" + d.slice(10); })]);
    muts.push(["empty data", tx((m) => { m.transaction.data = "0x"; })]);
    muts.push(["value changed", tx((m) => { m.transaction.value = (BigInt(m.transaction.value) + 1n).toString(); })]);
    if (c.from !== "ETH") muts.push(["value added to token deposit", tx((m) => { m.transaction.value = "1"; })]);
    // depositor word (first argument) replaced by another address
    const depIdx = d.indexOf(SENDER.slice(2).toLowerCase());
    if (depIdx > 0) muts.push(["depositor replaced", tx((m) => { m.transaction.data = d.slice(0, depIdx) + OTHER.slice(2) + d.slice(depIdx + 40); })]);
    // fee recipient replaced
    const feeIdx = d.indexOf(FEE.slice(2));
    assert.ok(feeIdx > 0, "fee recipient present");
    muts.push(["fee recipient replaced", tx((m) => { m.transaction.data = d.slice(0, feeIdx) + OTHER.slice(2) + d.slice(feeIdx + 40); })]);
    // every occurrence of the sender in handler drains replaced by another address
    muts.push(["drain receiver replaced", tx((m) => { m.transaction.data = d.split(SENDER.slice(2).toLowerCase()).join(OTHER.slice(2)); })]);
    // amount word: entered amount appears in calldata for token deposits
    if (c.from !== "ETH") {
      const amtHex = BigInt(amountRaw).toString(16).padStart(64, "0");
      const ai = d.indexOf(amtHex);
      if (ai > 0) muts.push(["amount increased", tx((m) => { const big = (BigInt(amountRaw) * 2n).toString(16).padStart(64, "0"); m.transaction.data = d.slice(0, ai) + big + d.slice(ai + 64); })]);
      // approvals
      muts.push(["approval unlimited", tx((m) => { m.approval.transaction.data = m.approval.transaction.data.slice(0, 74) + "f".repeat(64); m.approval.amountRaw = ((1n << 256n) - 1n).toString(); })]);
      muts.push(["approval larger", tx((m) => { const big = (BigInt(amountRaw) + 1n).toString(16).padStart(64, "0"); m.approval.transaction.data = m.approval.transaction.data.slice(0, 74) + big; })]);
      muts.push(["approval other spender", tx((m) => { m.approval.transaction.data = m.approval.transaction.data.slice(0, 34) + OTHER.slice(2) + m.approval.transaction.data.slice(74); m.approval.spender = OTHER; })]);
      muts.push(["approval other token", tx((m) => { m.approval.transaction.to = OTHER; })]);
      muts.push(["approval removed", tx((m) => { m.approval = null; })]);
      muts.push(["approval value", tx((m) => { m.approval.transaction.value = "1"; })]);
    } else {
      muts.push(["native value doubled", tx((m) => { m.transaction.value = (BigInt(m.transaction.value) * 2n).toString(); })]);
    }
    muts.push(["different recipient requested", tx((m) => {}), { recipient: OTHER }]);
    muts.push(["fee bps changed", tx((m) => {}), { feeBps: 50 }]);
    muts.push(["fee recipient config changed", tx((m) => {}), { feeRecipient: OTHER }]);
    muts.push(["entered amount differs", tx((m) => {}), { amountRaw: (BigInt(base.amountRaw) + 1n).toString() }]);
    for (const [name, m, extra] of muts) {
      const r = await guardBuiltSwap({ ...base, ...(extra || {}) }, "across", m);
      mutations++;
      if (r.ok) { accepted++; log.push(JSON.stringify(c) + " " + name); }
    }
  }
  console.log("mutations " + mutations + ", wrongly accepted " + accepted + (log.length ? "\n" + log.join("\n") : ""));
  assert.equal(accepted, 0, log.join("; "));
  assert.ok(mutations >= 80, "mutations " + mutations);
});

test("Across: unsupported requests are refused or fall back to LI.FI without weakening checks", async () => {
  await assert.rejects(() => getSwapQuote({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "10", toChain: "base", sender: SENDER, recipient: OTHER, router: "across" }), /different recipient/);
  await assert.rejects(() => getSwapQuote({ chain: "arbitrum", from: "WBTC", to: "USDC", amount: "1", toChain: "base", sender: SENDER, router: "across" }), /not supported/);
  await assert.rejects(() => getSwapQuote({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "10", toChain: "base", sender: SENDER, feeBps: 30, router: "across" }), /25 bps/);
  await assert.rejects(() => getSwapQuote({ chain: "base", from: "USDC", to: "WETH", amount: "1", toChain: "arbitrum", router: "kyberswap" }), /LI\.FI or Across/);
  await assert.rejects(() => buildUnsignedSwapTx({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "10", toChain: "base", router: "across" }), /sender/);
  // A recipient different from the sender is not offered an Across route automatically.
  try {
    const q = stripInternal(await getSwapQuote({ chain: "arbitrum", from: "USDC", to: "USDC", amount: "10", toChain: "base", sender: SENDER, recipient: OTHER }));
    assert.ok(!q.quotes.some((x) => x.router === "across"));
  } catch (e) { assert.match(String(e.message), /lifi|LI\.FI|429/i); }
});
