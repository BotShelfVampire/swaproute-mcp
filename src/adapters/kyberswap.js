// KyberSwap Aggregator API v1 adapter.
// Fee params (verified live): GET /{chain}/api/v1/routes?feeAmount=<bps>&chargeFeeBy=currency_out&isInBps=true&feeReceiver=<recipient>
//   -> routeSummary.extraFee echoes them and routeSummary.amountOut is net of the fee.
// POST /{chain}/api/v1/route/build -> unsigned calldata containing feeReceiver.
// Header x-client-id is a free-form client identifier (not a key). No registration, no KYC.
import { APP_ID, CHAINS } from "../config.js";
import { httpJson } from "../http.js";

const BASE = "https://aggregator-api.kyberswap.com";
const H = { "x-client-id": APP_ID };

export const kyberswap = {
  id: "kyberswap",
  name: "KyberSwap Aggregator API",
  family: "evm",
  fee: {
    mechanism: "feeAmount + isInBps + chargeFeeBy + feeReceiver on /routes",
    payout: "on-chain during the swap, to feeReceiver",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: false,
    directToRecipient: true,
  },
  supports(chain) { return CHAINS[chain]?.routers.includes("kyberswap"); },

  async quote(req) {
    const c = CHAINS[req.chain];
    const qs = new URLSearchParams({ tokenIn: req.from.address, tokenOut: req.to.address, amountIn: req.amountRaw });
    if (req.feeBps > 0) {
      qs.set("feeAmount", String(req.feeBps));
      qs.set("chargeFeeBy", "currency_out");
      qs.set("isInBps", "true");
      qs.set("feeReceiver", req.feeRecipient);
    }
    const { status, json } = await httpJson(`${BASE}/${c.kyber}/api/v1/routes?${qs}`, { headers: H });
    const rs = json?.data?.routeSummary;
    if (!rs) throw new Error("KyberSwap: no routeSummary");
    const ex = rs.extraFee;
    const verified = req.feeBps > 0
      ? !!ex && String(ex.feeAmount) === String(req.feeBps) && ex.isInBps === true && String(ex.feeReceiver).toLowerCase() === req.feeRecipient.toLowerCase()
      : null;
    return {
      router: "kyberswap",
      httpStatus: status,
      amountInRaw: rs.amountIn,
      amountOutRaw: rs.amountOut,
      fee: {
        bps: req.feeBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "destination token",
        amountRaw: req.feeBps > 0 ? ((BigInt(rs.amountOut) * BigInt(req.feeBps)) / BigInt(10000 - req.feeBps)).toString() : "0",
        amountEstimated: true,
        verifiedInResponse: verified,
        responseEvidence: { extraFee: ex ?? null },
      },
      gasEstimate: rs.gas ?? null,
      routerAddress: json.data.routerAddress,
      approvalSpender: req.from.native ? null : json.data.routerAddress,
      raw: rs,
    };
  },

  async build(req, quote) {
    if (!req.sender) throw new Error("sender (user wallet address) is required to build a transaction");
    const c = CHAINS[req.chain];
    const body = {
      routeSummary: quote.raw,
      sender: req.sender,
      recipient: req.recipient || req.sender,
      slippageTolerance: req.slippageBps ?? 50,
      source: APP_ID,
    };
    const { status, json } = await httpJson(`${BASE}/${c.kyber}/api/v1/route/build`, { method: "POST", body, headers: H });
    const d = json.data;
    return {
      httpStatus: status,
      type: "evm_transaction",
      unsigned: true,
      transaction: { chainId: c.chainId, from: req.sender, to: d.routerAddress, data: d.data, value: d.transactionValue ?? "0" },
      amountOutRaw: d.amountOut,
      feeRecipientInCalldata: req.feeBps > 0 ? d.data.toLowerCase().includes(req.feeRecipient.slice(2).toLowerCase()) : null,
      approval: quote.approvalSpender ? { token: req.from.address, spender: quote.approvalSpender, amountRaw: req.amountRaw } : null,
    };
  },
};
