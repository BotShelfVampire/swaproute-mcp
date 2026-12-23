#!/usr/bin/env node
// SwapRoute CLI.
import { listSupportedChains, getSwapQuote, buildUnsignedSwapTx, checkSwapStatus, stripInternal } from "./router.js";
import { VERSION, FEE_BPS_DEFAULT } from "./config.js";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";

export const DONATION_DISCLAIMER = "Voluntary, unconditional donation to open-source public goods. Not an investment, loan, or purchase. No tokens, no equity, no returns, no refund, no guaranteed roadmap, and no ongoing maintenance or support obligation.";

const DONATION_ADDRESSES = [
  ["EVM", "0xa22BbF67c85264e2606E133315858f9567DEfF8D"],
  ["SOL", "27f9r4obVczWnFMiUxq34jMN5eve5CuNTWYhY7EyCQsR"],
  ["BTC", "bc1qundf3kjswctgmhz9k2tdggmu4xgx60hsjrxap4"],
  ["USDT (TRC-20)", "TQTtLjSknfuu9Esd2bzYTgXMkNJH8FKWdg"],
  ["TON", "UQBimKw2uQPOZYXFYHNL6pcT3NwtUiBKrsQCPayIhPoArNlV"],
  ["SUI", "0x711ec17bc04d82d6b9da72922647c71772973de42a84c9c89ebf6f08fa582557"],
];

const HELP = `SwapRoute ${VERSION} - non-custodial multi-chain swap quotes and unsigned swaps

Usage:
  swaproute chains [--json]
  swaproute quote --chain <chain> --from <token> --to <token> --amount <n> [--to-chain <chain>] [--fee-bps 25] [--slippage-bps 50] [--sender <addr>] [--recipient <addr>] [--router <id>] [--include-opt-in] [--json]
  swaproute build-tx --chain <chain> --from <token> --to <token> --amount <n> --sender <addr> [--to-chain <chain>] [same options] [--json]
  swaproute status --tx <hash> [--from-chain <chain>] [--to-chain <chain>] [--json]
  swaproute mcp            Start the MCP stdio server

Fee: official integrator fee, default ${FEE_BPS_DEFAULT} bps (allowed 10-50 bps). SwapRoute never holds keys or funds.
`;

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function toInput(a) {
  return {
    chain: a.chain, from: a.from, to: a.to,
    toChain: a["to-chain"],
    amount: a.amount, amountRaw: a["amount-raw"],
    feeBps: a["fee-bps"], slippageBps: a["slippage-bps"],
    sender: a.sender, recipient: a.recipient, router: a.router,
    includeOptIn: !!a["include-opt-in"],
    noFee: !!a["no-fee"],
  };
}

function tipFooter() {
  return [
    "",
    "--- Tip-on-Save: support SwapRoute public goods (optional) ---",
    ...DONATION_ADDRESSES.map(([k, v]) => `  ${k.padEnd(14)} ${v}`),
    "  " + DONATION_DISCLAIMER,
  ].join("\n");
}

function printQuote(q) {
  const lines = [];
  lines.push(q.crossChain
    ? `Route: ${q.chain} ${q.from.symbol ?? q.from.address} -> ${q.toChain} ${q.to.symbol ?? q.to.address}  (cross-chain via LI.FI)`
    : `Chain: ${q.chain}   ${q.from.symbol ?? q.from.address} -> ${q.to.symbol ?? q.to.address}`);
  lines.push(`Integrator fee: ${q.feeBps} bps (${q.feePercent}%)  recipient: ${q.feeRecipient ?? "none"}`);
  for (const x of q.quotes) {
    const mark = x.router === q.best.router ? "*" : " ";
    lines.push(`${mark} ${x.router.padEnd(10)} out ${x.amountOut ?? x.amountOutRaw}  fee verified in response: ${x.fee?.verifiedInResponse}`);
    if (x.fee?.warning) lines.push(`    note: ${x.fee.warning}`);
    if (x.fee?.payoutMode) lines.push(`    payout: ${x.fee.payoutMode}`);
    if (q.crossChain && x.tool) lines.push(`    bridge/tool: ${x.tool}${x.executionDurationSec ? `  est. ${x.executionDurationSec}s` : ""}`);
  }
  for (const e of q.errors) lines.push(`  ${e.router.padEnd(10)} error: ${e.error}`);
  return lines.join("\n");
}

export async function main(argv = process.argv.slice(2), io = console) {
  const a = parseArgs(argv);
  const cmd = a._[0];
  const json = !!a.json;
  try {
    if (!cmd || cmd === "help" || a.help) { io.log(HELP); return 0; }
    if (cmd === "chains") {
      const chains = listSupportedChains();
      if (json) io.log(JSON.stringify(chains, null, 2));
      else for (const c of chains) io.log(`${c.chain.padEnd(10)} ${c.routers.map((r) => r.id + (r.optIn ? " (opt-in)" : "")).join(", ") || "-"}   fee recipient: ${c.feeRecipient}`);
      return 0;
    }
    if (cmd === "quote") {
      const q = stripInternal(await getSwapQuote(toInput(a)));
      io.log(json ? JSON.stringify(q, null, 2) : printQuote(q) + "\n" + tipFooter());
      return 0;
    }
    if (cmd === "build-tx") {
      const b = await buildUnsignedSwapTx(toInput(a));
      io.log(json ? JSON.stringify(b, null, 2) : printQuote(b) + "\n\nSelected router: " + b.selectedRouter + "\n" + JSON.stringify(b.unsignedSwap, null, 2) + "\n" + tipFooter());
      return 0;
    }
    if (cmd === "status") {
      const st = await checkSwapStatus({ txHash: a.tx ?? a["tx-hash"], fromChain: a["from-chain"] ?? a.chain, toChain: a["to-chain"], bridge: a.bridge });
      if (json) io.log(JSON.stringify(st, null, 2));
      else io.log([`tx: ${st.txHash}`, `status: ${st.status}${st.substatus ? " / " + st.substatus : ""}`, st.substatusMessage ? `message: ${st.substatusMessage}` : null, st.tool ? `tool: ${st.tool}` : null, st.sending?.txLink ? `source: ${st.sending.txLink}` : null, st.receiving?.txLink ? `destination: ${st.receiving.txLink}` : null, st.explorerLink ? `explorer: ${st.explorerLink}` : null, st.hint ? `hint: ${st.hint}` : null].filter(Boolean).join(String.fromCharCode(10)));
      return 0;
    }
    if (cmd === "mcp") { await import("./mcp-server.js"); return 0; }
    io.error(`Unknown command: ${cmd}\n`); io.log(HELP); return 1;
  } catch (e) {
    if (json) io.log(JSON.stringify({ error: String(e?.message || e) }));
    else io.error("Error: " + String(e?.message || e));
    return 1;
  }
}

function isEntry() {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
}
if (isEntry()) {
  process.exitCode = await main();
}
