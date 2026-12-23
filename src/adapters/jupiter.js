// Jupiter (Solana) adapter - quote only, fee collection NOT ready.
// Live: https://lite-api.jup.ag/swap/v1/quote?...&platformFeeBps=25 returns platformFee {feeBps: 25} without a key.
// But collecting the fee needs feeAccount = an INITIALIZED token account of the input or output mint owned for the
// fee recipient (docs: "the token account needs to be initialized beforehand"). A read-only RPC check showed the
// configured Solana fee recipient has no on-chain account and zero token accounts, so no fee can be routed yet.
// Swap V2 /order referral fees need a referral account (referralFee 50-255 bps).
// Therefore this adapter is opt-in, quotes WITHOUT a platform fee by default, and never builds transactions.
import { httpJson } from "../http.js";

const BASE = "https://lite-api.jup.ag/swap/v1";

export const jupiter = {
  id: "jupiter",
  name: "Jupiter Swap API (Solana)",
  family: "solana",
  optIn: true,
  quoteOnly: true,
  fee: {
    mechanism: "platformFeeBps on /quote + feeAccount on /swap",
    payout: "to feeAccount (a token account, not the wallet address) during the swap",
    kyc: false, apiKey: "not required for keyless access (low rate limit)", registration: false,
    recipientPrefundOrInit: "YES: feeAccount token account must be initialized beforehand (rent ~0.002 SOL per mint)",
    directToRecipient: false,
  },
  supports(chain) { return chain === "solana"; },

  async quote(req) {
    const qs = new URLSearchParams({ inputMint: req.from.address, outputMint: req.to.address, amount: req.amountRaw, slippageBps: String(req.slippageBps ?? 50) });
    // Only request a platform fee if a pre-initialized fee token account is explicitly supplied.
    if (req.feeBps > 0 && req.jupiterFeeAccount) qs.set("platformFeeBps", String(req.feeBps));
    const { status, json } = await httpJson(`${BASE}/quote?${qs}`);
    if (!json.outAmount) throw new Error("Jupiter: no outAmount");
    return {
      router: "jupiter",
      httpStatus: status,
      amountInRaw: json.inAmount,
      amountOutRaw: json.outAmount,
      amountOutMinRaw: json.otherAmountThreshold,
      fee: {
        bps: req.jupiterFeeAccount ? req.feeBps : 0,
        recipient: req.jupiterFeeAccount ?? null,
        chargedIn: "input or output mint",
        amountRaw: json.platformFee?.amount ?? "0",
        verifiedInResponse: req.jupiterFeeAccount ? json.platformFee?.feeBps === req.feeBps : null,
        responseEvidence: { platformFee: json.platformFee ?? null },
        warning: req.jupiterFeeAccount ? undefined : "No integrator fee applied: the fee recipient has no initialized token account (feeAccount). Quote is for price comparison only.",
      },
      raw: json,
    };
  },

  async build() {
    throw new Error("Jupiter transaction building is not enabled in Phase 1: fee collection requires a pre-initialized feeAccount token account for the recipient.");
  },
};
