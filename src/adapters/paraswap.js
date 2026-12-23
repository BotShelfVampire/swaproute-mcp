// ParaSwap / Velora Market API adapter.
// Fee params (verified live): GET /prices ...&partner=<name>&partnerAddress=<recipient>&partnerFeeBps=<bps>
//   -> response priceRoute.partnerFee (percent), priceRoute.destAmountAfterFee.
// POST /transactions/:chainId with the same partner fields -> unsigned tx whose calldata contains partnerAddress.
// Permissionless: no API key, no registration, no KYC. Fee is taken from the destination token at settlement
// and paid on-chain to partnerAddress.
import { APP_ID, CHAINS, NATIVE_EVM } from "../config.js";
import { httpJson } from "../http.js";

const BASE = "https://api.paraswap.io";

export const paraswap = {
  id: "paraswap",
  name: "ParaSwap (Velora) Market API",
  family: "evm",
  fee: {
    mechanism: "partnerAddress + partnerFeeBps on /prices and /transactions",
    payout: "on-chain at settlement, paid directly to partnerAddress (isDirectFeeTransfer: true). Velora Market keeps 15% of the partner fee, so the recipient receives about 85% of the 0.25%.",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: false,
    directToRecipient: true,
  },
  supports(chain) { return CHAINS[chain]?.routers.includes("paraswap"); },

  async quote(req) {
    const c = CHAINS[req.chain];
    const qs = new URLSearchParams({
      srcToken: req.from.address, destToken: req.to.address,
      srcDecimals: String(req.from.decimals), destDecimals: String(req.to.decimals),
      amount: req.amountRaw, side: "SELL", network: String(c.chainId),
      partner: APP_ID,
    });
    if (req.feeBps > 0) { qs.set("partnerAddress", req.feeRecipient); qs.set("partnerFeeBps", String(req.feeBps)); }
    const { status, json } = await httpJson(`${BASE}/prices?${qs}`);
    const pr = json.priceRoute;
    if (!pr) throw new Error("ParaSwap: no priceRoute");
    const gross = pr.destAmount;
    const net = pr.destAmountAfterFee ?? pr.destAmount;
    return {
      router: "paraswap",
      httpStatus: status,
      amountInRaw: pr.srcAmount,
      amountOutRaw: net,
      amountOutGrossRaw: gross,
      fee: {
        bps: req.feeBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "destination token",
        amountRaw: (BigInt(gross) - BigInt(net)).toString(),
        verifiedInResponse: req.feeBps > 0 ? Number(pr.partnerFee) === req.feeBps / 100 && pr.partner === APP_ID : null,
        responseEvidence: { partner: pr.partner ?? null, partnerFee: pr.partnerFee ?? null, destAmountAfterFee: pr.destAmountAfterFee ?? null },
      },
      gasEstimate: pr.gasCost ?? null,
      approvalSpender: req.from.native ? null : (pr.tokenTransferProxy || pr.contractAddress),
      raw: pr,
    };
  },

  async build(req, quote) {
    if (!req.sender) throw new Error("sender (user wallet address) is required to build a transaction");
    const c = CHAINS[req.chain];
    const pr = quote.raw;
    const slippage = req.slippageBps ?? 50;
    const body = {
      srcToken: pr.srcToken, destToken: pr.destToken,
      srcAmount: pr.srcAmount,
      priceRoute: pr,
      userAddress: req.sender,
      slippage,
      partner: APP_ID,
    };
    // isDirectFeeTransfer pays the partner fee to partnerAddress inside the swap instead of accruing it in
    // Velora's AugustusFeeVault for a later claim (verified by eth_simulateV1 on Base).
    if (req.feeBps > 0) { body.partnerAddress = req.feeRecipient; body.partnerFeeBps = String(req.feeBps); body.isDirectFeeTransfer = true; }
    if (req.recipient) body.receiver = req.recipient;
    const { status, json } = await httpJson(`${BASE}/transactions/${c.chainId}?ignoreChecks=true`, { method: "POST", body });
    const minOut = (BigInt(quote.amountOutRaw) * BigInt(10000 - slippage)) / 10000n;
    return {
      httpStatus: status,
      type: "evm_transaction",
      unsigned: true,
      transaction: { chainId: json.chainId ?? c.chainId, from: json.from, to: json.to, data: json.data, value: json.value, gasPrice: json.gasPrice },
      minAmountOutRaw: minOut.toString(),
      feeRecipientInCalldata: req.feeBps > 0 ? json.data.toLowerCase().includes(req.feeRecipient.slice(2).toLowerCase()) : null,
      approval: quote.approvalSpender ? { token: req.from.address, spender: quote.approvalSpender, amountRaw: req.amountRaw } : null,
    };
  },
};
