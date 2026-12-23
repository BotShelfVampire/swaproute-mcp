(function () {
  var E = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
  var FEE = { evm: "0xa22BbF67c85264e2606E133315858f9567DEfF8D", solana: "27f9r4obVczWnFMiUxq34jMN5eve5CuNTWYhY7EyCQsR" };
  var CHAINS = {
    ethereum: { key: "1", family: "evm", tokens: { ETH: [E, 18], WETH: ["0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", 18], USDC: ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6], USDT: ["0xdAC17F958D2ee523a2206206994597C13D831ec7", 6] } },
    base: { key: "8453", family: "evm", tokens: { ETH: [E, 18], WETH: ["0x4200000000000000000000000000000000000006", 18], USDC: ["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 6] } },
    arbitrum: { key: "42161", family: "evm", tokens: { ETH: [E, 18], WETH: ["0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", 18], USDC: ["0xaf88d065e77c8cC2239327C5EDb3A432268e5831", 6], USDT: ["0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", 6] } },
    optimism: { key: "10", family: "evm", tokens: { ETH: [E, 18], WETH: ["0x4200000000000000000000000000000000000006", 18], USDC: ["0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", 6] } },
    polygon: { key: "137", family: "evm", tokens: { POL: [E, 18], USDC: ["0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", 6], WETH: ["0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619", 18] } },
    bnb: { key: "56", family: "evm", tokens: { BNB: [E, 18], USDC: ["0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18], USDT: ["0x55d398326f99059fF775485246999027B3197955", 18] } },
    avalanche: { key: "43114", family: "evm", tokens: { AVAX: [E, 18], USDC: ["0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", 6] } },
    solana: { key: "SOL", family: "solana", tokens: { SOL: ["SOL", 9], USDC: ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 6] } }
  };
  var $ = function (id) { return document.getElementById(id); };
  function fillChains(sel) { Object.keys(CHAINS).forEach(function (c) { var o = document.createElement("option"); o.value = c; o.textContent = c; sel.appendChild(o); }); }
  function fillTokens(chainSel, tokSel, prefer) {
    var toks = Object.keys(CHAINS[chainSel.value].tokens);
    var keep = prefer || tokSel.value;
    tokSel.innerHTML = "";
    toks.forEach(function (t) { var o = document.createElement("option"); o.value = t; o.textContent = t; tokSel.appendChild(o); });
    if (toks.indexOf(keep) >= 0) tokSel.value = keep;
  }
  fillChains($("qw-fc")); fillChains($("qw-tc"));
  $("qw-fc").value = "base"; $("qw-tc").value = "arbitrum";
  fillTokens($("qw-fc"), $("qw-ft"), "USDC"); fillTokens($("qw-tc"), $("qw-tt"), "WETH");
  $("qw-fc").onchange = function () { fillTokens($("qw-fc"), $("qw-ft")); };
  $("qw-tc").onchange = function () { fillTokens($("qw-tc"), $("qw-tt")); };

  function toBase(amount, dec) {
    var s = String(amount).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Enter a positive decimal amount.");
    var parts = s.split("."), f = parts[1] || "";
    if (f.length > dec) throw new Error("Too many decimal places for this token.");
    return (BigInt(parts[0]) * (10n ** BigInt(dec)) + BigInt((f + "0".repeat(dec)).slice(0, dec) || "0")).toString();
  }
  function fromBase(raw, dec) {
    if (raw === undefined || raw === null) return "-";
    var v = BigInt(raw), b = 10n ** BigInt(dec);
    var f = (v % b).toString().padStart(dec, "0").replace(/0+$/, "");
    return (v / b).toString() + (f ? "." + f.slice(0, 8) : "");
  }
  function status(msg, err) { var el = $("qw-status"); el.textContent = msg; el.className = err ? "err" : ""; }
  function row(k, v) { var tr = document.createElement("tr"); var a = document.createElement("td"); a.textContent = k; var b = document.createElement("td"); if (v instanceof Node) b.appendChild(v); else b.textContent = v; tr.appendChild(a); tr.appendChild(b); $("qw-rows").appendChild(tr); }

  // Primary: GET /v1/quote. If the keyless quote quota is exhausted (HTTP 429), fall back to POST /v1/advanced/routes
  // with the same distributionFees entry (read-only as well).
  async function fetchQuote(p) {
    var qs = new URLSearchParams({
      fromChain: p.fc.key, toChain: p.tc.key, fromToken: p.fromTok[0], toToken: p.toTok[0],
      fromAmount: p.amountRaw, fromAddress: p.fee
    });
    qs.set("distributionFees[0][receiver]", p.fee);
    qs.set("distributionFees[0][percentage]", "0.0025");
    var r = await fetch("https://li.quest/v1/quote?" + qs.toString(), { headers: { accept: "application/json" } });
    if (r.ok) { var j = await r.json(); var cross = (j.includedSteps || []).filter(function (s) { return s.type === "cross"; })[0]; return { source: "GET /v1/quote", estimate: j.estimate, tool: cross ? cross.tool : j.tool }; }
    if (r.status !== 429) { var e = await r.json().catch(function () { return {}; }); throw new Error("LI.FI quote failed (HTTP " + r.status + "): " + (e.message || "")); }
    var body = {
      fromChainId: p.fc.key === "SOL" ? "SOL" : Number(p.fc.key), toChainId: p.tc.key === "SOL" ? "SOL" : Number(p.tc.key),
      fromTokenAddress: p.fromTok[0], toTokenAddress: p.toTok[0], fromAmount: p.amountRaw, fromAddress: p.fee,
      options: { order: "RECOMMENDED", distributionFees: [{ receiver: p.fee, percentage: 0.0025 }] }
    };
    var r2 = await fetch("https://li.quest/v1/advanced/routes", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    var j2 = await r2.json().catch(function () { return {}; });
    if (!r2.ok || !j2.routes || !j2.routes.length) throw new Error("LI.FI is rate limiting keyless quotes right now (HTTP " + r2.status + "). Please retry in a few minutes.");
    var best = j2.routes.filter(function (x) { return (x.tags || []).indexOf("RECOMMENDED") >= 0; })[0] || j2.routes[0];
    var st = best.steps[0];
    var cr = (st.includedSteps || []).filter(function (s) { return s.type === "cross"; })[0];
    return { source: "POST /v1/advanced/routes (quote quota HTTP 429 fallback)", estimate: st.estimate, tool: cr ? cr.tool : st.tool };
  }

  var lastMcp = null, lastBuild = null;
  async function quote() {
    var btn = $("qw-go");
    $("qw-out").hidden = true;
    try {
      var fcn = $("qw-fc").value, tcn = $("qw-tc").value, fts = $("qw-ft").value, tts = $("qw-tt").value;
      var fc = CHAINS[fcn], tc = CHAINS[tcn];
      var fromTok = fc.tokens[fts], toTok = tc.tokens[tts];
      if (fcn === tcn && fts === tts) throw new Error("Choose different tokens for a same-chain swap.");
      if (fcn !== tcn && fc.family !== tc.family) { /* cross-family allowed: recipient needed only for building */ }
      var amount = $("qw-amt").value;
      var p = { fc: fc, tc: tc, fromTok: fromTok, toTok: toTok, amountRaw: toBase(amount, fromTok[1]), fee: FEE[fc.family] };
      btn.disabled = true; status("Requesting live quote from LI.FI...");
      var q = await fetchQuote(p);
      var est = q.estimate || {};
      var fees = est.feeCosts || [];
      var dist = fees.filter(function (f) { return f.name === "Distributions"; })[0];
      var recips = dist && dist.feeSplit && dist.feeSplit.recipients || [];
      var verified = recips.some(function (x) { return String(x.walletAddress).toLowerCase() === p.fee.toLowerCase(); });
      $("qw-rows").innerHTML = "";
      var crossChain = fcn !== tcn;
      row("Route", fcn + " " + fts + " -> " + tcn + " " + tts + (crossChain ? " (cross-chain)" : " (same-chain)"));
      row("You send", amount + " " + fts);
      row("Expected to receive", fromBase(est.toAmount, toTok[1]) + " " + tts);
      row("Minimum received (after slippage)", fromBase(est.toAmountMin, toTok[1]) + " " + tts);
      row("Distribution fee (0.25%)", dist ? fromBase(dist.amount, fromTok[1]) + " " + (dist.token && dist.token.symbol || fts) + " -> " + p.fee : "not present in response");
      row("Fee recipient verified in response", verified ? "yes" : "no");
      fees.filter(function (f) { return f.name !== "Distributions"; }).forEach(function (f) {
        row("LI.FI / route cost: " + f.name, fromBase(f.amount, f.token && f.token.decimals !== undefined ? f.token.decimals : fromTok[1]) + " " + (f.token && f.token.symbol || "") + (f.percentage && Number(f.percentage) ? " (" + (Number(f.percentage) * 100).toFixed(2) + "%)" : ""));
      });
      if (est.gasCosts && est.gasCosts.length) row("Estimated source gas", est.gasCosts.map(function (g) { return "$" + g.amountUSD; }).join(" + "));
      row(crossChain ? "Bridge / tool" : "Tool", q.tool || "-");
      if (est.executionDuration) row("Estimated duration", est.executionDuration + " s");
      row("Quote source", q.source);
      var args = { chain: fcn, from: fts, to: tts, amount: String(amount) };
      if (crossChain) args.toChain = tcn;
      lastMcp = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_swap_quote", arguments: args } };
      var bargs = Object.assign({}, args, { sender: "<your " + fc.family + " wallet address>" });
      if (crossChain && fc.family !== tc.family) bargs.recipient = "<your " + tc.family + " address on " + tcn + ">";
      lastBuild = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "build_unsigned_swap_tx", arguments: bargs } };
      $("qw-mcp").textContent = JSON.stringify(lastMcp, null, 2);
      $("qw-out").hidden = false;
      status("Live quote updated " + new Date().toLocaleTimeString() + ". Estimates only; rates change before execution.");
    } catch (e) {
      status(String(e && e.message || e), true);
    } finally { btn.disabled = false; }
  }
  function copy(obj, btn) {
    var txt = JSON.stringify(obj, null, 2);
    var done = function () { var old = btn.textContent; btn.textContent = "Copied"; setTimeout(function () { btn.textContent = old; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { window.prompt("Copy:", txt); });
    else window.prompt("Copy:", txt);
  }
  $("qw-go").onclick = quote;
  $("qw-preset-same").onclick = function () { $("qw-fc").value = "ethereum"; $("qw-tc").value = "ethereum"; fillTokens($("qw-fc"), $("qw-ft"), "USDC"); fillTokens($("qw-tc"), $("qw-tt"), "WETH"); $("qw-amt").value = "1000"; quote(); };
  $("qw-preset-cross").onclick = function () { $("qw-fc").value = "base"; $("qw-tc").value = "arbitrum"; fillTokens($("qw-fc"), $("qw-ft"), "USDC"); fillTokens($("qw-tc"), $("qw-tt"), "WETH"); $("qw-amt").value = "100"; quote(); };
  $("qw-copy-mcp").onclick = function () { copy(lastMcp, this); };
  $("qw-copy-build").onclick = function () { copy(lastBuild, this); };
})();
