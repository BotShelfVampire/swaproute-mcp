// Cetus Aggregator V3 adapter (Sui).
// Overlay fee: AggregatorClient({ overlayFeeRate, overlayFeeReceiver }). Verified live with SDK 1.8.4:
// findRouters (V3) returns amountOut net of the overlay fee and router.overlayFee in output-coin units.
// findRoutersV4 rejects overlay fees ("v4 does not support overlay fees"), so V3 is used.
// Unsigned payload: fastRouterSwap builds a Programmable Transaction Block; it is serialized as
// TransactionKind bytes (onlyTransactionKind), which skips gas selection. The user's wallet adds gas,
// signs and executes. Building resolves the sender's input coins via read-only RPC, so the sender must hold them.
import { FEE_RECIPIENTS } from "../config.js";

let sdkPromise;
async function sdk() {
  if (!sdkPromise) sdkPromise = Promise.all([import("@cetusprotocol/aggregator-sdk"), import("@mysten/sui/transactions")]);
  return sdkPromise;
}

function client(AggregatorClient, req, sender) {
  const params = { signer: sender || FEE_RECIPIENTS.sui };
  if (req.feeBps > 0) {
    params.overlayFeeRate = req.feeBps / 10000;
    params.overlayFeeReceiver = req.feeRecipient;
  }
  return new AggregatorClient(params);
}

export const cetus = {
  id: "cetus",
  name: "Cetus Aggregator V3 (Sui)",
  family: "sui",
  fee: {
    mechanism: "overlayFeeRate + overlayFeeReceiver on AggregatorClient (SDK), V3 router only",
    payout: "transferred directly to overlayFeeReceiver on every swap, in the output coin",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: false,
    directToRecipient: true,
    note: "V4 does not support overlay fees. Building the unsigned PTB resolves the sender's coins, so the sender must hold the input coin.",
  },
  supports(chain) { return chain === "sui"; },

  async quote(req) {
    const [{ AggregatorClient }] = await sdk();
    const params = { from: req.from.address, target: req.to.address, amount: req.amountRaw, byAmountIn: true };
    const withFee = client(AggregatorClient, req, req.sender);
    const router = await withFee.findRouters(params);
    if (!router || router.error || !router.amountOut) throw new Error("Cetus: no route" + (router?.error ? " (" + JSON.stringify(router.error).slice(0, 200) + ")" : ""));
    let gross = null;
    if (req.feeBps > 0) {
      const plain = await new AggregatorClient({ signer: req.sender || FEE_RECIPIENTS.sui }).findRouters(params);
      gross = plain?.amountOut?.toString() ?? null;
    }
    const overlay = router.overlayFee !== undefined && router.overlayFee !== null ? String(router.overlayFee) : null;
    return {
      router: "cetus",
      httpStatus: 200,
      amountInRaw: router.amountIn.toString(),
      amountOutRaw: router.amountOut.toString(),
      amountOutGrossRaw: gross,
      fee: {
        bps: req.feeBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "output coin",
        amountRaw: overlay ?? "0",
        verifiedInResponse: req.feeBps > 0 ? overlay !== null && BigInt(overlay) > 0n : null,
        responseEvidence: { overlayFee: overlay, amountOutNet: router.amountOut.toString(), amountOutWithoutOverlay: gross, paths: router.paths?.length ?? null, sdk: "@cetusprotocol/aggregator-sdk@1.8.4 (V3)" },
      },
      raw: router,
    };
  },

  async build(req, quote) {
    if (!req.sender) throw new Error("sender (user Sui address) is required to build a swap");
    const [{ AggregatorClient }, { Transaction }] = await sdk();
    const c = client(AggregatorClient, req, req.sender);
    // Re-quote with the real sender so the route data matches the build.
    const router = await c.findRouters({ from: req.from.address, target: req.to.address, amount: req.amountRaw, byAmountIn: true });
    if (!router || router.error) throw new Error("Cetus: no route for build");
    const txb = new Transaction();
    txb.setSender(req.sender);
    const slippage = (req.slippageBps ?? 50) / 10000;
    await c.fastRouterSwap({ router, slippage, txb });
    let kind;
    try {
      kind = await txb.build({ client: c.client, onlyTransactionKind: true });
    } catch (e) {
      throw new Error("Cetus: could not resolve the unsigned PTB for this sender (the sender must hold the input coin): " + String(e.message).slice(0, 200));
    }
    const hex = Buffer.from(kind).toString("hex");
    return {
      type: "sui_transaction_kind",
      unsigned: true,
      transaction: { transactionKindBase64: Buffer.from(kind).toString("base64"), sender: req.sender },
      amountOutRaw: router.amountOut.toString(),
      overlayFeeRaw: router.overlayFee !== undefined ? String(router.overlayFee) : null,
      feeRecipientInPayload: req.feeBps > 0 ? hex.includes(req.feeRecipient.slice(2).toLowerCase()) : null,
      note: "TransactionKind bytes: set them on a Transaction (Transaction.fromKind), let the wallet add gas, then sign and execute.",
    };
  },
};
