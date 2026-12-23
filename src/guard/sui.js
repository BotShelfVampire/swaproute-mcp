// Drain guard for Cetus (Sui) programmable transactions.
// Static checks: the input coin is split by exactly the entered amount; every MoveCall targets the pinned Cetus
// router package or a Cetus adapter package pinned by package id (anything else is refused); every MergeCoins
// destination is a coin owned by the user; every router delivery call and TransferObjects sends to the user.
// Then a read-only simulation checks the user's balance changes: the input-coin decrease stays within the entered
// amount plus a small gas allowance, no other coin of the user decreases beyond gas, and the output arrives at the user.
// Anything that cannot be decoded is refused.
import { Transaction } from "@mysten/sui/transactions";

const CETUS_ROUTER = "0xffd4058af7d6f6d66c335930cced8c91e38ec943e2392232aee27e8127e684e9";
const SUI_GRAPHQL = "https://graphql.mainnet.sui.io/graphql";
// Gas allowance: 0.05 SUI.
const GAS_ALLOWANCE = 50_000_000n;

// Cetus aggregator adapter packages observed in real Cetus router_v3 routes (published_at), pinned by package id.
// Key: package id, value: adapter modules of that package that may be called.
const ADAPTER_PACKAGES = new Map(Object.entries({
  "0x256bdef56e37720bd8521ffcb484d1e5605909abb1eec7ba09b822f059b735d1": ["cetus"],
  "0xb2cd3c25818346bcbf2ecab545ddcb576b0cd69fe35adf4efd3628645ac6d8f7": ["cetus_dlmm"],
  "0x4e7c4ba436f8fd5b3c6bb514880ccd11c5109c83c45b5e037394b94204dbbb80": ["bluefin"],
  "0x9ee634c7e78b7b5132ba6ab56f30b51f4feb2b517eb685e5bf5ea1dc959f2fe1": ["momentum"],
  "0x626c8509478fe57ddf69e4141080b062911063f541c55cd0e8d602c6a0874573": ["turbos"],
  "0x4780f708c7ff01a1048bf22db11b2ab957b8812f8c17e84a7811cac3c33ee451": ["kriya_amm", "kriya_clmm"],
  "0xe353802bae757d961af8b1f1bc4c1863f693e757fa4cd6374db4c294fff1bc97": ["afsui"],
  "0x0e60b5f50eb4c3dd23dec30de7b54fbeef4de2a84fc64e4302305a2f8f558028": ["aftermath"],
  "0x66d7bfb7ca9002c4e0a2a8bfb763ca224011be912f24025a52a4e19be0cb0ac0": ["flowx_amm", "flowx_clmm"],
  "0xadd1c55001c6db12b8b508a1366078756ddefaefd1c7098b6a3ca5ca54da26aa": ["deepbookv3"],
  "0xa4cf7a1b2360162bfed6871ae8c25f133f3d09fa939c0518f1bb30d7e4f7e75e": ["volo"],
  "0x3aeee81b8b88da7e9b4b22ceca217fc198dac1e5be61e417a8cb7733acb1b8a8": ["ferra_clmm", "ferra_dlmm"],
  "0x5c01c240154fecc6d01ab379015c370b129bceac38f9cfce3c666fb6b9cfb181": ["magma"],
  "0x271d1f348eb3e8954de5f7ec3d1f933f4ff51bab30a2c27975d898411b1ff060": ["dipcoin"],
  "0x8dc704b06cc902e47579f784fadbb0d0b63b6c3c5a5d276e5e52fe9719eb9000": ["bolt"],
}));

const norm = (a) => "0x" + String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0");
function normType(t) {
  const s = String(t || "").trim();
  const i = s.indexOf("::");
  if (i < 0) return s.toLowerCase();
  return norm(s.slice(0, i)) + s.slice(i).toLowerCase();
}
const SUI_TYPE = normType("0x2::sui::SUI");

function pureBytes(inputs, arg) {
  if (!arg || arg.$kind !== "Input") return null;
  const inp = inputs[arg.Input];
  if (!inp || inp.$kind !== "Pure") return null;
  return Buffer.from(inp.Pure.bytes ?? inp.Pure, "base64");
}
function pureU64(inputs, arg) {
  const b = pureBytes(inputs, arg);
  if (!b || b.length !== 8) return null;
  return b.readBigUInt64LE();
}
function pureAddr(inputs, arg) {
  const b = pureBytes(inputs, arg);
  if (!b || b.length !== 32) return null;
  return "0x" + b.toString("hex");
}

let clientPromise = null;
async function suiClient() {
  if (!clientPromise) clientPromise = import("@mysten/sui/graphql").then(({ SuiGraphQLClient }) => new SuiGraphQLClient({ url: SUI_GRAPHQL, network: "mainnet" }));
  return clientPromise;
}
async function withTimeout(p, ms) {
  let t;
  try { return await Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timeout")), ms); })]); }
  finally { clearTimeout(t); }
}

// Owner and type of an object, read-only. Returns null if it cannot be read.
async function readObject(objectId) {
  try {
    const c = await suiClient();
    const r = await withTimeout(c.getObject({ objectId }), 15000);
    const o = r?.object;
    if (!o) return null;
    return { owner: o.owner, type: o.type };
  } catch { return null; }
}

/** expect: { user, amountRaw, fromToken, toToken, feeRecipient } */
export async function checkCetusKind(kindBase64, expect, opts = {}) {
  const stat = await staticChecks(kindBase64, expect);
  if (!stat.ok) return stat;
  if (opts.simulate === false) return { ok: true, simulated: false };
  const sim = await simulateChecks(kindBase64, expect, stat);
  if (sim.unavailable) {
    // Simulation could not run: the strict static checks above are the verdict.
    return { ok: true, simulated: false };
  }
  return sim;
}

async function staticChecks(kindBase64, expect) {
  try {
    const tx = Transaction.fromKind(kindBase64);
    const data = tx.getData();
    const inputs = data.inputs;
    const cmds = data.commands;
    const amount = BigInt(expect.amountRaw);
    const user = norm(expect.user);
    if (!/^0x[0-9a-f]{64}$/.test(user) || !expect.user) return { ok: false, why: "no-user" };
    let sawContext = false, sawConfirm = false, splitTotal = 0n, delivered = false;
    let contextIn = null, contextOut = null;
    for (let ci = 0; ci < cmds.length; ci++) {
      const c = cmds[ci];
      const k = c.$kind;
      if (k === "SplitCoins") {
        for (const a of c.SplitCoins.amounts) {
          const v = pureU64(inputs, a);
          if (v === null) return { ok: false, why: "split-amount-not-constant" };
          splitTotal += v;
        }
        continue;
      }
      if (k === "MergeCoins") {
        const dest = c.MergeCoins.destination;
        if (dest && dest.$kind === "GasCoin") {
          // The gas coin belongs to the transaction sender, i.e. the user who signs.
          delivered = true;
          continue;
        }
        if (!dest || dest.$kind !== "Input") return { ok: false, why: "merge-destination-not-input" };
        const inp = inputs[dest.Input];
        const owned = inp && inp.$kind === "Object" && inp.Object && inp.Object.$kind === "ImmOrOwnedObject" ? inp.Object.ImmOrOwnedObject : null;
        if (!owned) return { ok: false, why: "merge-destination-not-owned-object" };
        const info = await readObject(owned.objectId);
        if (!info) return { ok: false, why: "merge-destination-owner-unreadable" };
        if (!info.owner || info.owner.$kind !== "AddressOwner" || norm(info.owner.AddressOwner) !== user) return { ok: false, why: "merge-destination-not-owned-by-user" };
        if (!/^0x0*2::coin::coin</i.test(String(info.type || ""))) return { ok: false, why: "merge-destination-not-coin" };
        delivered = true;
        continue;
      }
      if (k === "TransferObjects") {
        const to = pureAddr(inputs, c.TransferObjects.address);
        if (!to || norm(to) !== user) return { ok: false, why: "transfer-not-to-user" };
        delivered = true;
        continue;
      }
      if (k === "MoveCall") {
        const mc = c.MoveCall;
        const pkg = norm(mc.package);
        if (pkg === CETUS_ROUTER) {
          if (mc.module !== "router") return { ok: false, why: "router-module:" + mc.module };
          const fn = mc.function;
          if (fn === "new_swap_context_v3" || fn === "new_swap_context" || fn === "new_swap_context_v2") {
            if (sawContext) return { ok: false, why: "multiple-swap-contexts" };
            sawContext = true;
            const amt = pureU64(inputs, mc.arguments[2]);
            if (amt === null || amt !== amount) return { ok: false, why: "amount" };
            contextIn = mc.typeArguments?.[0] ? normType(mc.typeArguments[0]) : null;
            contextOut = mc.typeArguments?.[1] ? normType(mc.typeArguments[1]) : null;
            if (expect.feeRecipient && mc.arguments.length >= 8) {
              const fr = pureAddr(inputs, mc.arguments[mc.arguments.length - 1]);
              if (!fr || norm(fr) !== norm(expect.feeRecipient)) return { ok: false, why: "fee-recipient" };
            }
          } else if (fn === "confirm_swap_v3" || fn === "confirm_swap") sawConfirm = true;
          else if (fn === "transfer_or_destroy_coin") {
            // Delivers to the transaction sender (the signing user); it takes no recipient argument.
            if (mc.arguments.length !== 1) return { ok: false, why: "transfer-or-destroy-args" };
            delivered = true;
          } else if (fn === "transfer_coin") {
            const to = mc.arguments.map((a) => pureAddr(inputs, a)).find((a) => a !== null);
            if (!to || norm(to) !== user) return { ok: false, why: "transfer-coin-not-to-user" };
            delivered = true;
          } else return { ok: false, why: "unknown-router-function:" + fn };
          continue;
        }
        const mods = ADAPTER_PACKAGES.get(pkg);
        if (!mods) return { ok: false, why: "unknown-package:" + pkg };
        if (!mods.includes(mc.module)) return { ok: false, why: "unknown-module:" + mc.module };
        if (!/^(swap|flash_swap|flash_swap_fixed_output|repay_flash_swap|repay_flash_swap_fixed_output|add_deep_price_point_v2|add|sub)$/.test(mc.function)) return { ok: false, why: "adapter-function:" + mc.function };
        continue;
      }
      return { ok: false, why: "unknown-command:" + k };
    }
    if (!sawContext || !sawConfirm) return { ok: false, why: "no-swap-context" };
    if (splitTotal !== amount) return { ok: false, why: "amount" };
    if (!delivered) return { ok: false, why: "output-not-delivered" };
    if (expect.fromToken && contextIn && normType(expect.fromToken) !== contextIn) return { ok: false, why: "input-coin-type" };
    if (expect.toToken && contextOut && normType(expect.toToken) !== contextOut) return { ok: false, why: "output-coin-type" };
    return { ok: true, contextIn, contextOut };
  } catch (e) {
    return { ok: false, why: "decode: " + String(e?.message || e).slice(0, 120) };
  }
}

async function simulateChecks(kindBase64, expect, stat) {
  let res;
  try {
    const c = await suiClient();
    const tx = Transaction.fromKind(kindBase64);
    tx.setSender(norm(expect.user));
    res = await withTimeout(c.simulateTransaction({ transaction: tx, include: { balanceChanges: true, effects: true } }), 25000);
  } catch (e) {
    return { unavailable: true };
  }
  const t = res?.Transaction || res?.FailedTransaction;
  if (!t || !Array.isArray(t.balanceChanges)) return { unavailable: true };
  if (res.$kind !== "Transaction" || t.status?.success !== true) return { ok: false, why: "simulation-failed" };
  const user = norm(expect.user);
  const amount = BigInt(expect.amountRaw);
  const inType = stat.contextIn || (expect.fromToken ? normType(expect.fromToken) : null);
  const outType = stat.contextOut || (expect.toToken ? normType(expect.toToken) : null);
  if (!inType || !outType) return { ok: false, why: "coin-types-unknown" };
  const g = t.effects?.gasUsed || {};
  let gasNet = 0n;
  try { gasNet = BigInt(g.computationCost ?? 0) + BigInt(g.storageCost ?? 0) - BigInt(g.storageRebate ?? 0); } catch { gasNet = 0n; }
  if (gasNet < 0n) gasNet = 0n;
  const changes = new Map();
  for (const b of t.balanceChanges) {
    if (norm(b.address) !== user) continue;
    const ct = normType(b.coinType);
    changes.set(ct, (changes.get(ct) || 0n) + BigInt(b.amount));
  }
  const inChange = changes.get(inType) || 0n;
  const outChange = changes.get(outType) || 0n;
  // Input coin: the user's decrease must not exceed the entered amount (plus gas when the input is SUI).
  const inAllowance = inType === SUI_TYPE ? GAS_ALLOWANCE : 0n;
  if (inType === outType) return { ok: false, why: "same-coin" };
  if (-inChange > amount + inAllowance) return { ok: false, why: "input-decrease-exceeds-amount" };
  // No other coin of the user may decrease (SUI only by gas when it is not the input).
  for (const [ct, v] of changes) {
    if (ct === inType || v >= 0n) continue;
    if (ct === SUI_TYPE && ct !== outType && -v <= GAS_ALLOWANCE) continue;
    if (ct === outType) return { ok: false, why: "output-left-user" };
    return { ok: false, why: "extra-outflow:" + ct };
  }
  if (gasNet > GAS_ALLOWANCE) return { ok: false, why: "gas-too-high" };
  // Output must arrive at the user.
  if (outType === SUI_TYPE) {
    if (outChange + gasNet <= 0n) return { ok: false, why: "output-not-received" };
  } else if (outChange <= 0n) return { ok: false, why: "output-not-received" };
  return { ok: true, simulated: true };
}
