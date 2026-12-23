// SwapRoute configuration: fee recipients, fee bounds, chains and token registry.
// Neutral developer-tool brand. No private keys are ever read or stored.

export const BRAND = "SwapRoute";
export const APP_ID = "swaproute-mcp";
export const VERSION = "0.1.0";

// Official integrator / partner fee bounds: 0.10% .. 0.50%.
export const FEE_BPS_MIN = 10;
export const FEE_BPS_MAX = 50;
export const FEE_BPS_DEFAULT = 25;

// Fee recipients (public receive-only addresses).
export const FEE_RECIPIENTS = Object.freeze({
  evm: "0xa22BbF67c85264e2606E133315858f9567DEfF8D",
  solana: "27f9r4obVczWnFMiUxq34jMN5eve5CuNTWYhY7EyCQsR",
  ton: "UQBimKw2uQPOZYXFYHNL6pcT3NwtUiBKrsQCPayIhPoArNlV",
  sui: "0x711ec17bc04d82d6b9da72922647c71772973de42a84c9c89ebf6f08fa582557",
});

export const NATIVE_EVM = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

// Chains. Routers list the adapters that serve each chain (see src/adapters).
export const CHAINS = Object.freeze({
  ethereum:  { family: "evm", chainId: 1,     kyber: "ethereum",  cow: "mainnet",      native: "ETH", routers: ["paraswap", "kyberswap", "lifi", "cowswap"] },
  base:      { family: "evm", chainId: 8453,  kyber: "base",      cow: "base",         native: "ETH", routers: ["paraswap", "kyberswap", "lifi", "cowswap"] },
  arbitrum:  { family: "evm", chainId: 42161, kyber: "arbitrum",  cow: "arbitrum_one", native: "ETH", routers: ["paraswap", "kyberswap", "lifi", "cowswap"] },
  optimism:  { family: "evm", chainId: 10,    kyber: "optimism",  cow: null,           native: "ETH", routers: ["paraswap", "kyberswap", "lifi"] },
  polygon:   { family: "evm", chainId: 137,   kyber: "polygon",   cow: null,           native: "POL", routers: ["paraswap", "kyberswap", "lifi"] },
  bnb:       { family: "evm", chainId: 56,    kyber: "bsc",       cow: null,           native: "BNB", routers: ["paraswap", "kyberswap", "lifi"] },
  avalanche: { family: "evm", chainId: 43114, kyber: "avalanche", cow: null,           native: "AVAX", routers: ["paraswap", "kyberswap", "lifi"] },
  solana:    { family: "solana", native: "SOL", routers: ["lifi", "jupiter"] },
  ton:       { family: "ton",    native: "TON", routers: ["stonfi"] },
  sui:       { family: "sui",    native: "SUI", routers: ["cetus"] },
});

const CHAIN_ALIASES = {
  eth: "ethereum", mainnet: "ethereum", "1": "ethereum",
  bsc: "bnb", binance: "bnb", "56": "bnb",
  matic: "polygon", pol: "polygon", "137": "polygon",
  arb: "arbitrum", "42161": "arbitrum",
  op: "optimism", "10": "optimism",
  "8453": "base",
  avax: "avalanche", "43114": "avalanche",
  sol: "solana",
  toncoin: "ton",
};

export function normalizeChain(input) {
  if (input === undefined || input === null) throw new Error("chain is required");
  const k = String(input).trim().toLowerCase();
  const name = CHAINS[k] ? k : CHAIN_ALIASES[k];
  if (!name) throw new Error(`Unsupported chain: ${input}. Supported: ${Object.keys(CHAINS).join(", ")}`);
  return name;
}

// Token registry: symbol -> { address, decimals }. Native gas tokens use the EVM native sentinel.
const E = NATIVE_EVM;
export const TOKENS = Object.freeze({
  ethereum: {
    ETH: { address: E, decimals: 18, native: true },
    WETH: { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 },
    USDC: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
    USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
    WBTC: { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", decimals: 8 },
    DAI: { address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18 },
  },
  base: {
    ETH: { address: E, decimals: 18, native: true },
    WETH: { address: "0x4200000000000000000000000000000000000006", decimals: 18 },
    USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
  },
  arbitrum: {
    ETH: { address: E, decimals: 18, native: true },
    WETH: { address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", decimals: 18 },
    USDC: { address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6 },
    USDT: { address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", decimals: 6 },
    WBTC: { address: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", decimals: 8 },
  },
  optimism: {
    ETH: { address: E, decimals: 18, native: true },
    WETH: { address: "0x4200000000000000000000000000000000000006", decimals: 18 },
    USDC: { address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", decimals: 6 },
    USDT: { address: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58", decimals: 6 },
  },
  polygon: {
    POL: { address: E, decimals: 18, native: true },
    MATIC: { address: E, decimals: 18, native: true },
    USDC: { address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6 },
    USDT: { address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", decimals: 6 },
    WETH: { address: "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619", decimals: 18 },
  },
  bnb: {
    BNB: { address: E, decimals: 18, native: true },
    WBNB: { address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", decimals: 18 },
    USDC: { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18 },
    USDT: { address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
  },
  avalanche: {
    AVAX: { address: E, decimals: 18, native: true },
    USDC: { address: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", decimals: 6 },
    USDT: { address: "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF6773", decimals: 6 },
  },
  solana: {
    SOL: { address: "So11111111111111111111111111111111111111112", decimals: 9, native: true },
    USDC: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
    USDT: { address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  },
  ton: {
    TON: { address: "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c", decimals: 9, native: true },
    USDT: { address: "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs", decimals: 6 },
  },
  sui: {
    SUI: { address: "0x2::sui::SUI", decimals: 9, native: true },
    USDC: { address: "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC", decimals: 6 },
  },
});

export function resolveToken(chain, token) {
  if (!token) throw new Error("token is required");
  const reg = TOKENS[chain] || {};
  const sym = String(token).trim().toUpperCase();
  if (reg[sym]) return { symbol: sym, ...reg[sym] };
  const t = String(token).trim();
  const fam = CHAINS[chain].family;
  if (fam === "evm" && /^0x[0-9a-fA-F]{40}$/.test(t)) {
    const known = Object.entries(reg).find(([, v]) => v.address.toLowerCase() === t.toLowerCase());
    return { symbol: known ? known[0] : null, address: t, decimals: known ? known[1].decimals : null, native: t.toLowerCase() === E.toLowerCase() };
  }
  if (fam === "solana" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(t)) return { symbol: null, address: t, decimals: null };
  if (fam === "ton" && /^[A-Za-z0-9_-]{48}$/.test(t)) return { symbol: null, address: t, decimals: null, native: t === reg.TON.address };
  if (fam === "sui" && t.includes("::")) return { symbol: null, address: t, decimals: null };
  throw new Error(`Unknown token "${token}" on ${chain}. Use a registered symbol (${Object.keys(reg).join(", ")}) or a raw address.`);
}

export function parseFeeBps(value) {
  if (value === undefined || value === null || value === "") return FEE_BPS_DEFAULT;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`feeBps must be an integer, got ${value}`);
  if (n < FEE_BPS_MIN || n > FEE_BPS_MAX) throw new Error(`feeBps must be between ${FEE_BPS_MIN} and ${FEE_BPS_MAX} (0.10%-0.50%), got ${n}`);
  return n;
}

// Convert a decimal human amount ("1.5") to base units.
export function toBaseUnits(amount, decimals) {
  const s = String(amount).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid amount: ${amount}`);
  if (decimals === null || decimals === undefined) throw new Error("Token decimals unknown for raw address; pass amountRaw (base units) instead");
  const [i, f = ""] = s.split(".");
  if (f.length > decimals) throw new Error(`Amount ${amount} has more than ${decimals} decimal places`);
  return (BigInt(i) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0")).toString();
}

export function fromBaseUnits(raw, decimals) {
  if (raw === null || raw === undefined || decimals === null || decimals === undefined) return null;
  const neg = String(raw).startsWith("-");
  const v = BigInt(neg ? String(raw).slice(1) : String(raw));
  const base = 10n ** BigInt(decimals);
  const i = v / base;
  const f = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + i.toString() + (f ? "." + f : "");
}

export function feeRecipientFor(chain) {
  return FEE_RECIPIENTS[CHAINS[chain].family];
}
