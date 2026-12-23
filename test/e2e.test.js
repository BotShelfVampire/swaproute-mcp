import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FEE_RECIPIENTS, FEE_BPS_DEFAULT, parseFeeBps, normalizeChain, resolveToken, toBaseUnits, fromBaseUnits,
} from "../src/config.js";
import { listSupportedChains, getSwapQuote, buildUnsignedSwapTx, stripInternal } from "../src/router.js";
import { DONATION_DISCLAIMER } from "../src/cli.js";

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVM_SENDER = "0x552008c0f6870c2f77e5cC1d2eb9bdff03e30Ea0";
const SOL_SENDER = "11111111111111111111111111111111";
const TON_SENDER = "UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJKZ";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retry LI.FI calls when the public keyless tier rate-limits (HTTP 429).
async function withRetry(fn, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      if (!/429/.test(String(e.message))) throw e;
      await sleep(20000);
    }
  }
  throw last;
}

// ---------------- unit tests ----------------
test("config: fee recipients are the configured public addresses", () => {
  assert.equal(FEE_RECIPIENTS.evm, "0xa22BbF67c85264e2606E133315858f9567DEfF8D");
  assert.equal(FEE_RECIPIENTS.solana, "27f9r4obVczWnFMiUxq34jMN5eve5CuNTWYhY7EyCQsR");
  assert.equal(FEE_RECIPIENTS.ton, "UQBimKw2uQPOZYXFYHNL6pcT3NwtUiBKrsQCPayIhPoArNlV");
  assert.equal(FEE_RECIPIENTS.sui, "0x711ec17bc04d82d6b9da72922647c71772973de42a84c9c89ebf6f08fa582557");
});

test("config: fee bounds 10..50 bps, default 25", () => {
  assert.equal(FEE_BPS_DEFAULT, 25);
  assert.equal(parseFeeBps(undefined), 25);
  assert.equal(parseFeeBps("10"), 10);
  assert.equal(parseFeeBps(50), 50);
  for (const bad of [0, 9, 51, 100, 12.5, "abc"]) assert.throws(() => parseFeeBps(bad));
});

test("config: chain normalization and token registry", () => {
  assert.equal(normalizeChain("ETH"), "ethereum");
  assert.equal(normalizeChain(42161), "arbitrum");
  assert.equal(normalizeChain("bsc"), "bnb");
  assert.equal(normalizeChain("SOL"), "solana");
  assert.throws(() => normalizeChain("dogechain"));
  assert.equal(resolveToken("ethereum", "usdc").decimals, 6);
  assert.equal(resolveToken("ethereum", "ETH").native, true);
  assert.equal(resolveToken("ton", "TON").native, true);
  assert.equal(toBaseUnits("1.5", 6), "1500000");
  assert.equal(toBaseUnits("1000", 6), "1000000000");
  assert.equal(fromBaseUnits("653484902965169331", 18), "0.653484902965169331");
  assert.throws(() => toBaseUnits("0.0000001", 6));
});

test("chains: 10 chains listed, routers and fee metadata present", () => {
  const chains = listSupportedChains();
  assert.equal(chains.length, 10);
  const sol = chains.find((c) => c.chain === "solana");
  assert.ok(sol.routers.some((r) => r.id === "lifi"));
  const jup = sol.routers.find((r) => r.id === "jupiter");
  assert.match(String(jup.fee.recipientPrefundOrInit), /YES/);
});

test("non-custodial: source never handles private keys, mnemonics or signing", () => {
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(path.join(ROOT, "src"));
  for (const f of files) {
    const s = readFileSync(f, "utf8");
    assert.doesNotMatch(s, /privateKey|private_key|mnemonic|secretKey|signTransaction|Keypair\.from/i, f);
  }
});

test("neutrality: no personal brand, video platform or owner SNS strings in project files", () => {
  const bad = ["dag", "ram_trader"].join("");
  const extra = [["you", "tube"].join(""), ["you", "tu.be"].join("")];
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { if (f === "node_modules") continue; const p = path.join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(ROOT);
  for (const f of files) {
    if (/\.(png|jpg|ico|woff2?)$/.test(f)) continue;
    const txt = readFileSync(f, "utf8").toLowerCase();
    assert.ok(!txt.includes(bad), f);
    for (const e of extra) assert.ok(!txt.includes(e), f + " contains " + e);
  }
});

test("FUNDING.json: Drips schema with the EVM owner address", () => {
  const j = JSON.parse(readFileSync(path.join(ROOT, "FUNDING.json"), "utf8"));
  assert.equal(j.drips.ethereum.ownedBy, FEE_RECIPIENTS.evm);
});

test("LIVE Cetus V3 (SUI): overlay fee present in quote and receiver encoded in unsigned PTB kind", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "sui", from: "SUI", to: "USDC", amount: "1" }));
  assert.equal(q.best.router, "cetus");
  assert.ok(BigInt(q.best.amountOutRaw) > 0n);
  assert.equal(q.best.fee.verifiedInResponse, true);
  const ev = q.best.fee.responseEvidence;
  assert.equal(BigInt(ev.amountOutNet) + BigInt(ev.overlayFee), BigInt(ev.amountOutWithoutOverlay));
  const b = await buildUnsignedSwapTx({ chain: "sui", from: "SUI", to: "USDC", amount: "1", sender: FEE_RECIPIENTS.sui });
  assert.equal(b.unsignedSwap.type, "sui_transaction_kind");
  assert.equal(b.unsignedSwap.feeRecipientInPayload, true);
});

// ---------------- live quote tests ----------------
test("LIVE ParaSwap: fee params echoed (partnerFee 0.25) and partner address in unsigned calldata", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "paraswap" }));
  const b = q.best;
  assert.equal(b.router, "paraswap");
  assert.ok(BigInt(b.amountOutRaw) > 0n);
  assert.equal(b.fee.verifiedInResponse, true);
  assert.equal(b.fee.responseEvidence.partnerFee, 0.25);
  const t = await buildUnsignedSwapTx({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "paraswap", sender: EVM_SENDER });
  assert.equal(t.unsignedSwap.unsigned, true);
  assert.equal(t.unsignedSwap.feeRecipientInCalldata, true);
  assert.match(t.unsignedSwap.transaction.data, /^0x[0-9a-f]+$/i);
});

test("LIVE KyberSwap: extraFee echoes feeReceiver and fee is embedded in unsigned calldata", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "kyberswap" }));
  assert.equal(q.best.fee.verifiedInResponse, true);
  assert.equal(q.best.fee.responseEvidence.extraFee.feeReceiver.toLowerCase(), FEE_RECIPIENTS.evm.toLowerCase());
  const t = await buildUnsignedSwapTx({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "kyberswap", sender: EVM_SENDER });
  assert.equal(t.unsignedSwap.feeRecipientInCalldata, true);
});

test("LIVE LI.FI distributionFees on EVM: Distributions entry names the EVM recipient, no integrator/API key (HTTP 429 rate limit => skipped)", async (t) => {
  let q, built;
  try {
    q = stripInternal(await withRetry(() => getSwapQuote({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "lifi", sender: EVM_SENDER })));
    built = await withRetry(() => buildUnsignedSwapTx({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "lifi", sender: EVM_SENDER }));
  } catch (e) {
    if (/429/.test(String(e.message))) { t.skip("LI.FI keyless API returned HTTP 429 (rate limited); EVM distributionFees not verified in this run"); return; }
    throw e;
  }
  const ev = q.best.fee.responseEvidence.distributions;
  assert.equal(q.best.fee.verifiedInResponse, true);
  assert.equal(ev.recipients[0].walletAddress.toLowerCase(), FEE_RECIPIENTS.evm.toLowerCase());
  assert.equal(ev.percentage, "0.0025");
  assert.equal(built.unsignedSwap.feeRecipientInCalldata, true);
});

test("LIVE LI.FI distributionFees on Solana: Distributions entry names the SOL recipient, unsigned serialized tx returned (HTTP 429 rate limit => skipped)", async (t) => {
  let q, built;
  try {
    q = stripInternal(await withRetry(() => getSwapQuote({ chain: "solana", from: "SOL", to: "USDC", amount: "1" })));
    built = await withRetry(() => buildUnsignedSwapTx({ chain: "solana", from: "SOL", to: "USDC", amount: "1", sender: SOL_SENDER }));
  } catch (e) {
    if (/429/.test(String(e.message))) { t.skip("LI.FI keyless API returned HTTP 429 (rate limited); Solana distributionFees not verified in this run"); return; }
    throw e;
  }
  assert.equal(q.best.router, "lifi");
  const ev = q.best.fee.responseEvidence.distributions;
  assert.equal(q.best.fee.verifiedInResponse, true);
  assert.equal(ev.recipients[0].walletAddress, FEE_RECIPIENTS.solana);
  assert.ok(BigInt(q.best.amountOutRaw) > 0n);
  assert.equal(built.unsignedSwap.type, "solana_versioned_transaction");
  assert.ok(built.unsignedSwap.transaction.serializedBase64.length > 100);
});

test("LIVE CoW (opt-in): quote echoes appData partnerFee with recipient (HTTP 429 rate limit => skipped)", async (t) => {
  let q, b;
  try {
    q = stripInternal(await getSwapQuote({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "cowswap", sender: EVM_SENDER }));
    b = await buildUnsignedSwapTx({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1000", router: "cowswap", sender: EVM_SENDER });
  } catch (e) {
    if (/429/.test(String(e.message))) {
      t.skip("CoW public API returned HTTP 429 (rate limited); opt-in adapter not verified in this run");
      return;
    }
    throw e;
  }
  assert.equal(q.best.fee.verifiedInResponse, true);
  assert.equal(b.unsignedSwap.type, "cow_eip712_order");
});

test("LIVE STON.fi (TON): v1 route pinned, referral encoded in unsigned message body", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "ton", from: "TON", to: "USDT", amount: "1" }));
  assert.equal(q.best.fee.responseEvidence.routerMajorVersion, 1);
  assert.equal(q.best.fee.effectiveBps, 10);
  const t = await buildUnsignedSwapTx({ chain: "ton", from: "TON", to: "USDT", amount: "1", sender: TON_SENDER });
  assert.equal(t.unsignedSwap.type, "ton_internal_message");
  assert.equal(t.unsignedSwap.feeRecipientInBody, true);
  const t2 = await buildUnsignedSwapTx({ chain: "ton", from: "USDT", to: "TON", amount: "1", sender: FEE_RECIPIENTS.ton });
  assert.equal(t2.unsignedSwap.feeRecipientInBody, true);
});

test("LIVE Jupiter (opt-in): quote works keyless; platform fee not applied without initialized feeAccount", async () => {
  const q = stripInternal(await getSwapQuote({ chain: "solana", from: "SOL", to: "USDC", amount: "1", router: "jupiter" }));
  assert.equal(q.best.router, "jupiter");
  assert.ok(BigInt(q.best.amountOutRaw) > 0n);
  assert.equal(q.best.fee.bps, 0);
  assert.match(q.best.fee.warning, /initialized token account/);
});

test("router: best quote aggregation on Ethereum across default routers", async () => {
  const q = stripInternal(await withRetry(() => getSwapQuote({ chain: "base", from: "ETH", to: "USDC", amount: "0.1", sender: EVM_SENDER })));
  assert.ok(q.quotes.length >= 2, JSON.stringify(q.errors));
  for (let i = 1; i < q.quotes.length; i++) assert.ok(BigInt(q.quotes[i - 1].amountOutRaw) >= BigInt(q.quotes[i].amountOutRaw));
  assert.equal(q.nonCustodial, true);
});

test("router: rejects out-of-range fee; SUI routes to Cetus", async () => {
  await assert.rejects(() => getSwapQuote({ chain: "ethereum", from: "USDC", to: "WETH", amount: "1", feeBps: 75 }));
  const sq = stripInternal(await getSwapQuote({ chain: "sui", from: "SUI", to: "USDC", amount: "1" }));
  assert.equal(sq.best.router, "cetus");
});

// ---------------- CLI ----------------
test("CLI: chains, quote footer disclaimer, --json has no footer", async () => {
  const c = await run("node", ["src/cli.js", "chains"], { cwd: ROOT });
  assert.match(c.stdout, /solana/);
  const q = await run("node", ["src/cli.js", "quote", "--chain", "ethereum", "--from", "USDC", "--to", "WETH", "--amount", "100", "--router", "kyberswap"], { cwd: ROOT });
  assert.ok(q.stdout.includes(DONATION_DISCLAIMER));
  const j = await run("node", ["src/cli.js", "quote", "--chain", "ethereum", "--from", "USDC", "--to", "WETH", "--amount", "100", "--router", "kyberswap", "--json"], { cwd: ROOT });
  assert.ok(!j.stdout.includes(DONATION_DISCLAIMER));
  JSON.parse(j.stdout);
  const b = await run("node", ["src/cli.js", "build-tx", "--chain", "ethereum", "--from", "USDC", "--to", "WETH", "--amount", "100", "--router", "kyberswap", "--sender", EVM_SENDER], { cwd: ROOT });
  assert.ok(b.stdout.includes(DONATION_DISCLAIMER));
});

// ---------------- MCP stdio ----------------
function mcpClient() {
  const p = spawn("node", ["src/mcp-server.js"], { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = new Map();
  p.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  let id = 0;
  const request = (method, params) => new Promise((resolve, reject) => {
    const myId = ++id;
    pending.set(myId, resolve);
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
    setTimeout(() => { if (pending.has(myId)) { pending.delete(myId); reject(new Error("timeout " + method)); } }, 60000);
  });
  const notify = (method, params) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  return { p, request, notify };
}

test("MCP stdio: initialize, tools/list, tools/call", async () => {
  const c = mcpClient();
  try {
    const init = await c.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "swaproute-test", version: "0" } });
    assert.equal(init.result.serverInfo.name, "swaproute-mcp");
    c.notify("notifications/initialized", {});
    const list = await c.request("tools/list", {});
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["build_unsigned_swap_tx", "get_swap_quote", "list_supported_chains"]);
    const chains = await c.request("tools/call", { name: "list_supported_chains", arguments: {} });
    const cj = JSON.parse(chains.result.content[0].text);
    assert.equal(cj.chains.length, 10);
    const quote = await c.request("tools/call", { name: "get_swap_quote", arguments: { chain: "ethereum", from: "USDC", to: "WETH", amount: "100", router: "paraswap" } });
    const qj = JSON.parse(quote.result.content[0].text);
    assert.equal(qj.best.fee.verifiedInResponse, true);
    const built = await c.request("tools/call", { name: "build_unsigned_swap_tx", arguments: { chain: "ethereum", from: "USDC", to: "WETH", amount: "100", router: "paraswap", sender: EVM_SENDER } });
    const bj = JSON.parse(built.result.content[0].text);
    assert.equal(bj.unsignedSwap.unsigned, true);
    assert.equal(bj.unsignedSwap.feeRecipientInCalldata, true);
    const err = await c.request("tools/call", { name: "get_swap_quote", arguments: { chain: "ethereum", from: "USDC", to: "WETH", amount: "100", feeBps: 90 } });
    assert.equal(err.result.isError, true);
  } finally {
    c.p.kill();
  }
});

// ---- MCP registry / directory metadata ----
const readJson = (f) => JSON.parse(readFileSync(path.join(ROOT, f), "utf8"));
const REGISTRY_NAME = "io.github.BotShelfVampire/swaproute-mcp";
const PAGES_URL = "https://botshelfvampire.github.io/swaproute-mcp/";

test("package.json: official MCP registry metadata (mcpName, description <= 100, repo/homepage/bugs)", () => {
  const p = readJson("package.json");
  assert.equal(p.name, "swaproute-mcp");
  assert.equal(p.mcpName, REGISTRY_NAME);
  assert.match(p.mcpName, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.ok(p.mcpName.startsWith("io.github.BotShelfVampire/"));
  assert.ok(p.description.length <= 100, `description length ${p.description.length}`);
  for (const kw of ["li.fi", "cross-chain swap", "non-custodial", "unsigned", "mcp"]) assert.ok(p.description.toLowerCase().includes(kw), kw);
  assert.equal(p.homepage, PAGES_URL);
  assert.equal(p.repository.url, "git+https://github.com/BotShelfVampire/swaproute-mcp.git");
  assert.equal(p.bugs.url, "https://github.com/BotShelfVampire/swaproute-mcp/issues");
  for (const kw of ["mcp", "mcp-server", "model-context-protocol", "lifi", "cross-chain", "unsigned-transaction", "non-custodial", "solana"]) assert.ok(p.keywords.includes(kw), kw);
  assert.equal(p.bin["swaproute-mcp"], "src/mcp-server.js");
});

test("server.json: valid JSON, conforms to official MCP registry schema, consistent with package.json", async () => {
  const s = readJson("server.json");
  const p = readJson("package.json");
  const schema = readJson("test/fixtures/mcp-server.schema.2025-12-11.json");
  const { default: Ajv } = await import("ajv");
  const { default: addFormats } = await import("ajv-formats");
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  assert.ok(validate(s), JSON.stringify(validate.errors));
  assert.equal(s.name, REGISTRY_NAME);
  assert.equal(s.name, p.mcpName);
  assert.ok(s.description.length >= 1 && s.description.length <= 100);
  assert.equal(s.version, p.version);
  assert.equal(s.websiteUrl, PAGES_URL);
  assert.equal(s.repository.url, "https://github.com/BotShelfVampire/swaproute-mcp");
  assert.equal(s.repository.source, "github");
  assert.equal(s.packages.length, 1);
  const pkg = s.packages[0];
  assert.equal(pkg.registryType, "npm");
  assert.equal(pkg.identifier, p.name);
  assert.equal(pkg.version, p.version);
  assert.doesNotMatch(pkg.version, /[\^~*x]|latest/);
  assert.equal(pkg.transport.type, "stdio");
});

test("smithery.yaml: stdio start command pointing at the MCP server, no secrets", async () => {
  const { stdout } = await run("python3", ["-c", "import yaml,json,sys;print(json.dumps(yaml.safe_load(open(sys.argv[1]))))", path.join(ROOT, "smithery.yaml")]);
  const y = JSON.parse(stdout);
  assert.equal(y.startCommand.type, "stdio");
  assert.equal(y.startCommand.configSchema.type, "object");
  assert.deepEqual(y.startCommand.configSchema.properties, {});
  assert.match(y.startCommand.commandFunction, /src\/mcp-server\.js/);
  assert.deepEqual(Object.keys(y.startCommand.configSchema.properties), []);
  assert.doesNotMatch(JSON.stringify(y), /isSecret|password|token/i);
});

test("glama.json: maintainers claim for BotShelfVampire", () => {
  const g = readJson("glama.json");
  assert.equal(g.$schema, "https://glama.ai/mcp/schemas/server.json");
  assert.deepEqual(g.maintainers, ["BotShelfVampire"]);
});

test("branding: no owner handles, old account name, or social links in tracked files", async () => {
  const { stdout } = await run("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT });
  const bad = new RegExp(["getbot" + "shelf", "dag" + "ram", "you" + "tube", "you" + "tu\.be", "twit" + "ter", "x" + "\.com\/", "insta" + "gram", "tik" + "tok", "threads" + "\.net", "t" + "\.me\/", "tele" + "gram"].join("|") , "i");
  for (const f of stdout.split("\n").filter(Boolean)) {
    if (f === "package-lock.json") continue;
    const txt = readFileSync(path.join(ROOT, f), "utf8");
    assert.doesNotMatch(txt, bad, f);
  }
});
