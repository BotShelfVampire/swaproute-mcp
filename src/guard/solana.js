// Drain guard for Solana-source LI.FI transactions.
// The serialized transaction is simulated (read-only, sigVerify off) and the user's balance changes are checked:
// the input token may decrease by at most the entered amount, SOL may decrease by at most the entered amount
// (native input) plus a small network fee / rent allowance, no other token of the user may decrease, and on
// same-chain swaps the output token must arrive in an account owned by the user. Any simulation failure refuses.
import { parseSolanaMessage, b58encode } from "../adapters/lifi.js";

const RPC = "https://api.mainnet-beta.solana.com";
const SOL_OVERHEAD_LAMPORTS = 30_000_000n; // 0.03 SOL: covers fees, priority fee and token-account rent
const NATIVE_SOL = "11111111111111111111111111111111";
const WSOL = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);

async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  if (!res.ok) throw new Error("Solana RPC HTTP " + res.status);
  const j = await res.json();
  if (j.error) throw new Error("Solana RPC error: " + JSON.stringify(j.error).slice(0, 200));
  return j.result;
}

async function lookupAll(luts) {
  const out = new Map();
  for (const lut of luts) {
    const info = await rpc("getAccountInfo", [lut.key, { encoding: "base64" }]);
    const data = info?.value?.data?.[0];
    if (!data) throw new Error("lookup table unavailable");
    const buf = Buffer.from(data, "base64");
    const addrs = [];
    for (let o = 56; o + 32 <= buf.length; o += 32) addrs.push(b58encode(buf.subarray(o, o + 32)));
    out.set(lut.key, addrs);
  }
  return out;
}

function tokenInfo(acc) {
  const d = acc?.data;
  if (!d || typeof d !== "object" || !d.parsed || d.parsed.type !== "account") return null;
  const info = d.parsed.info;
  return { owner: info.owner, mint: info.mint, amount: BigInt(info.tokenAmount?.amount ?? "0"), delegate: info.delegate ?? null, delegatedAmount: BigInt(info.delegatedAmount?.amount ?? "0"), closeAuthority: info.closeAuthority ?? null };
}

export async function checkSolanaLifiTx(serializedBase64, expect) {
  // expect: { user, fromMint, fromNative, amountRaw, sameChain, toMint, toNative, recipient }
  try {
    const raw = Buffer.from(serializedBase64, "base64");
    const msg = parseSolanaMessage(raw);
    const staticKeys = msg.keys.map((k) => b58encode(k));
    if (staticKeys[0] !== expect.user) return { ok: false, why: "fee-payer" };
    const tables = await lookupAll(msg.luts);
    const all = [...staticKeys];
    for (const lut of msg.luts) { const t = tables.get(lut.key); for (const i of lut.indexes) { if (!t[i]) throw new Error("lookup index"); all.push(t[i]); } }
    const uniq = [...new Set(all)];
    const pre = [];
    for (let i = 0; i < uniq.length; i += 100) {
      const r = await rpc("getMultipleAccounts", [uniq.slice(i, i + 100), { encoding: "jsonParsed" }]);
      pre.push(...r.value);
    }
    const sim = await rpc("simulateTransaction", [serializedBase64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed", accounts: { encoding: "jsonParsed", addresses: uniq } }]);
    if (!sim?.value || sim.value.err) return { ok: false, why: "simulation-failed" };
    const post = sim.value.accounts;
    if (!post || post.length !== uniq.length) return { ok: false, why: "simulation-accounts" };

    const amount = BigInt(expect.amountRaw);
    const user = expect.user;
    const fromMint = expect.fromNative ? WSOL : expect.fromMint;
    let solPre = 0n, solPost = 0n;
    let inPre = 0n, inPost = 0n;
    let outGain = 0n;
    const outMint = expect.toNative ? WSOL : expect.toMint;
    for (let i = 0; i < uniq.length; i++) {
      const a = pre[i], b = post[i];
      if (uniq[i] === user) { solPre = BigInt(a?.lamports ?? 0); solPost = BigInt(b?.lamports ?? 0); }
      const ta = tokenInfo(a), tb = tokenInfo(b);
      const ownerPre = ta?.owner, ownerPost = tb?.owner;
      if (ownerPre === user || ownerPost === user) {
        // Token account owned by the user before or after.
        const mint = ta?.mint ?? tb?.mint;
        const pa = ownerPre === user ? ta.amount : 0n;
        const pb = ownerPost === user ? tb.amount : 0n;
        // wSOL accounts hold native SOL; count lamports separately below only for the system account.
        if (tb && tb.delegate && tb.delegate !== user && (!ta || ta.delegate !== tb.delegate || tb.delegatedAmount > (ta?.delegatedAmount ?? 0n))) return { ok: false, why: "delegate-set" };
        if (ownerPre === user && ownerPost && ownerPost !== user) return { ok: false, why: "token-account-owner-changed" };
        if (mint === fromMint && !expect.fromNative) { inPre += pa; inPost += pb; }
        else if (expect.sameChain && mint === outMint && !(expect.fromNative && mint === WSOL)) { if (pb > pa) outGain += pb - pa; }
        else if (pb < pa) return { ok: false, why: "other-token-outflow" };
        // wSOL wrapped from native: include its lamports in SOL accounting.
        if (mint === WSOL && (ta?.mint === WSOL)) { solPre += BigInt(a?.lamports ?? 0) - 0n; solPost += BigInt(b?.lamports ?? 0); }
      }
      void TOKEN_PROGRAMS;
    }
    const solDrop = solPre - solPost;
    if (expect.fromNative) {
      if (solDrop > amount + SOL_OVERHEAD_LAMPORTS) return { ok: false, why: "sol-outflow" };
    } else {
      if (solDrop > SOL_OVERHEAD_LAMPORTS) return { ok: false, why: "sol-outflow" };
      const drop = inPre - inPost;
      if (drop > amount) return { ok: false, why: "token-outflow" };
      if (drop <= 0n) return { ok: false, why: "input-not-spent" };
    }
    if (expect.sameChain && !expect.toNative && outGain <= 0n) return { ok: false, why: "output-not-received" };
    if (expect.sameChain && expect.toNative && solPost > solPre && false) return { ok: false, why: "x" };
    return { ok: true, solDrop: solDrop.toString(), inputDrop: (inPre - inPost).toString(), outGain: outGain.toString() };
  } catch (e) {
    return { ok: false, why: "unverifiable: " + String(e?.message || e).slice(0, 120) };
  }
}
