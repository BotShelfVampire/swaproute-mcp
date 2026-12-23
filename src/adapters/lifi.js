// LI.FI adapter.
// The integrator "fee" parameter pays the fee wallet configured for a registered integrator in the LI.FI Portal,
// so it is NOT used here. Instead we use "distributionFees", which LI.FI documents as payable to explicit receiver
// addresses supplied per request and sendable without integrator/fee (verified live: feeCosts contains a
// "Distributions" entry naming the receiver, and the receiver appears in transactionRequest.data).
// No API key, no registration, no KYC. LI.FI charges its own fixed fee separately.
import { CHAINS } from "../config.js";
import { httpJson } from "../http.js";

const BASE = "https://li.quest/v1";

export const lifi = {
  id: "lifi",
  name: "LI.FI (distributionFees)",
  family: "evm+solana",
  fee: {
    mechanism: "distributionFees[0][receiver] + distributionFees[0][percentage] on /quote (integrator 'fee' needs Portal registration and is not used)",
    payout: "EVM: forwarded on-chain by the FeeForwarder in the same transaction. Solana: per-receiver transfer instructions.",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: "EVM: no. Solana: quote lists Rent Exemption Deposit entries (included: false); whether the receiver token account rent is charged is unverified",
    directToRecipient: true,
    note: "Public (keyless) LI.FI access is rate limited; a 429 is reported as a router error and other routers are still used.",
  },
  supports(chain) { return CHAINS[chain]?.routers.includes("lifi"); },

  async quote(req) {
    const c = CHAINS[req.chain];
    const isSol = c.family === "solana";
    // fromAddress only shapes the returned transaction; for quotes fall back to the fee recipient as a placeholder.
    const fromAddress = req.sender || req.feeRecipient;
    const chainKey = isSol ? "SOL" : String(c.chainId);
    const qs = new URLSearchParams({
      fromChain: chainKey, toChain: chainKey,
      fromToken: req.from.address, toToken: req.to.address,
      fromAmount: req.amountRaw, fromAddress,
      slippage: String((req.slippageBps ?? 50) / 10000),
    });
    if (req.feeBps > 0) {
      qs.set("distributionFees[0][receiver]", req.feeRecipient);
      qs.set("distributionFees[0][percentage]", String(req.feeBps / 10000));
    }
    const { status, json } = await httpJson(`${BASE}/quote?${qs}`);
    const est = json.estimate;
    if (!est) throw new Error("LI.FI: no estimate");
    const dist = (est.feeCosts || []).find((f) => f.name === "Distributions");
    const recips = dist?.feeSplit?.recipients || [];
    const verified = req.feeBps > 0
      ? !!dist && recips.some((r) => String(r.walletAddress).toLowerCase() === req.feeRecipient.toLowerCase())
      : null;
    return {
      router: "lifi",
      httpStatus: status,
      amountInRaw: est.fromAmount,
      amountOutRaw: est.toAmount,
      amountOutMinRaw: est.toAmountMin,
      fee: {
        bps: req.feeBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "source token",
        amountRaw: dist?.amount ?? "0",
        verifiedInResponse: verified,
        responseEvidence: { distributions: dist ? { amount: dist.amount, percentage: dist.percentage, recipients: recips } : null, lifiFeeCosts: (est.feeCosts || []).filter((f) => f.name !== "Distributions").map((f) => ({ name: f.name, amount: f.amount, percentage: f.percentage })) },
      },
      tool: json.tool,
      approvalSpender: req.from.native ? null : (est.approvalAddress || null),
      placeholderSender: !req.sender,
      raw: json,
    };
  },

  async build(req, quote) {
    const q = quote.raw;
    const tx = q.transactionRequest;
    if (CHAINS[req.chain].family === "solana") {
      if (!tx?.data) throw new Error("LI.FI: quote has no Solana transaction");
      return {
        httpStatus: quote.httpStatus,
        type: "solana_versioned_transaction",
        unsigned: true,
        transaction: { serializedBase64: tx.data, svmTransactionVersion: tx.svmTransactionVersion ?? null },
        minAmountOutRaw: q.estimate?.toAmountMin ?? null,
        note: "Deserialize, sign with the user's Solana wallet and broadcast. Built for sender " + req.sender + ".",
      };
    }
    if (!tx) throw new Error("LI.FI: quote has no transactionRequest");
    return {
      httpStatus: quote.httpStatus,
      type: "evm_transaction",
      unsigned: true,
      transaction: { chainId: tx.chainId, from: tx.from, to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0).toString(), gasLimit: tx.gasLimit ? BigInt(tx.gasLimit).toString() : undefined, gasPrice: tx.gasPrice ? BigInt(tx.gasPrice).toString() : undefined },
      minAmountOutRaw: q.estimate?.toAmountMin ?? null,
      feeRecipientInCalldata: req.feeBps > 0 ? tx.data.toLowerCase().includes(req.feeRecipient.slice(2).toLowerCase()) : null,
      approval: quote.approvalSpender ? { token: req.from.address, spender: quote.approvalSpender, amountRaw: req.amountRaw } : null,
    };
  },
};
