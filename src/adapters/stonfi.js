// STON.fi (TON) adapter.
// Quote: POST https://api.ston.fi/v1/swap/simulate?offer_address&ask_address&units&slippage_tolerance&referral_address&referral_fee_bps
// Verified live: with dex_v2=false the route stays on the DEX v1 router and fee_percent rises by ~0.10% when the
// referral is set. STON.fi docs: DEX v1 pays the referrer directly in the swap transaction (fixed 0.1%), while
// DEX v2 accrues referral fees in Vault contracts that the owner must withdraw later. Default routing prefers v2,
// so v1Only pins DEX v1 for direct payout. Without v1Only, v2 is allowed and the fee is flagged as vault-accrued.
// Unsigned payload: built locally with @ston-fi/sdk (no chain reads needed because simulate returns the router
// jetton wallets). The referral address is encoded in the swap body.
import { StonApiClient } from "@ston-fi/api";
import { dexFactory } from "@ston-fi/sdk";
import { Address, beginCell, Cell } from "@ton/core";

const TON_NATIVE = "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c";
const api = new StonApiClient();

// Offline provider: contract getters are never called because every wallet address comes from the simulation.
function offlineProvider() {
  const provider = {
    open: (c) => new Proxy(c, {
      get: (t, p) => typeof t[p] === "function"
        ? (...a) => (a.length && a[0] && typeof a[0] === "object" && "open" in a[0] ? t[p](...a) : t[p](provider, ...a))
        : t[p],
    }),
  };
  return provider;
}

// Resolve the user's own jetton wallet for the offer jetton via a read-only get-method on the public TON HTTP API.
async function userJettonWallet(jettonMinter, owner) {
  const boc = beginCell().storeAddress(Address.parse(owner)).endCell().toBoc().toString("base64");
  const res = await fetch("https://toncenter.com/api/v2/runGetMethod", {
    method: "POST", headers: { "content-type": "application/json", "user-agent": "swaproute-mcp/0.1.0" },
    body: JSON.stringify({ address: jettonMinter, method: "get_wallet_address", stack: [["tvm.Slice", boc]] }),
  });
  const j = await res.json();
  if (!res.ok || !j.ok || j.result?.exit_code !== 0) throw new Error("TON API: could not resolve user jetton wallet");
  const cellB64 = j.result.stack[0][1].bytes;
  return Cell.fromBoc(Buffer.from(cellB64, "base64"))[0].beginParse().loadAddress().toString();
}

function bodyContainsAddress(body, addr) {
  const target = Address.parse(addr);
  const stack = [body];
  while (stack.length) {
    const c = stack.pop();
    // Scan every bit offset: addresses start at arbitrary bit positions.
    const probe = c.beginParse();
    const total = probe.remainingBits;
    for (let off = 0; off < total; off++) {
      const s = c.beginParse();
      s.skip(off);
      try {
        const a = s.loadAddress();
        if (a && a.equals(target)) return true;
      } catch { /* not an address at this offset */ }
    }
    stack.push(...c.refs);
  }
  return false;
}

export const stonfi = {
  id: "stonfi",
  name: "STON.fi DEX (TON)",
  family: "ton",
  fee: {
    mechanism: "referral_address + referral_fee_bps on /v1/swap/simulate; referralAddress on SDK swap builders",
    payout: "Default DEX v2: the requested referral bps (0.25% by default) accrues in a Vault owned by referral_address and is withdrawn later by that owner (withdrawal can be triggered by anyone, funds go to the owner). Legacy DEX v1 (stonV1Only): paid directly in the swap, fixed 0.1%.",
    kyc: false, apiKey: false, registration: false, recipientPrefundOrInit: false,
    directToRecipient: "v1 only",
  },
  supports(chain) { return chain === "ton"; },

  async quote(req) {
    // Default: restrict routing to DEX v2, where referral_fee_bps is honored (verified live: 25 bps reduces the
    // output by 0.25% versus 0 bps on the same v2 pool). DEX v1 pays a fixed 0.1% referral regardless of the
    // requested bps. v2 referral fees accrue in a Vault owned by the referral address and are withdrawn later.
    // stonV1Only: true keeps the legacy v1 route (direct payout, fixed 0.1%).
    const v1Only = req.stonV1Only === true;
    const params = {
      offerAddress: req.from.address, askAddress: req.to.address,
      offerUnits: req.amountRaw, slippageTolerance: String((req.slippageBps ?? 100) / 10000),
    };
    if (v1Only) params.dexV2 = false;
    else params.dexVersion = [2];
    if (req.feeBps > 0) { params.referralAddress = req.feeRecipient; params.referralFeeBps = req.feeBps; }
    const sim = await api.simulateSwap(params);
    const major = sim.router?.majorVersion;
    if (!v1Only && req.feeBps > 0 && major !== 2) {
      throw new Error("STON.fi: no DEX v2 route (router version " + major + "); refusing a route that would not collect the disclosed " + req.feeBps + " bps referral fee");
    }
    const effectiveBps = major === 1 && req.feeBps > 0 ? 10 : req.feeBps; // v1 referral is fixed at 0.1%
    return {
      router: "stonfi",
      httpStatus: 200,
      amountInRaw: sim.offerUnits,
      amountOutRaw: sim.askUnits,
      amountOutMinRaw: sim.minAskUnits,
      fee: {
        bps: req.feeBps,
        effectiveBps,
        recipient: req.feeBps > 0 ? req.feeRecipient : null,
        chargedIn: "input token",
        amountRaw: null,
        verifiedInResponse: null,
        responseEvidence: { routerMajorVersion: major, routerAddress: sim.routerAddress, poolFeeUnits: sim.feeUnits, poolFeePercent: sim.feePercent, dexVersionRestrictedTo: v1Only ? 1 : 2 },
        payoutMode: major === 1 ? "direct (DEX v1)" : "vault accrual (DEX v2) - requires later withdrawal by the recipient",
      },
      gasEstimate: sim.gasParams ?? null,
      raw: sim,
    };
  },

  async build(req, quote) {
    if (!req.sender) throw new Error("sender (user TON wallet address) is required to build a swap message");
    const sim = quote.raw;
    const dex = dexFactory(sim.router);
    const router = dex.Router.create(sim.routerAddress);
    const provider = offlineProvider();
    const referral = req.feeBps > 0 ? { referralAddress: req.feeRecipient } : {};
    if (sim.router.majorVersion >= 2 && req.feeBps > 0) referral.referralValue = req.feeBps;
    const receiver = req.recipient ? { receiverAddress: req.recipient } : {};
    const offerIsTon = req.from.address === TON_NATIVE;
    const askIsTon = req.to.address === TON_NATIVE;
    let p;
    if (offerIsTon) {
      p = await router.getSwapTonToJettonTxParams(provider, {
        userWalletAddress: req.sender, offerAmount: sim.offerUnits, minAskAmount: sim.minAskUnits,
        askJettonAddress: sim.askAddress, askJettonWalletAddress: sim.askJettonWallet,
        proxyTon: dex.pTON.create(sim.router.ptonMasterAddress), offerJettonWalletAddress: sim.offerJettonWallet,
        ...referral, ...receiver,
      });
    } else if (askIsTon) {
      const userOfferWallet = await userJettonWallet(sim.offerAddress, req.sender);
      p = await router.getSwapJettonToTonTxParams(provider, {
        userWalletAddress: req.sender, offerAmount: sim.offerUnits, minAskAmount: sim.minAskUnits,
        offerJettonAddress: sim.offerAddress, offerJettonWalletAddress: userOfferWallet,
        askJettonWalletAddress: sim.askJettonWallet,
        proxyTon: dex.pTON.create(sim.router.ptonMasterAddress),
        ...referral, ...receiver,
      });
    } else {
      const userOfferWallet = await userJettonWallet(sim.offerAddress, req.sender);
      p = await router.getSwapJettonToJettonTxParams(provider, {
        userWalletAddress: req.sender, offerAmount: sim.offerUnits, minAskAmount: sim.minAskUnits,
        offerJettonAddress: sim.offerAddress, askJettonAddress: sim.askAddress,
        offerJettonWalletAddress: userOfferWallet, askJettonWalletAddress: sim.askJettonWallet,
        ...referral, ...receiver,
      });
    }
    const body = p.body ?? p.payload;
    return {
      type: "ton_internal_message",
      unsigned: true,
      message: { to: p.to.toString(), valueNano: p.value.toString(), bodyBocBase64: body.toBoc().toString("base64") },
      minAmountOutRaw: sim.minAskUnits,
      feeRecipientInBody: req.feeBps > 0 ? bodyContainsAddress(body, req.feeRecipient) : null,
      note: "Send this internal message from the user's TON wallet (e.g. via TonConnect sendTransaction). valueNano includes attached gas.",
    };
  },
};
