// SwapRoute cross-chain page. Bridges the same asset between EVM chains through Across (SpokePool
// deposit / SpokePoolPeriphery depositNative), not LI.FI. Used while LI.FI quotes are rate limited.
// Same-asset routes (USDC, USDT, ETH) use the Across deposit directly. Cross-asset routes (for example
// USDC on one chain to ETH on another) use Across swapAndBridge, which swaps on the origin chain first;
// the source swap is decoded and checked too. Routes that swap on the destination chain are decoded too and allowed only when they spend the bridged amount and pay the connected wallet.
// Non-custodial: the unsigned transaction is signed and sent by the user's own wallet.
// One click on "Swap" fetches the quote and opens one confirmation screen; only
// "Confirm swap" asks the wallet to sign.
// The fee (0.25%) and its recipient are fixed here and never read from the URL, cookies or storage.
(function () {
  "use strict";
  var FEE_RECIPIENT = "0xa22bbf67c85264e2606e133315858f9567deff8d";
  var FEE_BPS = 25n;
  var API = "https://app.across.to/api/swap/approval";
  var ZERO = "0x0000000000000000000000000000000000000000";
  var PERIPHERY = "0x97ccdbea4632140639ad5ea9b944aa034eb15fd4";
  var SUFFIX = "73c0de";
  var CHAINS = {
    ethereum: { id: 1, name: "Ethereum", spoke: "0x5c7bcd6e7de5423a257d81b442095a1a6ced35c5", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", rpc: "https://ethereum-rpc.publicnode.com", ex: "https://etherscan.io/tx/",
      tokens: { ETH: [ZERO, 18], USDC: ["0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", 6], USDT: ["0xdac17f958d2ee523a2206206994597c13d831ec7", 6] } },
    optimism: { id: 10, name: "Optimism", spoke: "0x6f26bf09b1c792e3228e5467807a900a503c0281", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: "0x4200000000000000000000000000000000000006", rpc: "https://optimism-rpc.publicnode.com", ex: "https://optimistic.etherscan.io/tx/",
      tokens: { ETH: [ZERO, 18], USDC: ["0x0b2c639c533813f4aa9d7837caf62653d097ff85", 6], USDT: ["0x94b008aa00579c1307b0ef2c499ad98a8ce58e58", 6] } },
    arbitrum: { id: 42161, name: "Arbitrum", spoke: "0xe35e9842fceaca96570b734083f4a58e8f7c5f2a", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", rpc: "https://arbitrum-one-rpc.publicnode.com", ex: "https://arbiscan.io/tx/",
      tokens: { ETH: [ZERO, 18], USDC: ["0xaf88d065e77c8cc2239327c5edb3a432268e5831", 6], USDT: ["0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", 6] } },
    base: { id: 8453, name: "Base", spoke: "0x09aea4b2242abc8bb4bb78d537a67a245a7bec64", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: "0x4200000000000000000000000000000000000006", rpc: "https://base-rpc.publicnode.com", ex: "https://basescan.org/tx/",
      tokens: { ETH: [ZERO, 18], USDC: ["0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", 6] } },
    polygon: { id: 137, name: "Polygon", spoke: "0x9295ee1d8c5b022be115a2ad3c30c72e34e7f096", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: null, rpc: "https://polygon-bor-rpc.publicnode.com", ex: "https://polygonscan.com/tx/",
      tokens: { USDC: ["0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", 6], USDT: ["0xc2132d05d31c914a87c6611c10748aeb04b58e8f", 6] } },
    bnb: { id: 56, name: "BNB Chain", spoke: "0x4e8e101924ede233c13e2d8622dc8aed2872d505", handler: "0x0f7ae28de1c8532170ad4ee566b5801485c13a0e", emitter: "0xbf75133b48b0a42ab9374027902e83c5e2949034", weth: null, rpc: "https://bsc-rpc.publicnode.com", ex: "https://bscscan.com/tx/",
      tokens: { USDC: ["0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", 18], USDT: ["0x55d398326f99059ff775485246999027b3197955", 18] } },
    avalanche: { id: 43114, name: "Avalanche", spoke: "0xfe9d541c92e4e90437c7152a00244886de37a658", handler: "0x9610954acdca5ff7905f051a040ce33fe613c60e", emitter: "0x25b15fc38d6a2c13feddd9cb51f184f7cf0d4c11", weth: null, rpc: "https://avalanche-c-chain-rpc.publicnode.com", ex: "https://snowtrace.io/tx/",
      tokens: { USDC: ["0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", 6], USDT: ["0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7", 6] } }
  };
  // Across bridge representations on each origin chain (the asset that is deposited for a given destination asset).
  var BRIDGE = {
    ethereum: { ETH: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", USDC: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", USDT: "0xdac17f958d2ee523a2206206994597c13d831ec7" },
    optimism: { ETH: "0x4200000000000000000000000000000000000006", USDC: "0x0b2c639c533813f4aa9d7837caf62653d097ff85", USDT: "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58" },
    arbitrum: { ETH: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", USDC: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", USDT: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9" },
    base: { ETH: "0x4200000000000000000000000000000000000006", USDC: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", USDT: "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2" },
    polygon: { ETH: "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", USDC: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", USDT: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f" },
    bnb: { ETH: "0x2170ed0880ac9a755fd29b2688956bd959f933f8", USDC: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", USDT: "0x55d398326f99059ff775485246999027b3197955" },
    avalanche: { USDC: "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", USDT: "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7" }
  };
  Object.keys(BRIDGE).forEach(function (k) { CHAINS[k].bridge = BRIDGE[k]; });
  var MSG = {
    loading: "Getting a route\u2026", noWallet: "No EVM wallet found in this browser. Install a wallet extension to swap.",
    rejected: "The request was declined in the wallet.", badTarget: "The transaction could not be verified (unexpected target, amount, receiver or fee), so it was stopped.",
    badAmount: "Enter an amount greater than zero.", sameChain: "Choose two different chains.", noRoute: "No bridge route is available for this pair right now.",
    connect: "Connect wallet", approving: "Approve the token in your wallet\u2026", sending: "Confirm the bridge in your wallet\u2026",
    switching: "Switch your wallet to the origin chain\u2026", sent: "Transaction sent: ", stale: "The quote expired. Go back and press Swap again.",
    changed: "The connected wallet changed. Go back and press Swap again.", lowOut: "The route would return too little, so it was stopped."
  };
  var m = MSG;
  var $ = function (id) { return document.getElementById(id); };
  var account = null, last = null, busy = false;

  function status(msg, err) { var el = $("sw-status"); el.textContent = msg || ""; el.className = err ? "status err" : "status"; }
  function cstatus(msg, err) { var el = $("cf-status"); el.textContent = msg || ""; el.className = err ? "status err" : "status"; }
  function provider() { return window.ethereum && typeof window.ethereum.request === "function" ? window.ethereum : null; }
  function short(a) { return a ? a.slice(0, 6) + "\u2026" + a.slice(-4) : ""; }
  function showWallet() { $("sw-wallet").textContent = account ? short(account) : ""; }
  function lc(a) { return String(a || "").toLowerCase(); }
  function bare(a) { return lc(a).replace(/^0x/, ""); }

  var HAS_DOM = typeof window !== "undefined" && typeof document !== "undefined" && !!document.getElementById("sw-quote");
  if (HAS_DOM) Object.keys(CHAINS).forEach(function (c) {
    ["sw-fc", "sw-tc"].forEach(function (id) { var o = document.createElement("option"); o.value = c; o.textContent = CHAINS[c].name; $(id).appendChild(o); });
  });
  if (HAS_DOM) $("sw-fc").value = "arbitrum"; if (HAS_DOM) $("sw-tc").value = "base";
  function fillFrom() {
    var c = CHAINS[$("sw-fc").value], names = Object.keys(c.tokens), sel = $("sw-ft"), prev = sel.value;
    sel.textContent = "";
    names.forEach(function (t) { var o = document.createElement("option"); o.value = t; o.textContent = t; sel.appendChild(o); });
    sel.value = names.indexOf(prev) >= 0 ? prev : (names.indexOf("USDC") >= 0 ? "USDC" : names[0]);
    fillTo();
  }
  function fillTo() {
    var t = $("sw-ft").value, d = CHAINS[$("sw-tc").value], sel = $("sw-tt"), prev = sel.value;
    sel.textContent = "";
    var names = Object.keys(d.tokens);
    names.forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = n; sel.appendChild(o); });
    sel.value = names.indexOf(prev) >= 0 ? prev : (d.tokens[t] ? t : names[0]);
  }
  if (HAS_DOM) fillFrom();
  function reset() { last = null; $("sw-preview").textContent = "-"; status(""); closeModal(); }
  if (HAS_DOM) $("sw-fc").onchange = function () { fillFrom(); reset(); };
  if (HAS_DOM) $("sw-tc").onchange = function () { fillTo(); reset(); };
  if (HAS_DOM) ["sw-ft", "sw-amt", "sw-tt"].forEach(function (id) { $(id).addEventListener("change", function () { if (id === "sw-ft") fillTo(); reset(); }); });

  function toBase(amount, dec) {
    var s = String(amount || "").trim().replace(",", ".");
    if (!/^\d*(\.\d*)?$/.test(s) || !/\d/.test(s)) return null;
    var parts = s.split("."), frac = (parts[1] || "").slice(0, dec).padEnd(dec, "0");
    var v = BigInt(parts[0] || "0") * (10n ** BigInt(dec)) + BigInt(frac || "0");
    return v > 0n ? v : null;
  }
  function fromBase(raw, dec) {
    var v = BigInt(raw), d = 10n ** BigInt(dec), i = v / d, f = (v % d).toString().padStart(dec, "0").slice(0, 6).replace(/0+$/, "");
    return i.toString() + (f ? "." + f : "");
  }
  function pad32(h) { return String(h).replace(/^0x/, "").toLowerCase().padStart(64, "0"); }
  function hexQty(v) { return "0x" + BigInt(v).toString(16); }
  function scale(v, fromDec, toDec) { return toDec >= fromDec ? v * (10n ** BigInt(toDec - fromDec)) : v / (10n ** BigInt(fromDec - toDec)); }

  // ---------------- ABI reader (strict) ----------------
  function Reader(hex) { this.h = hex; }
  Reader.prototype.word = function (off) {
    if (!Number.isSafeInteger(off) || off < 0 || (off + 32) * 2 > this.h.length) throw new Error("short");
    return this.h.slice(off * 2, (off + 32) * 2);
  };
  Reader.prototype.uint = function (off) { return BigInt("0x" + this.word(off)); };
  Reader.prototype.addr = function (off) { var w = this.word(off); if (!/^0{24}/.test(w)) throw new Error("dirty"); return w.slice(24); };
  Reader.prototype.b32addr = function (off) { var w = this.word(off); if (!/^0{24}/.test(w)) throw new Error("nonevm"); return w.slice(24); };
  Reader.prototype.off = function (off) { var v = this.uint(off); if (v > 100000n || v % 32n !== 0n) throw new Error("offset"); return Number(v); };
  Reader.prototype.bytes = function (off) {
    var len = this.uint(off); if (len > 100000n) throw new Error("len");
    var n = Number(len), start = (off + 32) * 2, end = start + n * 2;
    if (end > this.h.length) throw new Error("short");
    var padded = start + Math.ceil(n / 32) * 64;
    if (padded > this.h.length) throw new Error("short");
    if (!/^0*$/.test(this.h.slice(end, padded))) throw new Error("padding");
    return { data: this.h.slice(start, end), end: padded / 2 };
  };

  // Decodes Across MulticallHandler Instructions: abi.encode(Instructions) where
  // Instructions = (Call[] calls, address fallbackRecipient), Call = (address target, bytes callData, uint256 value).
  function decodeInstructions(msgHex) {
    var r = new Reader(msgHex);
    if (r.off(0) !== 32) throw new Error("wrap");
    var s = 32;
    var callsAt = s + r.off(s);
    var fallback = r.addr(s + 32);
    var n = Number(r.uint(callsAt));
    if (n > 10) throw new Error("n");
    var arr = callsAt + 32, calls = [];
    for (var i = 0; i < n; i++) {
      var c = arr + r.off(arr + 32 * i);
      var target = r.addr(c);
      var dAt = c + r.off(c + 32);
      var value = r.uint(c + 64);
      var b = r.bytes(dAt);
      calls.push({ target: target, value: value, data: b.data });
    }
    return { fallback: fallback, calls: calls };
  }

  // Checks the destination-chain handler instructions: the 0.25% fee goes to the fee recipient,
  // and everything left goes to the connected user. Anything else is refused.
  function checkInstructions(ins, x) {
    var H = bare(x.dst.handler), FEE = bare(FEE_RECIPIENT), user = bare(x.user);
    if (ins.fallback !== "0".repeat(40)) return "fallback";
    var fee = x.outputAmount * FEE_BPS / 10000n;
    var cs = ins.calls, i = 0;
    function isDrain(c, token) {
      return c.target === H && c.value === 0n && c.data.length === 8 + 128 && c.data.slice(0, 8) === "ef8738d3" &&
        c.data.slice(8 + 24, 8 + 64) === token && c.data.slice(8 + 64 + 24, 8 + 128) === user && /^0{24}/.test(c.data.slice(8, 8 + 24)) && /^0{24}/.test(c.data.slice(8 + 64, 8 + 64 + 24));
    }
    if (x.nativeOut) {
      var weth = bare(x.dst.weth);
      if (cs.length !== 5) return "calls";
      var u = cs[0];
      if (!(u.target === H && u.value === 0n && u.data === expectedUnwrap(weth))) return "unwrap";
      var f = cs[1];
      if (!(f.target === FEE && f.data === "" && f.value === fee)) return "fee";
      if (!isDrain(cs[2], "0".repeat(40))) return "drain-native";
      if (!isDrain(cs[3], weth)) return "drain-weth";
      i = 4;
    } else {
      var tok = bare(x.dstToken);
      if (cs.length !== 4) return "calls";
      var t = cs[0];
      if (!(t.target === tok && t.value === 0n && t.data.length === 8 + 128 && t.data.slice(0, 8) === "a9059cbb" &&
        /^0{24}/.test(t.data.slice(8, 8 + 24)) && t.data.slice(8 + 24, 8 + 64) === FEE && BigInt("0x" + t.data.slice(8 + 64, 8 + 128)) === fee)) return "fee";
      if (!isDrain(cs[1], tok)) return "drain";
      if (!isDrain(cs[2], tok)) return "drain";
      i = 3;
    }
    var e = cs[i];
    if (!(e.target === bare(x.dst.emitter) && e.value === 0n && e.data.slice(0, 8) === "d836083e")) return "emit";
    return null;
  }
  function expectedUnwrap(weth) {
    // makeCallWithBalance(WETH, abi.encodeCall(withdraw, (0)), 0, [(WETH, 4)])
    return "c41e8295" + pad32(weth) + pad32("80") + pad32("0") + pad32("e0") +
      pad32("24") + "2e1a7d4d" + "0".repeat(64) + "0".repeat(56) +
      pad32("1") + pad32(weth) + pad32("4");
  }

  // ---------------- Drain guard ----------------
  // Decodes the Across deposit calldata and refuses it unless:
  //  - the target is the pinned Across contract for the origin chain,
  //  - the depositor is the connected wallet and the input token and amount equal what was entered,
  //  - the native value equals the entered amount for ETH and is zero for tokens,
  //  - the destination chain and output token are the ones selected,
  //  - the destination recipient is the pinned Across MulticallHandler, whose instructions pay the
  //    0.25% fee to the fee recipient and send the rest to the connected wallet.
  // Unknown selectors, trailing data other than the known integrator tag, or undecodable data are refused.
  function guardAcross(tx, x) {
    try {
      var raw = lc(tx.data);
      if (!/^0x[0-9a-f]*$/.test(raw) || raw.length % 2 !== 0) return { ok: false, why: "hex" };
      var sel = raw.slice(0, 10);
      var body = raw.slice(10);
      if (body.slice(-6) !== SUFFIX) return { ok: false, why: "suffix" };
      body = body.slice(0, -6);
      var r = new Reader(body);
      var amount = BigInt(x.amountRaw), value = BigInt(tx.value || "0");
      var user = bare(x.user), to = lc(tx.to);
      var depositor, recipient, inputToken, inputAmount, outputToken, outputAmount, dstChain, msgAt, headEnd;
      if (sel === "0xad5425c6") {
        if (x.nativeIn) return { ok: false, why: "selector" };
        if (to !== lc(x.src.spoke)) return { ok: false, why: "target" };
        if (value !== 0n) return { ok: false, why: "value" };
        depositor = r.b32addr(0); recipient = r.b32addr(32); inputToken = r.b32addr(64); outputToken = r.word(96);
        inputAmount = r.uint(128); outputAmount = r.uint(160); dstChain = r.uint(192);
        msgAt = r.off(352); headEnd = 384;
        if (inputToken !== bare(x.srcToken)) return { ok: false, why: "asset" };
      } else if (sel === "0x609ea081") {
        if (!x.nativeIn) return { ok: false, why: "selector" };
        if (to !== PERIPHERY) return { ok: false, why: "target" };
        if (value !== amount) return { ok: false, why: "value" };
        if (r.addr(0) !== lc(x.src.spoke).slice(2)) return { ok: false, why: "spokepool" };
        depositor = r.addr(32); recipient = r.b32addr(64); inputToken = r.addr(96);
        inputAmount = r.uint(128); outputToken = r.word(160); outputAmount = r.uint(192); dstChain = r.uint(224);
        msgAt = r.off(384); headEnd = 416;
        if (inputToken !== bare(x.src.weth)) return { ok: false, why: "asset" };
      } else return { ok: false, why: "selector" };
      if (msgAt !== headEnd) return { ok: false, why: "layout" };
      if (depositor !== user) return { ok: false, why: "depositor" };
      if (recipient !== bare(x.dst.handler)) return { ok: false, why: "recipient" };
      if (inputAmount !== amount) return { ok: false, why: "amount" };
      if (dstChain !== BigInt(x.dst.id)) return { ok: false, why: "dst-chain" };
      var wantOut = x.nativeOut ? bare(x.dst.weth) : bare(x.dstToken);
      if (!/^0{24}/.test(outputToken) || outputToken.slice(24) !== wantOut) return { ok: false, why: "asset-out" };
      var scaledIn = scale(amount, x.srcDec, x.dstDec);
      if (outputAmount <= 0n || outputAmount > scaledIn) return { ok: false, why: "output-amount" };
      if (outputAmount * 100n < scaledIn * 90n) return { ok: false, why: "output-too-low" };
      var mb = r.bytes(msgAt);
      if (mb.end * 2 !== body.length) return { ok: false, why: "trailing" };
      var ins = decodeInstructions(mb.data);
      var why = checkInstructions(ins, { dst: x.dst, user: x.user, outputAmount: outputAmount, nativeOut: x.nativeOut, dstToken: x.dstToken });
      if (why) return { ok: false, why: why };
      return { ok: true, outputAmount: outputAmount, fee: outputAmount * FEE_BPS / 10000n };
    } catch (e) { return { ok: false, why: "decode" }; }
  }

  // ---------------- Cross-asset routes (Across swapAndBridge) ----------------
  // For routes that swap on the origin chain before bridging, Across returns
  // SpokePoolPeriphery.swapAndBridge(SwapAndDepositData). The periphery pulls the swap token from the
  // user, swaps it through an exchange inside its SwapProxy, and deposits the swap output into the
  // origin SpokePool with the destination recipient set to the MulticallHandler.
  var SWAP_PROXY = "1d1735bcf925d10b600279ce720da2673c2274c5";
  var ZEROX_ALLOWANCE_HOLDER = "0000000000001ff3684f28c67538d4d072c22734";
  var LIFI_DIAMOND = "1231deb6f5749ef6ce6943a275a1d3e7486f4eae";
  var ZEROX_SLIPPAGE_FEE = "f5c4f3dc02c3fb9279495a8fef7b0741da956157";
  // 0x Settler actions that pull the taker's funds from the AllowanceHolder (recipient must be the Settler).
  var VIP_ACTIONS = { "6a92dacb": 1, "3036d6a6": 1, "c1fb425e": 1, "4150c86c": 1, "441d2492": 1, "10cd6343": 1 };
  // Settler actions whose first argument is a recipient that receives a swap output.
  var RECIPIENT_ACTIONS = { "8d68a156": 1, "68f5ee25": 1, "fd8c38e1": 1, "2483fc95": 1, "ca9e5d0f": 1, "f5b99189": 1, "9b59756f": 1, "103b48be": 1, "6c5f9cf9": 1, "f61460f9": 1, "736180c8": 1 };
  // Settler actions without a recipient argument (they pay the Settler itself).
  var PLAIN_ACTIONS = { "38c9c147": 1, "a9354553": 1 };

  function isCleanAddr(w) { return /^0{24}/.test(w); }
  function dynArrayBytes(r, base, off) {
    var n = Number(r.uint(base + off));
    if (n > 32) throw new Error("n");
    var arr = base + off + 32, out = [];
    for (var i = 0; i < n; i++) {
      var e = arr + r.off(arr + 32 * i);
      out.push(r.bytes(e).data);
    }
    return out;
  }
  function dynString(r, base, off) { return r.bytes(base + off); }

  // Decodes the 0x source swap: AllowanceHolder.exec(operator, token, amount, target, data) with
  // data = Settler.execute((recipient, buyToken, minAmountOut), actions, zid).
  function decodeZeroExSwap(router, x, swapToken, bridgeIn, minExpected) {
    if (router.slice(0, 8) !== "2213bc0b") return "0x-selector";
    var h = router.slice(8), r = new Reader(h);
    var operator = r.addr(0), token = r.addr(32), amount = r.uint(64), target = r.addr(96);
    var dOff = r.off(128);
    if (dOff !== 160) return "0x-layout";
    if (token !== swapToken) return "0x-token";
    if (amount !== BigInt(x.amountRaw)) return "0x-amount";
    if (operator !== target) return "0x-operator";
    var db = r.bytes(dOff);
    if (db.end * 2 !== h.length) return "0x-trailing";
    var inner = db.data;
    if (inner.slice(0, 8) !== "1fff991f") return "settler-selector";
    var ih = inner.slice(8);
    var q = new Reader(ih);
    var recipient = q.addr(0), buy = q.addr(32), minOut = q.uint(64), aOff = q.off(96);
    if (aOff !== 160) return "settler-layout";
    if (recipient !== SWAP_PROXY) return "settler-recipient";
    if (buy !== bridgeIn) return "settler-buy";
    if (minOut < minExpected) return "settler-min";
    var acts = dynArrayBytes(q, 0, aOff);
    if (!acts.length) return "settler-actions";
    for (var i = 0; i < acts.length; i++) {
      var a = acts[i], sel = a.slice(0, 8), ah = a.slice(8), w0;
      if (ah.length < 64) return "action-short";
      w0 = ah.slice(0, 64);
      if (!isCleanAddr(w0)) return "action-dirty";
      w0 = w0.slice(24);
      if (VIP_ACTIONS[sel]) { if (w0 !== target) return "vip-recipient"; }
      else if (RECIPIENT_ACTIONS[sel]) { if (w0 !== target && w0 !== SWAP_PROXY) return "action-recipient"; }
      else if (sel === "5f80abae") { if (w0 !== ZEROX_SLIPPAGE_FEE && w0 !== SWAP_PROXY && w0 !== target) return "slippage-recipient"; }
      else if (PLAIN_ACTIONS[sel]) { /* no recipient */ }
      else return "action-unknown";
    }
    return null;
  }

  // Decodes the LI.FI source swap: swapTokensSingleV3ERC20ToERC20(bytes32,string,string,address receiver,
  // uint256 minAmount, SwapData) where SwapData = (callTo, approveTo, sendingAssetId, receivingAssetId,
  // fromAmount, callData, requiresDeposit).
  function decodeLifiSwap(router, x, swapToken, bridgeIn, minExpected) {
    if (router.slice(0, 8) !== "4666fc80") return "lifi-selector";
    var r = new Reader(router.slice(8));
    var iOff = r.off(32), rOff = r.off(64), receiver = r.addr(96), minAmount = r.uint(128), sOff = r.off(160);
    dynString(r, 0, iOff); dynString(r, 0, rOff);
    if (receiver !== SWAP_PROXY) return "lifi-receiver";
    if (minAmount < minExpected) return "lifi-min";
    var callTo = r.addr(sOff), approveTo = r.addr(sOff + 32), sending = r.addr(sOff + 64), receiving = r.addr(sOff + 96);
    var fromAmount = r.uint(sOff + 128), cOff = r.off(sOff + 160), reqDep = r.uint(sOff + 192);
    if (sending !== swapToken) return "lifi-sending";
    if (receiving !== bridgeIn) return "lifi-receiving";
    if (fromAmount !== BigInt(x.amountRaw)) return "lifi-amount";
    if (reqDep > 1n) return "lifi-deposit";
    if (callTo === "0".repeat(40) || approveTo === "0".repeat(40)) return "lifi-target";
    var user = bare(x.user);
    if (callTo === user || approveTo === user) return "lifi-target";
    var cd = r.bytes(sOff + cOff);
    if (cd.data.length < 8) return "lifi-calldata";
    return null;
  }


  // ---------------- Uniswap Universal Router (Across "uniswap/universal-router-02") ----------------
  // Across routes some origin swaps, and destination-chain swaps, through the Uniswap Universal
  // Router 2.1.2. Only the routers published by Uniswap for each chain are accepted.
  var UNI_UR = {
    1: "23617e59a5925b2a4bf75d73ff6711cd0b29de85",
    56: "dc264714f68d84cf29bc605589405e78bdbe7c9f",
    137: "dc264714f68d84cf29bc605589405e78bdbe7c9f",
    43114: "661e93cca42afacb172121ef892830ca3b70f08d"
  };
  var ADDR_THIS = "0".repeat(39) + "2";
  var CONTRACT_BALANCE = 1n << 255n;
  var UINT128_MAX = (1n << 128n) - 1n;
  // V4 hooks seen in Across routes on BNB Chain (a hook named by the route must be one of these or none).
  var KNOWN_V4_HOOKS = { "0000000000000000000000000000000000000000": 1, "b807c6b295a8d548f49419a75292218f4e8a2888": 1 };

  function paddedLen(n) { return 32 + Math.ceil(n / 32) * 32; }
  function decodeUniversalRouter(rc) {
    if (rc.slice(0, 8) !== "24856bc3") throw new Error("ur-selector");
    // Across appends its "unix" tag (756e6978 + 6 bytes) to the router calldata.
    if (rc.slice(-20, -12) !== "756e6978") throw new Error("ur-tag");
    rc = rc.slice(0, -20);
    var h = rc.slice(8), r = new Reader(h);
    if (r.off(0) !== 64) throw new Error("ur-layout");
    var cmds = r.bytes(64);
    if (r.off(32) !== 64 + paddedLen(cmds.data.length / 2)) throw new Error("ur-layout");
    var iAt = r.off(32);
    var n = Number(r.uint(iAt));
    if (n < 1 || n > 8 || cmds.data.length / 2 !== n) throw new Error("ur-count");
    var inputs = [], end = 0;
    var arr = iAt + 32;
    for (var i = 0; i < n; i++) {
      var e = arr + r.off(arr + 32 * i);
      var b = r.bytes(e);
      inputs.push(b.data);
      if (b.end > end) end = b.end;
    }
    if (end * 2 !== h.length) throw new Error("ur-trailing");
    var commands = [];
    for (var k = 0; k < n; k++) {
      var c = cmds.data.slice(2 * k, 2 * k + 2);
      if (parseInt(c, 16) & 0x80) throw new Error("ur-allow-revert");
      commands.push(c);
    }
    return { commands: commands, inputs: inputs };
  }
  // V3_SWAP_EXACT_IN(address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser)
  function decodeV3ExactIn(inp) {
    var r = new Reader(inp);
    var recipient = r.addr(0), amountIn = r.uint(32), minOut = r.uint(64), pOff = r.off(96), payer = r.uint(128);
    if (payer !== 0n) throw new Error("v3-layout");
    var pb, extra;
    if (pOff === 160) { pb = r.bytes(pOff); if (pb.end * 2 !== inp.length) throw new Error("v3-trailing"); }
    else if (pOff === 192) {
      // Newer router builds append an extra bytes argument; it must be empty.
      var xOff = r.off(160);
      pb = r.bytes(pOff);
      if (xOff !== pb.end) throw new Error("v3-layout");
      extra = r.bytes(xOff);
      if (extra.data.length !== 0 || extra.end * 2 !== inp.length) throw new Error("v3-trailing");
    } else throw new Error("v3-layout");
    var p = pb.data;
    if (p.length < 86 || (p.length - 40) % 46 !== 0) throw new Error("v3-path");
    var tokens = [p.slice(0, 40)];
    for (var k = 40; k < p.length; k += 46) tokens.push(p.slice(k + 6, k + 46));
    return { recipient: recipient, amountIn: amountIn, minOut: minOut, tokens: tokens };
  }
  // SWEEP(address token, address recipient, uint256 amountMin)
  function decodeSweep(inp) {
    if (inp.length !== 192) throw new Error("sweep-layout");
    var r = new Reader(inp);
    return { token: r.addr(0), recipient: r.addr(32), min: r.uint(64) };
  }
  // V4_SWAP input = abi.encode(bytes actions, bytes[] params)
  function decodeV4(inp) {
    var r = new Reader(inp);
    if (r.off(0) !== 64) throw new Error("v4-layout");
    var acts = r.bytes(64);
    if (r.off(32) !== 64 + paddedLen(acts.data.length / 2)) throw new Error("v4-layout");
    var pAt = r.off(32), n = Number(r.uint(pAt));
    if (n < 1 || n > 4 || acts.data.length / 2 !== n) throw new Error("v4-count");
    var params = [], end = 0, arr = pAt + 32;
    for (var i = 0; i < n; i++) {
      var b = r.bytes(arr + r.off(arr + 32 * i));
      params.push(b.data);
      if (b.end > end) end = b.end;
    }
    if (end * 2 !== inp.length) throw new Error("v4-trailing");
    var actions = [];
    for (var k = 0; k < n; k++) actions.push(acts.data.slice(2 * k, 2 * k + 2));
    return { actions: actions, params: params };
  }
  // SETTLE(Currency currency, uint256 amount, bool payerIsUser)
  function decodeSettle(p) {
    if (p.length !== 192) throw new Error("settle-layout");
    var r = new Reader(p), payer = r.uint(64);
    if (payer !== 0n) throw new Error("settle-payer");
    return { currency: r.addr(0), amount: r.uint(32) };
  }
  // TAKE(Currency currency, address recipient, uint256 amount)
  function decodeTake(p) {
    if (p.length !== 192) throw new Error("take-layout");
    var r = new Reader(p);
    return { currency: r.addr(0), recipient: r.addr(32), amount: r.uint(64) };
  }
  // SWAP_EXACT_IN(ExactInputParams) ; ExactInputParams = (Currency currencyIn, PathKey[] path,
  //   uint256[] minHopPriceX36, uint128 amountIn, uint128 amountOutMinimum)
  // PathKey = (Currency intermediateCurrency, uint256 fee, int24 tickSpacing, address hooks, bytes hookData)
  function decodeV4ExactIn(p) {
    var r = new Reader(p);
    if (r.off(0) !== 32) throw new Error("v4swap-layout");
    var s = 32, currencyIn = r.addr(s), pathOff = r.off(s + 32), hopOff = r.off(s + 64);
    var amountIn = r.uint(s + 96), minOut = r.uint(s + 128);
    if (amountIn > UINT128_MAX || minOut > UINT128_MAX) throw new Error("v4swap-uint128");
    if (pathOff !== 160) throw new Error("v4swap-layout");
    var pAt = s + pathOff, n = Number(r.uint(pAt));
    if (n < 1 || n > 4) throw new Error("v4swap-path");
    var arr = pAt + 32, path = [];
    for (var i = 0; i < n; i++) {
      var e = arr + r.off(arr + 32 * i);
      var cur = r.addr(e), hooks = r.addr(e + 96), hdOff = r.off(e + 128);
      var hd = r.bytes(e + hdOff);
      if (hd.data.length !== 0) throw new Error("v4swap-hookdata");
      if (!KNOWN_V4_HOOKS[hooks]) throw new Error("v4swap-hook");
      path.push(cur);
    }
    if (hopOff < pathOff + 32) throw new Error("v4swap-layout");
    var hops = Number(r.uint(s + hopOff));
    if (hops !== 0 && hops !== n) throw new Error("v4swap-hops");
    var endAt = s + hopOff + 32 + 32 * hops;
    if (endAt * 2 !== p.length) throw new Error("v4swap-trailing");
    return { currencyIn: currencyIn, path: path, amountIn: amountIn, minOut: minOut };
  }
  // A V4 swap block: SETTLE, SWAP_EXACT_IN, TAKE in either order (SETTLE before or after the swap),
  // with the swap paying for its input from the router's own balance (payerIsUser = false).
  function v4Block(v4) {
    var a = v4.actions.join("");
    var settle, swap, take;
    if (a === "0b070e") { settle = decodeSettle(v4.params[0]); swap = decodeV4ExactIn(v4.params[1]); take = decodeTake(v4.params[2]); }
    else if (a === "070b0e") { swap = decodeV4ExactIn(v4.params[0]); settle = decodeSettle(v4.params[1]); take = decodeTake(v4.params[2]); }
    else throw new Error("v4-actions");
    if (settle.currency !== swap.currencyIn) throw new Error("v4-settle-currency");
    return { settle: settle, swap: swap, take: take, out: swap.path[swap.path.length - 1] };
  }

  // Origin-chain Uniswap swap: the SwapProxy sends the entered swap token to the router, and the
  // router must swap it into the bridged token and deliver that to the SwapProxy.
  // Returns null when safe, otherwise a reason.
  function decodeUniswapOriginSwap(router, x, swapToken, bridgeIn, minExpected) {
    var ur = decodeUniversalRouter(router);
    var cmds = ur.commands.join(""), ins = ur.inputs, P = SWAP_PROXY;
    function v3(i) { return decodeV3ExactIn(ins[i]); }
    function spendsAll(v) { return v === CONTRACT_BALANCE; }
    if (cmds === "00") {
      var a = v3(0);
      if (a.recipient !== P) return "uni-recipient";
      if (!spendsAll(a.amountIn)) return "uni-amount";
      if (a.tokens[0] !== swapToken || a.tokens[a.tokens.length - 1] !== bridgeIn) return "uni-path";
      if (a.minOut < minExpected) return "uni-min";
      return null;
    }
    if (cmds === "10") {
      var b = v4Block(decodeV4(ins[0]));
      if (!spendsAll(b.settle.amount)) return "uni-amount";
      if (b.swap.currencyIn !== swapToken || b.out !== bridgeIn) return "uni-path";
      if (b.swap.amountIn !== 0n) return "uni-amount";
      if (b.take.currency !== bridgeIn || b.take.recipient !== P || b.take.amount !== 0n) return "uni-recipient";
      if (b.swap.minOut < minExpected) return "uni-min";
      return null;
    }
    if (cmds === "0010") {
      var c = v3(0), d = v4Block(decodeV4(ins[1]));
      if (c.recipient !== ADDR_THIS || !spendsAll(c.amountIn)) return "uni-recipient";
      if (c.tokens[0] !== swapToken) return "uni-path";
      var mid = c.tokens[c.tokens.length - 1];
      if (!spendsAll(d.settle.amount) || d.swap.currencyIn !== mid || d.swap.amountIn !== 0n) return "uni-path";
      if (d.out !== bridgeIn) return "uni-path";
      if (d.take.currency !== bridgeIn || d.take.recipient !== P || d.take.amount !== 0n) return "uni-recipient";
      if (d.swap.minOut < minExpected) return "uni-min";
      return null;
    }
    if (cmds === "001004") {
      var e3 = v3(0), f = v4Block(decodeV4(ins[1])), sw = decodeSweep(ins[2]);
      if (e3.recipient !== ADDR_THIS) return "uni-recipient";
      if (e3.amountIn === 0n || e3.amountIn > BigInt(x.amountRaw)) return "uni-amount";
      if (e3.tokens[0] !== swapToken || e3.tokens[e3.tokens.length - 1] !== bridgeIn) return "uni-path";
      if (f.settle.currency !== swapToken || !spendsAll(f.settle.amount) || f.swap.amountIn !== 0n) return "uni-path";
      if (f.out !== bridgeIn) return "uni-path";
      if (f.take.currency !== bridgeIn || f.take.recipient !== ADDR_THIS || f.take.amount !== 0n) return "uni-recipient";
      if (sw.token !== bridgeIn || sw.recipient !== P) return "uni-recipient";
      if (sw.min < minExpected) return "uni-min";
      return null;
    }
    return "uni-commands";
  }

  // Destination-chain Uniswap swap: the handler sends the bridged token to the router. The router
  // must swap all of it (exact amount or its whole balance) and deliver the output to the handler.
  // bridged: token the handler received on the destination chain. outTok: wrapped native (native ETH
  // output) or the destination token. bridgedAmount: outputAmount of the bridge deposit.
  // Returns { minOut } when safe, otherwise { why }.
  function decodeUniswapDestSwap(router, bridged, outTok, bridgedAmount) {
    var ur = decodeUniversalRouter(router);
    var cmds = ur.commands.join(""), ins = ur.inputs, H = "0f7ae28de1c8532170ad4ee566b5801485c13a0e";
    function spendsBridged(v) { return v === bridgedAmount || v === CONTRACT_BALANCE; }
    if (cmds === "00") {
      var a = decodeV3ExactIn(ins[0]);
      if (a.recipient !== H) return { why: "dst-recipient" };
      if (!spendsBridged(a.amountIn)) return { why: "dst-amount" };
      if (a.tokens[0] !== bridged || a.tokens[a.tokens.length - 1] !== outTok) return { why: "dst-path" };
      if (a.minOut <= 0n) return { why: "dst-min" };
      return { minOut: a.minOut };
    }
    return { why: "dst-commands" };
  }

  // Destination-chain swaps on Arbitrum, Optimism and Base: Across has the handler approve the bridged
  // token to the 0x AllowanceHolder or the LI.FI diamond and call it. The swap must spend exactly the
  // bridged amount, pay its output (WETH when the user receives ETH) back to the handler, and use only
  // known Settler actions whose recipients are the Settler or the handler.
  var DEST_SWAP_CHAINS = { 10: 1, 8453: 1, 42161: 1 };
  function decodeZeroExDestSwap(call, bridged, outTok, bridgedAmount) {
    if (call.slice(0, 8) !== "2213bc0b") return { why: "dst-0x-selector" };
    var h = call.slice(8), r = new Reader(h);
    var operator = r.addr(0), token = r.addr(32), amount = r.uint(64), target = r.addr(96);
    if (r.off(128) !== 160) return { why: "dst-0x-layout" };
    if (token !== bridged) return { why: "dst-0x-token" };
    if (amount !== bridgedAmount) return { why: "dst-amount" };
    if (operator !== target) return { why: "dst-0x-operator" };
    var db = r.bytes(160);
    if (db.end * 2 !== h.length) return { why: "dst-0x-trailing" };
    var inner = db.data;
    if (inner.slice(0, 8) !== "1fff991f") return { why: "dst-settler-selector" };
    var ih = inner.slice(8), q = new Reader(ih), H = "0f7ae28de1c8532170ad4ee566b5801485c13a0e";
    var recipient = q.addr(0), buy = q.addr(32), minOut = q.uint(64);
    if (q.off(96) !== 160) return { why: "dst-settler-layout" };
    if (recipient !== H) return { why: "dst-recipient" };
    if (buy !== outTok) return { why: "dst-buy" };
    if (minOut <= 0n) return { why: "dst-min" };
    var acts = dynArrayBytes(q, 0, 160);
    if (!acts.length) return { why: "dst-settler-actions" };
    var pulled = false;
    for (var i = 0; i < acts.length; i++) {
      var a = acts[i], sel = a.slice(0, 8), ah = a.slice(8);
      if (ah.length < 64) return { why: "dst-action-short" };
      var w0 = ah.slice(0, 64);
      if (!isCleanAddr(w0)) return { why: "dst-action-dirty" };
      w0 = w0.slice(24);
      if (VIP_ACTIONS[sel]) {
        if (w0 !== target) return { why: "dst-vip-recipient" };
        if (ah.length < 192) return { why: "dst-action-short" };
        if (!isCleanAddr(ah.slice(64, 128)) || ah.slice(88, 128) !== bridged) return { why: "dst-vip-token" };
        if (BigInt("0x" + ah.slice(128, 192)) !== bridgedAmount) return { why: "dst-amount" };
        pulled = true;
      } else if (RECIPIENT_ACTIONS[sel]) { if (w0 !== target && w0 !== H) return { why: "dst-action-recipient" }; }
      else if (sel === "5f80abae") { if (w0 !== ZEROX_SLIPPAGE_FEE && w0 !== H && w0 !== target) return { why: "dst-slippage-recipient" }; }
      else if (PLAIN_ACTIONS[sel]) { /* pays the Settler itself */ }
      else return { why: "dst-action-unknown" };
    }
    if (!pulled) return { why: "dst-no-pull" };
    return { minOut: minOut };
  }
  function decodeLifiDestSwap(call, bridged, outTok, bridgedAmount, user) {
    if (call.slice(0, 8) !== "4666fc80") return { why: "dst-lifi-selector" };
    var h = call.slice(8), r = new Reader(h), H = "0f7ae28de1c8532170ad4ee566b5801485c13a0e";
    dynString(r, 0, r.off(32)); dynString(r, 0, r.off(64));
    var receiver = r.addr(96), minAmount = r.uint(128), sOff = r.off(160);
    if (receiver !== H) return { why: "dst-recipient" };
    if (minAmount <= 0n) return { why: "dst-min" };
    var callTo = r.addr(sOff), approveTo = r.addr(sOff + 32), sending = r.addr(sOff + 64), receiving = r.addr(sOff + 96);
    var fromAmount = r.uint(sOff + 128), reqDep = r.uint(sOff + 192);
    if (sending !== bridged) return { why: "dst-lifi-sending" };
    if (receiving !== outTok) return { why: "dst-lifi-receiving" };
    if (fromAmount !== bridgedAmount) return { why: "dst-amount" };
    if (reqDep !== 1n) return { why: "dst-lifi-deposit" };
    if (callTo === "0".repeat(40) || approveTo === "0".repeat(40)) return { why: "dst-lifi-target" };
    if (callTo === user || approveTo === user || callTo === H || approveTo === H) return { why: "dst-lifi-target" };
    if (r.bytes(sOff + r.off(sOff + 160)).data.length < 8) return { why: "dst-lifi-calldata" };
    return { minOut: minAmount };
  }

  // Destination instructions for routes that swap on the destination chain through the Uniswap router.
  // Expected: bridged token drained from the handler to the pinned router, the router swap, optional
  // unwrap of the wrapped native token, the 0.25% fee to the fee recipient, the rest drained to the
  // connected wallet, and the Across event.
  function checkDestSwapInstructions(ins, x, bridged, outAmt) {
    var H = bare(x.dst.handler), FEE = bare(FEE_RECIPIENT), user = bare(x.user), E = bare(x.dst.emitter);
    var ur = UNI_UR[x.dst.id];
    if (!ur && !DEST_SWAP_CHAINS[x.dst.id]) return { why: "dst-chain" };
    if (ins.fallback !== user) return { why: "dst-fallback" };
    if (!ur) return checkDestSwapInstructionsExchange(ins, x, bridged, outAmt);
    var cs = ins.calls;
    if (cs.length !== (x.nativeOut ? 7 : 6)) return { why: "dst-calls" };
    function isDrain(c, token, to) {
      return c.target === H && c.value === 0n && c.data.length === 8 + 128 && c.data.slice(0, 8) === "ef8738d3" &&
        /^0{24}/.test(c.data.slice(8, 8 + 24)) && c.data.slice(8 + 24, 8 + 64) === token &&
        /^0{24}/.test(c.data.slice(8 + 64, 8 + 64 + 24)) && c.data.slice(8 + 64 + 24, 8 + 128) === to;
    }
    var outTok = x.nativeOut ? bare(x.dst.weth) : bare(x.dstToken);
    if (x.nativeOut && !x.dst.weth) return { why: "native-out" };
    if (!isDrain(cs[0], bridged, ur)) return { why: "dst-drain-to-router" };
    var u = cs[1];
    if (!(u.target === ur && u.value === 0n)) return { why: "dst-router" };
    var sw = decodeUniswapDestSwap(u.data, bridged, outTok, outAmt);
    if (sw.why) return sw;
    var i = 2;
    if (x.nativeOut) {
      var w = cs[2];
      if (!(w.target === H && w.value === 0n && w.data === expectedUnwrap(outTok))) return { why: "unwrap" };
      i = 3;
    }
    var fee = sw.minOut * FEE_BPS / 10000n;
    var f = cs[i];
    if (x.nativeOut) {
      if (!(f.target === FEE && f.data === "" && f.value === fee)) return { why: "fee" };
    } else {
      if (!(f.target === outTok && f.value === 0n && f.data.length === 8 + 128 && f.data.slice(0, 8) === "a9059cbb" &&
        /^0{24}/.test(f.data.slice(8, 8 + 24)) && f.data.slice(8 + 24, 8 + 64) === FEE && BigInt("0x" + f.data.slice(8 + 64, 8 + 128)) === fee)) return { why: "fee" };
    }
    if (!isDrain(cs[i + 1], x.nativeOut ? "0".repeat(40) : outTok, user)) return { why: "drain" };
    if (!isDrain(cs[i + 2], bridged, user)) return { why: "drain-bridged" };
    var e = cs[i + 3];
    if (!(e.target === E && e.value === 0n && e.data.slice(0, 8) === "d836083e")) return { why: "emit" };
    return { minOut: sw.minOut, fee: fee };
  }

  // Destination instructions where the handler swaps through 0x or LI.FI (Arbitrum, Optimism, Base):
  // approve the bridged token to the pinned exchange, the exchange swap, optional unwrap, the 0.25%
  // fee to the fee recipient, the rest drained to the connected wallet, leftover bridged token drained
  // to the connected wallet, and the Across event.
  function checkDestSwapInstructionsExchange(ins, x, bridged, outAmt) {
    var H = bare(x.dst.handler), FEE = bare(FEE_RECIPIENT), user = bare(x.user), E = bare(x.dst.emitter);
    var cs = ins.calls;
    if (cs.length !== (x.nativeOut ? 7 : 6)) return { why: "dst-calls" };
    function isDrain(c, token, to) {
      return c.target === H && c.value === 0n && c.data.length === 8 + 128 && c.data.slice(0, 8) === "ef8738d3" &&
        /^0{24}/.test(c.data.slice(8, 8 + 24)) && c.data.slice(8 + 24, 8 + 64) === token &&
        /^0{24}/.test(c.data.slice(8 + 64, 8 + 64 + 24)) && c.data.slice(8 + 64 + 24, 8 + 128) === to;
    }
    var outTok = x.nativeOut ? bare(x.dst.weth) : bare(x.dstToken);
    if (x.nativeOut && !x.dst.weth) return { why: "native-out" };
    var ex = cs[1].target, spender;
    if (ex === ZEROX_ALLOWANCE_HOLDER) spender = ZEROX_ALLOWANCE_HOLDER;
    else if (ex === LIFI_DIAMOND) spender = LIFI_DIAMOND;
    else return { why: "dst-exchange" };
    var ap = cs[0];
    if (!(ap.target === bridged && ap.value === 0n && ap.data.length === 8 + 128 && ap.data.slice(0, 8) === "095ea7b3" &&
      /^0{24}/.test(ap.data.slice(8, 8 + 24)) && ap.data.slice(8 + 24, 8 + 64) === spender)) return { why: "dst-approve" };
    var u = cs[1];
    if (u.value !== 0n) return { why: "dst-router" };
    var sw = spender === ZEROX_ALLOWANCE_HOLDER ? decodeZeroExDestSwap(u.data, bridged, outTok, outAmt) : decodeLifiDestSwap(u.data, bridged, outTok, outAmt, user);
    if (sw.why) return sw;
    var i = 2;
    if (x.nativeOut) {
      var w = cs[2];
      if (!(w.target === H && w.value === 0n && w.data === expectedUnwrap(outTok))) return { why: "unwrap" };
      i = 3;
    }
    var fee = sw.minOut * FEE_BPS / 10000n;
    var f = cs[i];
    if (x.nativeOut) {
      if (!(f.target === FEE && f.data === "" && f.value === fee)) return { why: "fee" };
    } else {
      if (!(f.target === outTok && f.value === 0n && f.data.length === 8 + 128 && f.data.slice(0, 8) === "a9059cbb" &&
        /^0{24}/.test(f.data.slice(8, 8 + 24)) && f.data.slice(8 + 24, 8 + 64) === FEE && BigInt("0x" + f.data.slice(8 + 64, 8 + 128)) === fee)) return { why: "fee" };
    }
    if (!isDrain(cs[i + 1], x.nativeOut ? "0".repeat(40) : outTok, user)) return { why: "drain" };
    if (!isDrain(cs[i + 2], bridged, user)) return { why: "drain-bridged" };
    var e = cs[i + 3];
    if (!(e.target === E && e.value === 0n && e.data.slice(0, 8) === "d836083e")) return { why: "emit" };
    return { minOut: sw.minOut, fee: fee };
  }

  // Across deposit (depositV3 / depositNative) whose destination handler swaps the bridged token
  // through the Uniswap router before paying the user.
  function guardDestinationSwap(tx, x) {
    try {
      var raw = lc(tx.data);
      if (!/^0x[0-9a-f]*$/.test(raw) || raw.length % 2 !== 0) return { ok: false, why: "hex" };
      var sel = raw.slice(0, 10), body = raw.slice(10);
      if (body.slice(-6) !== SUFFIX) return { ok: false, why: "suffix" };
      body = body.slice(0, -6);
      var r = new Reader(body);
      var amount = BigInt(x.amountRaw), value = BigInt(tx.value || "0");
      var user = bare(x.user), to = lc(tx.to);
      var depositor, recipient, inputToken, inputAmount, outputToken, outputAmount, dstChain, msgAt, headEnd;
      if (sel === "0xad5425c6") {
        if (x.nativeIn) return { ok: false, why: "selector" };
        if (to !== lc(x.src.spoke)) return { ok: false, why: "target" };
        if (value !== 0n) return { ok: false, why: "value" };
        depositor = r.b32addr(0); recipient = r.b32addr(32); inputToken = r.b32addr(64); outputToken = r.word(96);
        inputAmount = r.uint(128); outputAmount = r.uint(160); dstChain = r.uint(192);
        msgAt = r.off(352); headEnd = 384;
      } else if (sel === "0x609ea081") {
        if (!x.nativeIn) return { ok: false, why: "selector" };
        if (to !== PERIPHERY) return { ok: false, why: "target" };
        if (value !== amount) return { ok: false, why: "value" };
        if (r.addr(0) !== lc(x.src.spoke).slice(2)) return { ok: false, why: "spokepool" };
        depositor = r.addr(32); recipient = r.b32addr(64); inputToken = r.addr(96);
        inputAmount = r.uint(128); outputToken = r.word(160); outputAmount = r.uint(192); dstChain = r.uint(224);
        msgAt = r.off(384); headEnd = 416;
      } else return { ok: false, why: "selector" };
      if (msgAt !== headEnd) return { ok: false, why: "layout" };
      if (depositor !== user) return { ok: false, why: "depositor" };
      if (recipient !== bare(x.dst.handler)) return { ok: false, why: "recipient" };
      if (inputAmount !== amount) return { ok: false, why: "amount" };
      if (dstChain !== BigInt(x.dst.id)) return { ok: false, why: "dst-chain" };
      if (x.nativeIn) { if (inputToken !== bare(x.src.weth)) return { ok: false, why: "asset" }; }
      else if (inputToken !== bare(x.srcToken)) return { ok: false, why: "asset" };
      // The bridged asset must be the origin asset's bridge representation on the destination chain.
      var bridged = x.dst.bridge && x.dst.bridge[x.fromToken] ? bare(x.dst.bridge[x.fromToken]) : null;
      if (!bridged) return { ok: false, why: "bridge-in" };
      if (!/^0{24}/.test(outputToken) || outputToken.slice(24) !== bridged) return { ok: false, why: "asset-out" };
      var finalTok = x.nativeOut ? bare(x.dst.weth) : bare(x.dstToken);
      if (bridged === finalTok) return { ok: false, why: "no-swap" };
      var scaledIn = scale(amount, x.srcDec, x.srcDec);
      if (outputAmount <= 0n) return { ok: false, why: "output-amount" };
      var mb = r.bytes(msgAt);
      if (mb.end * 2 !== body.length) return { ok: false, why: "trailing" };
      var ins = decodeInstructions(mb.data);
      var c = checkDestSwapInstructions(ins, x, bridged, outputAmount);
      if (c.why) return { ok: false, why: c.why };
      return { ok: true, outputAmount: c.minOut, fee: c.fee, destSwap: true };
    } catch (e) { return { ok: false, why: "decode" }; }
  }

  // Destination instructions for cross-asset routes: same payout checks as the same-asset guard,
  // plus one optional extra trailing Across event call (Across adds a second emit for swap routes).
  function checkInstructionsX(ins, x) {
    var E = bare(x.dst.emitter);
    var cs = ins.calls.slice();
    if (cs.length && cs.length > 1) {
      var lastc = cs[cs.length - 1], prev = cs[cs.length - 2];
      if (prev.target === E && lastc.target === E && lastc.value === 0n && lastc.data.slice(0, 8) === "d836083e") cs.pop();
    }
    return checkInstructions({ fallback: ins.fallback, calls: cs }, x);
  }

  // x: src, dst, user, srcToken, dstToken, srcDec, dstDec, amountRaw, nativeIn, nativeOut, fromToken, toToken
  function guardSwapAndBridge(tx, x) {
    try {
      var raw = lc(tx.data);
      if (!/^0x[0-9a-f]*$/.test(raw) || raw.length % 2 !== 0) return { ok: false, why: "hex" };
      if (raw.slice(0, 10) !== "0x110560ad") return { ok: false, why: "selector" };
      if (lc(tx.to) !== PERIPHERY) return { ok: false, why: "target" };
      var body = raw.slice(10);
      if (body.slice(-6) !== SUFFIX) return { ok: false, why: "suffix" };
      body = body.slice(0, -6);
      var r = new Reader(body);
      if (r.off(0) !== 32) return { ok: false, why: "layout" };
      var s = 32, amount = BigInt(x.amountRaw), value = BigInt(tx.value || "0"), user = bare(x.user);
      if (r.uint(s) !== 0n || r.addr(s + 32) !== "0".repeat(40)) return { ok: false, why: "submission-fee" };
      if (r.off(s + 64) !== 384) return { ok: false, why: "layout" };
      var swapToken = r.addr(s + 96), exchange = r.addr(s + 128), transferType = r.uint(s + 160);
      var swapAmount = r.uint(s + 192), minExpected = r.uint(s + 224), routerOff = r.off(s + 256);
      var propAdj = r.uint(s + 288), spoke = r.addr(s + 320), nonce = r.uint(s + 352);
      var wantSwap = x.nativeIn ? bare(x.src.weth) : bare(x.srcToken);
      if (!x.src.weth && x.nativeIn) return { ok: false, why: "native" };
      if (swapToken !== wantSwap) return { ok: false, why: "swap-token" };
      if (x.nativeIn ? value !== amount : value !== 0n) return { ok: false, why: "value" };
      if (swapAmount !== amount) return { ok: false, why: "amount" };
      // 0 = Approval (0x, LI.FI); 1 = Transfer, used when the exchange is the Uniswap Universal Router.
      if (UNI_UR[x.src.id] && exchange === UNI_UR[x.src.id]) { if (transferType !== 1n) return { ok: false, why: "transfer-type" }; }
      else if (transferType !== 0n) return { ok: false, why: "transfer-type" };
      if (propAdj > 1n) return { ok: false, why: "prop" };
      if (nonce !== 0n) return { ok: false, why: "nonce" };
      if (spoke !== bare(x.src.spoke)) return { ok: false, why: "spokepool" };
      if (minExpected <= 0n) return { ok: false, why: "min-expected" };
      var d = s + 384;
      var bridgeIn = r.addr(d), outputToken = r.word(d + 32), outputAmount = r.uint(d + 64);
      var depositor = r.addr(d + 96), recipient = r.b32addr(d + 128), dstChain = r.uint(d + 160);
      var mOff = r.off(d + 320);
      if (depositor !== user) return { ok: false, why: "depositor" };
      if (recipient !== bare(x.dst.handler)) return { ok: false, why: "recipient" };
      if (dstChain !== BigInt(x.dst.id)) return { ok: false, why: "dst-chain" };
      var wantOut = x.nativeOut ? bare(x.dst.weth) : bare(x.dstToken);
      if (x.nativeOut && !x.dst.weth) return { ok: false, why: "native-out" };
      if (!/^0{24}/.test(outputToken) || outputToken.slice(24) !== wantOut) return { ok: false, why: "asset-out" };
      // The bridged asset is the destination asset on the origin chain.
      var wantBridgeIn = x.src.bridge && x.src.bridge[x.toToken] ? bare(x.src.bridge[x.toToken]) : null;
      if (!wantBridgeIn || bridgeIn !== wantBridgeIn) return { ok: false, why: "bridge-in" };
      if (bridgeIn === swapToken) return { ok: false, why: "no-swap" };
      if (outputAmount <= 0n) return { ok: false, why: "output-amount" };
      var mb = r.bytes(d + mOff);
      var ins = decodeInstructions(mb.data);
      var why = checkInstructionsX(ins, { dst: x.dst, user: x.user, outputAmount: outputAmount, nativeOut: x.nativeOut, dstToken: x.dstToken });
      if (why) return { ok: false, why: why };
      var rb = r.bytes(s + routerOff);
      if (rb.end * 2 !== body.length) return { ok: false, why: "trailing" };
      if (exchange === ZEROX_ALLOWANCE_HOLDER) why = decodeZeroExSwap(rb.data, x, swapToken, bridgeIn, minExpected);
      else if (exchange === LIFI_DIAMOND) why = decodeLifiSwap(rb.data, x, swapToken, bridgeIn, minExpected);
      else if (UNI_UR[x.src.id] && exchange === UNI_UR[x.src.id]) why = decodeUniswapOriginSwap(rb.data, x, swapToken, bridgeIn, minExpected);
      else return { ok: false, why: "exchange" };
      if (why) return { ok: false, why: why };
      return { ok: true, outputAmount: outputAmount, fee: outputAmount * FEE_BPS / 10000n, swap: true };
    } catch (e) { return { ok: false, why: "decode" }; }
  }

  function isCrossAsset(q) { return q.fromToken !== q.toToken; }
  function guardRoute(tx, x, q) {
    if (!isCrossAsset(q)) return guardAcross(tx, x);
    var sel = lc(tx.data).slice(0, 10);
    // Destination-side swap: a plain Across deposit whose handler swaps on the destination chain.
    if (sel === "0xad5425c6" || sel === "0x609ea081") return guardDestinationSwap(tx, x);
    return guardSwapAndBridge(tx, x);
  }
  function isOriginSwapTx(tx) { return lc(tx.data).slice(0, 10) === "0x110560ad"; }

  // Approval guard: approve(spender, amount) on the input token, spender = pinned SpokePool, amount = entered amount (or 0 to reset).
  function guardApproval(p, x, allowedZero) {
    var d = lc(p.data);
    if (lc(p.to) !== lc(x.srcToken)) return false;
    if (BigInt(p.value || "0") !== 0n) return false;
    if (!/^0x095ea7b3[0-9a-f]{128}$/.test(d)) return false;
    if (!/^0{24}/.test(d.slice(10, 74)) || d.slice(34, 74) !== bare(x.spender)) return false;
    var amt = BigInt("0x" + d.slice(74, 138));
    return amt === BigInt(x.amountRaw) || (allowedZero && amt === 0n);
  }

  function buildExpect(q, user) {
    var src = CHAINS[q.fromChain], dst = CHAINS[q.toChain];
    var ft = src.tokens[q.fromToken], tt = dst.tokens[q.toToken];
    return { src: src, dst: dst, user: user, srcToken: ft[0], dstToken: tt[0], srcDec: ft[1], dstDec: tt[1], amountRaw: q.amountRaw, nativeIn: q.fromToken === "ETH", nativeOut: q.toToken === "ETH", fromToken: q.fromToken, toToken: q.toToken };
  }

  async function getQuote(q, user) {
    var src = CHAINS[q.fromChain], dst = CHAINS[q.toChain];
    var p = new URLSearchParams({ tradeType: "exactInput", amount: q.amountRaw.toString(), inputToken: src.tokens[q.fromToken][0], outputToken: dst.tokens[q.toToken][0],
      originChainId: String(src.id), destinationChainId: String(dst.id), depositor: user || "0x0000000000000000000000000000000000000001",
      recipient: user || "0x0000000000000000000000000000000000000001", appFee: "0.0025", appFeeRecipient: FEE_RECIPIENT });
    var r = await fetch(API + "?" + p.toString(), { headers: { accept: "application/json" }, referrerPolicy: "no-referrer" });
    var j = await r.json().catch(function () { return {}; });
    if (r.status === 429) throw new Error("The bridge quote service is busy. Please try again in a few minutes.");
    if (!r.ok || !j.swapTx) throw new Error(m.noRoute + (j.message ? " (" + String(j.message).slice(0, 120) + ")" : ""));
    if (isCrossAsset(q) ? (j.crossSwapType !== "anyToBridgeable" && j.crossSwapType !== "bridgeableToAny") : j.crossSwapType !== "bridgeableToBridgeable") throw new Error(m.noRoute);
    if (String(j.inputAmount) !== q.amountRaw.toString()) throw new Error(m.badTarget);
    if (Number(j.swapTx.chainId) !== src.id) throw new Error(m.badTarget);
    if (lc(j.inputToken.address) !== lc(src.tokens[q.fromToken][0]) || lc(j.outputToken.address) !== lc(dst.tokens[q.toToken][0])) throw new Error(m.badTarget);
    return j;
  }

  function openModal() { $("sw-modal").hidden = false; $("cf-confirm").focus(); }
  function closeModal() { $("sw-modal").hidden = true; cstatus(""); }

  function readForm() {
    var fromChain = $("sw-fc").value, toChain = $("sw-tc").value, fromToken = $("sw-ft").value, toToken = $("sw-tt").value;
    if (fromChain === toChain) throw new Error(m.sameChain);
    if (!CHAINS[fromChain].tokens[fromToken]) throw new Error(fromToken + " is not available on " + CHAINS[fromChain].name + " here.");
    if (!CHAINS[toChain].tokens[toToken]) throw new Error(toToken + " is not available on " + CHAINS[toChain].name + " here.");
    var amountRaw = toBase($("sw-amt").value, CHAINS[fromChain].tokens[fromToken][1]);
    if (!amountRaw) throw new Error(m.badAmount);
    return { fromChain: fromChain, toChain: toChain, fromToken: fromToken, toToken: toToken, token: fromToken, amountRaw: amountRaw };
  }

  async function startSwap() {
    if (busy) return;
    var q;
    try { q = readForm(); } catch (e) { status(e.message, true); return; }
    busy = true; $("sw-quote").disabled = true; status(m.loading);
    try {
      var j = await getQuote(q, account);
      var out = BigInt(j.expectedOutputAmount);
      var x = buildExpect(q, account || "0x0000000000000000000000000000000000000001");
      if (account) {
        var g = guardRoute({ to: j.swapTx.to, data: j.swapTx.data, value: j.swapTx.value || "0" }, x, q);
        if (!g.ok) throw new Error(m.badTarget);
      }
      last = { q: q, from: account, at: Date.now() };
      var src = CHAINS[q.fromChain], dst = CHAINS[q.toChain];
      $("sw-preview").textContent = fromBase(out, dst.tokens[q.toToken][1]) + " " + q.toToken;
      $("cf-pay").textContent = fromBase(q.amountRaw, src.tokens[q.fromToken][1]) + " " + q.fromToken + " (" + src.name + ")";
      $("cf-recv").textContent = fromBase(out, dst.tokens[q.toToken][1]) + " " + q.toToken + " (" + dst.name + ")";
      $("cf-recvto").textContent = account ? account : $("cf-recvto").dataset.none;
      $("cf-route").textContent = (isCrossAsset(q) ? "Swap on " + src.name + ", then Across bridge \u00b7 " : "Across bridge \u00b7 ") + src.name + " \u2192 " + dst.name;
      var feeTok = j.fees && j.fees.total && j.fees.total.details && j.fees.total.details.app;
      $("cf-fee").textContent = feeTok ? fromBase(feeTok.amount, dst.tokens[q.toToken][1]) + " " + q.toToken + " (0.25%)" : "0.25%";
      $("cf-feeto").textContent = FEE_RECIPIENT;
      $("cf-time").textContent = j.expectedFillTime ? "about " + j.expectedFillTime + " s" : "usually under a minute";
      var btn = $("cf-confirm"); btn.disabled = false;
      if (!account) { btn.dataset.mode = "connect"; btn.textContent = m.connect; } else { btn.dataset.mode = "swap"; btn.textContent = btn.dataset.label; }
      status(""); openModal();
    } catch (e) { status(String(e && e.message || e), true); }
    finally { busy = false; $("sw-quote").disabled = false; }
  }

  async function ensureChain(p, id) {
    var hex = "0x" + Number(id).toString(16);
    var cur = await p.request({ method: "eth_chainId" });
    if (String(cur).toLowerCase() === hex) return;
    cstatus(m.switching);
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  }
  async function rpcCall(x, to, data) {
    var r = await fetch(x.src.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: to, data: data }, "latest"] }), referrerPolicy: "no-referrer" });
    var j = await r.json();
    if (!j || typeof j.result !== "string") throw new Error("Could not read the token allowance.");
    return BigInt(j.result);
  }
  async function allowance(x, owner) { return rpcCall(x, x.srcToken, "0xdd62ed3e" + pad32(owner) + pad32(x.spender)); }
  async function waitReceipt(p, hash) {
    for (var i = 0; i < 60; i++) {
      await new Promise(function (res) { setTimeout(res, 3000); });
      var rc = await p.request({ method: "eth_getTransactionReceipt", params: [hash] }).catch(function () { return null; });
      if (rc) { if (rc.status && BigInt(rc.status) === 0n) throw new Error("The approval transaction failed."); return; }
    }
  }
  async function sendApproval(p, x, amount) {
    var tx = { from: account, to: x.srcToken, data: "0x095ea7b3" + pad32(x.spender) + amount.toString(16).padStart(64, "0"), value: "0x0" };
    if (!guardApproval(tx, x, amount === 0n)) throw new Error(m.badTarget);
    var h = await p.request({ method: "eth_sendTransaction", params: [tx] });
    await waitReceipt(p, h);
  }

  async function confirmSwap() {
    var btn = $("cf-confirm"), p = provider();
    if (!p) { cstatus(m.noWallet, true); return; }
    if (btn.dataset.mode === "connect") {
      try { var accs = await p.request({ method: "eth_requestAccounts" }); account = accs && accs[0] ? String(accs[0]) : null; }
      catch (e) { cstatus(m.rejected, true); return; }
      showWallet();
      if (!account) return;
      closeModal(); await startSwap(); return;
    }
    if (!last) { cstatus(m.stale, true); return; }
    if (Date.now() - last.at > 120000) { cstatus(m.stale, true); return; }
    if (!account || !last.from || last.from.toLowerCase() !== account.toLowerCase()) { cstatus(m.changed, true); return; }
    btn.disabled = true;
    try {
      var q = last.q, x = buildExpect(q, account);
      await ensureChain(p, x.src.id);
      // Fresh quote right before signing, decoded and checked by the guard.
      var j = await getQuote(q, account);
      x.spender = isCrossAsset(q) && isOriginSwapTx(j.swapTx) ? PERIPHERY : x.src.spoke;
      var tx = { to: lc(j.swapTx.to), data: lc(j.swapTx.data), value: j.swapTx.value || "0" };
      var g = guardRoute(tx, x, q);
      if (!g.ok) throw new Error(m.badTarget);
      if (!x.nativeIn) {
        var al = await allowance(x, account);
        if (al < BigInt(q.amountRaw)) {
          cstatus(m.approving);
          if (al > 0n) await sendApproval(p, x, 0n);
          await sendApproval(p, x, BigInt(q.amountRaw));
        } else if (al !== BigInt(q.amountRaw)) {
          // Existing larger allowance is left as is; the deposit itself pulls exactly the entered amount (checked above).
        }
      }
      cstatus(m.sending);
      var g2 = guardRoute(tx, x, q);
      if (!g2.ok) throw new Error(m.badTarget);
      var hash = await p.request({ method: "eth_sendTransaction", params: [{ from: account, to: tx.to, data: tx.data, value: hexQty(tx.value) }] });
      closeModal();
      var el = $("sw-status"); el.className = "status"; el.textContent = m.sent;
      if (/^0x[0-9a-fA-F]{64}$/.test(hash)) { var a = document.createElement("a"); a.href = x.src.ex + hash; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = hash; el.appendChild(a); } else el.appendChild(document.createTextNode(String(hash)));
      el.appendChild(document.createTextNode(" The bridged " + q.toToken + " arrives in your wallet on " + x.dst.name + "."));
      last = null;
    } catch (e) {
      cstatus(e && e.code === 4001 ? m.rejected : String(e && e.message || e).slice(0, 240), true);
    } finally { btn.disabled = false; }
  }

  if (HAS_DOM) {
    $("cf-confirm").dataset.label = $("cf-confirm").textContent;
    $("sw-quote").addEventListener("click", startSwap);
    $("cf-confirm").addEventListener("click", confirmSwap);
    $("cf-back").addEventListener("click", function () { closeModal(); last = null; });
    $("sw-modal").addEventListener("click", function (e) { if (e.target === $("sw-modal")) { closeModal(); last = null; } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("sw-modal").hidden) { closeModal(); last = null; } });
    try { var p0 = provider(); if (p0 && p0.on) p0.on("accountsChanged", function (a) { account = a && a[0] ? String(a[0]) : null; showWallet(); reset(); }); } catch (e) {}
    (async function () { var p = provider(); if (!p) return; try { var a = await p.request({ method: "eth_accounts" }); account = a && a[0] ? String(a[0]) : null; showWallet(); } catch (e) {} })();
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { guardDestinationSwap: guardDestinationSwap, guardSwapAndBridge: guardSwapAndBridge, guardRoute: guardRoute, guardAcross: guardAcross, guardApproval: guardApproval, CHAINS: CHAINS, buildExpect: buildExpect };
})();
