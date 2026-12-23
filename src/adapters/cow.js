// CoW Protocol order-book adapter.
// Partner fee: metadata.partnerFee { volumeBps, recipient } inside the appData document sent to POST /api/v1/quote
// (verified live: the quote echoes the appData and appDataHash).
// Caveats (from CoW docs / Integrator Terms): partner fees are subject to the Integrator Terms; appCode is described
// as an identifier "allocated" to the integrator; payouts are aggregated weekly, paid in the native token, only above
// a threshold, net of a CoW DAO revenue share. So this is NOT a same-transaction direct payout.
// Output is an unsigned EIP-712 order, not a transaction. Opt-in only (includeOptIn).
import { APP_ID, CHAINS } from "../config.js";
import { httpJson } from "../http.js";

export const cowswap = {
  id: "cowswap",
  name: "CoW Protocol order book",
  family: "evm",
  optIn: true,
  fee: {
    mechanism: "appData.metadata.partnerFee { volumeBps, recipient }",
    payout: "aggregated weekly off-swap payout in native token, above threshold, net of CoW DAO revenue share",
    kyc: false, apiKey: false, registration: "unclear: terms describe appCode as allocated to the integrator",
    recipientPrefundOrInit: false,
    directToRecipient: false,
  },
  supports(chain) { return !!CHAINS[chain]?.cow; },

  appData(req) {
    const doc = { version: "1.16.0", appCode: APP_ID, metadata: {} };
    if (req.feeBps > 0) doc.metadata.partnerFee = { volumeBps: req.feeBps, recipient: req.feeRecipient };
    return JSON.stringify(doc);
  },

  async quote(req) {
    if (!req.sender) throw new Error("CoW Swap requires a sender address (order owner) for quotes");
    if (req.from.native || req.to.native) throw new Error("CoW Swap quotes need ERC-20 tokens; use WETH instead of native ETH");
    const c = CHAINS[req.chain];
    const appData = this.appData(req);
    const body = {
      sellToken: req.from.address, buyToken: req.to.address,
      from: req.sender, receiver: req.recipient || req.sender,
      sellAmountBeforeFee: req.amountRaw, kind: "sell", appData,
    };
    const { status, json } = await httpJson(`https://api.cow.fi/${c.cow}/api/v1/quote`, { method: "POST", body });
    const q = json.quote;
    if (!q) throw new Error("CoW: no quote");
    let echoed = null;
    try { echoed = JSON.parse(q.appData); } catch {}
    const pf = echoed?.metadata?.partnerFee;
    const verified = req.feeBps > 0 ? !!pf && Number(pf.volumeBps) === req.feeBps && String(pf.recipient).toLowerCase() === req.feeRecipient.toLowerCase() : null;
    return {
      router: "cowswap",
      httpStatus: status,
      amountInRaw: req.amountRaw,
      amountOutRaw: q.buyAmount,
      fee: {
        bps: req.feeBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "per CoW partner fee policy (volume fee)",
        amountRaw: null,
        verifiedInResponse: verified,
        responseEvidence: { appData: q.appData, appDataHash: q.appDataHash, protocolFeeBps: json.protocolFeeBps ?? null },
      },
      networkFeeRaw: q.feeAmount,
      raw: json,
    };
  },

  async build(req, quote) {
    const q = quote.raw.quote;
    const slippage = req.slippageBps ?? 50;
    const buyMin = (BigInt(q.buyAmount) * BigInt(10000 - slippage)) / 10000n;
    return {
      httpStatus: quote.httpStatus,
      type: "cow_eip712_order",
      unsigned: true,
      note: "Sign this order as EIP-712 typed data with the CoW settlement domain, then POST it to the CoW order book. sellAmount/feeAmount handling must follow CoW signing rules (amountsToSign).",
      order: {
        sellToken: q.sellToken, buyToken: q.buyToken, receiver: q.receiver,
        sellAmount: q.sellAmount, buyAmount: buyMin.toString(), feeAmount: q.feeAmount,
        validTo: q.validTo, appData: q.appDataHash, kind: q.kind,
        partiallyFillable: q.partiallyFillable, sellTokenBalance: q.sellTokenBalance,
        buyTokenBalance: q.buyTokenBalance, signingScheme: q.signingScheme,
      },
      appDataDocument: q.appData,
      quoteId: quote.raw.id ?? null,
    };
  },
};
