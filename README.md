# SwapRoute MCP — Non-custodial LI.FI cross-chain swap MCP server (unsigned transactions)

**Swap in the browser:** [SwapRoute](https://botshelfvampire.com/swaproute/) swaps crypto in your own wallet, including across chains (EVM, Solana, TRON). Non-custodial, no account, no KYC, 0.25% fee shown before you sign.

**Get paid in crypto:** [SwapRoute Pay](https://botshelfvampire.com/swaproute-pay/?lang=en) creates a payment link and QR code in seconds. The payer pays from their own wallet and the crypto goes straight to your wallet. Supports USDC/USDT on 7 EVM chains, SOL and USDC on Solana, TON, Bitcoin, Sui, Cosmos Hub, Aptos, Litecoin and TRON. Non-custodial, no sign-up, no KYC, 0.25% fee paid by the payer.

Official site: [SwapRoute](https://botshelfvampire.com/swaproute/) (browser swap)

Browser tools: [large swaps](https://botshelfvampire.com/large-swap/), [small swaps](https://botshelfvampire.com/small-swap/), [X Money cash planner](https://botshelfvampire.com/xmoney/) (compares keeping dollars in X Money with a live SwapRoute quote; X Money is for eligible US users only). [SwapRoute Pay](https://botshelfvampire.com/swaproute-pay/?lang=en) creates stablecoin payment links; the payer pays USDC or USDT from their own wallet with direct transfers and no token approval, and a 0.25% fee goes to the SwapRoute fee address.

**SwapRoute** is a **non-custodial cross-chain swap MCP server and CLI** for AI agents. It gets live swap quotes from **LI.FI** and other public DEX aggregators and returns an **unsigned transaction** that the user's own wallet reviews, signs and broadcasts. No private keys, no seed phrases, no custody: the server never signs or sends anything.

Works with Claude Desktop, Claude Code, Cursor, Codex and any MCP client that supports stdio servers. Covers 10 chains across **EVM, Solana, TON and Sui**: Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche, Solana, TON and Sui.

- **Non-custodial by design**: quotes and unsigned payloads only (EVM transaction, Solana serialized transaction, TON internal message, Sui TransactionKind, CoW EIP-712 order)
- **LI.FI cross-chain swaps and bridges** on EVM and Solana via distributionFees (no integrator registration, no API key)
- **Transparent integrator fee**: default **25 bps = 0.25%** (configurable from 10 to 50 bps), embedded in the quote and checked against the live API response
- **One MCP server, one CLI**, installable with npx straight from GitHub

SwapRoute is an independent open-source project and is not affiliated with or endorsed by LI.FI or any other aggregator.

## Fees by route (measured 2026-12-23)

SwapRoute's own fee is **0.25%** (25 bps). The total platform fee depends on the router:

| Route | SwapRoute fee | Other platform fee | Total platform fee |
| --- | --- | --- | --- |
| Same-chain quote via KyberSwap or ParaSwap (`--router kyberswap` / `--router paraswap`) | 0.25% | none found | **0.25%**, plus DEX pool fees and price impact inside the rate, plus gas |
| Same-chain quote via LI.FI | 0.25% | LI.FI fixed fee 0.25% | **0.50%**, plus pool fees, price impact and gas |
| Cross-chain quote via LI.FI (`router: lifi`) | 0.25% | LI.FI fixed fee 0.25% | **0.50%**, plus bridge costs, price impact and gas |
| Cross-chain quote via Across (`router: across`, EVM to EVM, USDC/USDT/ETH) | 0.25% | Across bridge fee | **about 0.26%** total for USDC to USDC in samples, plus gas |

Measured same-chain, Arbitrum 1000 USDC to WETH: KyberSwap 0.656826573081355605 WETH, ParaSwap 0.656651846480945708 WETH, LI.FI 0.655196052525921279 WETH.

Browser pages with the same 0.25% SwapRoute fee: [same-chain swaps via KyberSwap](https://botshelfvampire.com/same-chain/) and [cross-chain swaps via Across](https://botshelfvampire.com/cross-chain/) (Across adds its own bridge fee, about 0.26% total for USDC in samples). Full breakdown: [SwapRoute fees](https://botshelfvampire.com/fees/), machine-readable [fees.json](https://botshelfvampire.com/fees.json).

## Quick start

```bash
npx github:BotShelfVampire/swaproute-mcp chains
npx -p github:BotShelfVampire/swaproute-mcp swaproute quote --chain ethereum --from USDC --to WETH --amount 1000
```

Requires Node.js 20 or newer.

## MCP server configuration

Claude Desktop (`claude_desktop_config.json`), Cursor, or any MCP client that supports stdio servers:

```json
{
  "mcpServers": {
    "swaproute": {
      "command": "npx",
      "args": ["-y", "-p", "github:BotShelfVampire/swaproute-mcp", "swaproute-mcp"]
    }
  }
}
```

From a local checkout:

```json
{
  "mcpServers": {
    "swaproute": {
      "command": "node",
      "args": ["/absolute/path/to/swap_mcp/src/mcp-server.js"]
    }
  }
}
```

## MCP tools

| Tool | Description |
| --- | --- |
| `list_supported_chains` | Supported chains (EVM, Solana, TON, Sui), routers including LI.FI, fee settings, fee recipients, and KYC / API key / recipient setup requirements |
| `get_swap_quote` | Live same-chain and cross-chain swap quotes via LI.FI and other DEX aggregators, integrator fee embedded and disclosed, best quote first. Read-only |
| `build_unsigned_swap_tx` | Builds an **unsigned** swap transaction for the user's own wallet to review and sign. The server never signs, holds keys, or broadcasts |
| `check_swap_status` | Read-only status of a broadcast swap or cross-chain bridge transfer (`PENDING`, `DONE`, `FAILED`, `NOT_FOUND`) from the public LI.FI status API. No API key |

Common arguments: `chain`, optional `toChain` (cross-chain destination; omit for same-chain), `from`, `to`, `amount` (or `amountRaw`), `feeBps`, `slippageBps`, `sender`, `recipient`, `router`, `includeOptIn`.

## Cross-chain swaps and bridges

Set `toChain` to a different chain to get a cross-chain bridge (+ swap) route. Cross-chain routes work between the EVM chains (Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche) and Solana.

- EVM to EVM quotes for USDC, USDT and ETH ask both **Across** and **LI.FI**, and the quote with the higher output is listed first. Use `router: across` or `router: lifi` to pick one. Across routes carry the fixed 0.25% SwapRoute fee, deliver to the sender's own wallet on the destination chain, and are offered only when `feeBps` is 25 and the recipient is omitted or equals the sender. Routes involving Solana use LI.FI.
- Every Across unsigned transaction is decoded by the same drain guard as the [cross-chain web page](https://botshelfvampire.com/cross-chain/) before it is returned. The guard pins the Across contract per chain, requires the depositor to be the sender, the input token and amount to equal the entered values, the destination chain and output token to be the selected ones, and the destination handler to pay the 0.25% fee to the EVM fee recipient and the rest to the sender. Across sometimes returns a route shape this guard does not decode (for example some cross-asset routes); such a route is refused, not returned. The token approval is built locally for exactly the entered amount; Across's unlimited approval is never returned.

- The output token `to` is resolved on `toChain` (for example `WETH` on Arbitrum is the Arbitrum WETH contract).
- The 0.25% distribution fee (`distributionFees`) is collected on the **source** chain and paid to the source-chain fee recipient: the EVM address for EVM sources, the Solana address for Solana sources.
- EVM to EVM: the destination receiver defaults to `sender`. EVM to Solana or Solana to EVM: `recipient` (an address on the destination chain) is required to build the unsigned transaction.
- The unsigned transaction is signed on the source chain. After broadcasting, call `check_swap_status` with the source transaction hash to follow delivery.
- If the keyless LI.FI `/quote` quota is exhausted (HTTP 429), SwapRoute falls back to the keyless `/advanced/routes` + `/advanced/stepTransaction` flow with the same `distributionFees`.

```bash
# Cross-chain quote: 100 USDC on Base -> WETH on Arbitrum
node src/cli.js quote --chain base --from USDC --to WETH --amount 100 --to-chain arbitrum
# Cross-chain unsigned transaction (EVM -> EVM, receiver defaults to sender)
node src/cli.js build-tx --chain base --from USDC --to USDC --amount 100 --to-chain arbitrum --sender 0xYourEvmAddress --json
# Cross-chain unsigned transaction (EVM -> Solana, recipient required)
node src/cli.js build-tx --chain base --from USDC --to SOL --amount 100 --to-chain solana --sender 0xYourEvmAddress --recipient YourSolanaAddress --json
# Track a broadcast transfer
node src/cli.js status --tx 0xSourceTxHash --from-chain base --to-chain arbitrum
```

MCP call for a cross-chain quote:

```json
{
  "name": "get_swap_quote",
  "arguments": { "chain": "base", "from": "USDC", "to": "WETH", "amount": "100", "toChain": "arbitrum" }
}
```

Try live quotes in the browser: [live quote widget](https://botshelfvampire.github.io/swaproute-mcp/#live-quote).

## Examples

- [`examples/claude-desktop.json`](examples/claude-desktop.json): Claude Desktop config
- [`examples/cursor-mcp.json`](examples/cursor-mcp.json): Cursor MCP config
- [`examples/openai-agents.mjs`](examples/openai-agents.mjs): OpenAI Agents SDK (JavaScript) with `MCPServerStdio`
- [`examples/vercel-ai-sdk.mjs`](examples/vercel-ai-sdk.mjs): Vercel AI SDK with `createMCPClient` from `@ai-sdk/mcp`

## Install from source

```bash
git clone https://github.com/BotShelfVampire/swaproute-mcp.git
cd swaproute-mcp
npm install
node src/cli.js chains
```

## Features

- Live best-quote comparison across verified aggregators
- Official integrator fee parameters embedded and checked against the live API response (`fee.verifiedInResponse`)
- Unsigned payloads: EVM transaction, Solana serialized transaction, TON internal message, Sui TransactionKind, CoW EIP-712 order
- MCP tools for agents, plus a CLI for humans and scripts

## Supported chains and routers

| Chain | Routers | Fee recipient network |
| --- | --- | --- |
| Ethereum, Base, Arbitrum | ParaSwap, KyberSwap, LI.FI, CoW Swap (opt-in) | EVM |
| Optimism, Polygon, BNB Chain, Avalanche | ParaSwap, KyberSwap, LI.FI | EVM |
| Solana | LI.FI (`distributionFees`), Jupiter (opt-in, quote only) | Solana |
| TON | STON.fi (DEX v1 pinned for direct referral payout) | TON |
| Sui | Cetus Aggregator V3 (overlay fee) | Sui |

### Fee routing notes (verified against live APIs and official docs)

- **ParaSwap / Velora**: `partnerAddress` + `partnerFeeBps`. No API key, no registration. Fee is paid on-chain to the partner address.
- **KyberSwap**: `feeAmount` + `isInBps` + `chargeFeeBy` + `feeReceiver`. `x-client-id` is a free-form client name, not a key.
- **LI.FI**: uses `distributionFees[0][receiver]` + `distributionFees[0][percentage]`, which works without an `integrator` string, API key or Partner Portal setup (the `integrator` + `fee` route would need Portal registration). Works on EVM and Solana. On Solana the quote lists "Rent Exemption Deposit" entries (`included: false`); whether receiver token-account rent is charged is not verified. Keyless access is rate limited.
- **CoW Swap** (opt-in): `appData.metadata.partnerFee`. Payouts are aggregated weekly in the native token, above a threshold and net of a CoW DAO revenue share, so it is not a same-transaction payout. The public API intermittently answers HTTP 429.
- **STON.fi** (TON): `referral_address` + `referral_fee_bps`. DEX v1 pays the referrer directly but fixes the referral at 0.1%. DEX v2 accrues referral fees in a Vault that the owner withdraws later.
- **Jupiter** (Solana, opt-in, quote only): `platformFeeBps` needs a `feeAccount` that is an initialized token account. The configured Solana recipient currently has no token accounts, so no platform fee is applied.
- **Cetus** (Sui): uses the Cetus Aggregator SDK with `overlayFeeRate` + `overlayFeeReceiver` on the V3 router (V4 does not support overlay fees). The overlay fee is taken from the output coin and sent directly to the receiver. The unsigned payload is a `TransactionKind` (gas is added by the user's wallet). Building resolves the sender's coins, so the sender must hold the input coin.

## CLI

```bash
node src/cli.js chains
node src/cli.js quote --chain ethereum --from USDC --to WETH --amount 1000 --sender 0xYourAddress
node src/cli.js quote --chain solana --from SOL --to USDC --amount 1 --json
node src/cli.js build-tx --chain ton --from TON --to USDT --amount 1 --sender UQYourTonAddress
node src/cli.js quote --chain sui --from SUI --to USDC --amount 1
node src/cli.js quote --chain base --from ETH --to USDC --amount 0.1 --fee-bps 30 --router kyberswap
node src/cli.js quote --chain arbitrum --from USDC --to WETH --amount 100 --to-chain base --json
node src/cli.js status --tx 0xSourceTxHash --from-chain arbitrum --to-chain base
```

## Tests

```bash
npm test
```

The suite includes unit tests, live read-only quote and unsigned-build checks against the public aggregator APIs, CLI checks, and an MCP stdio handshake test.

## Disclaimer

SwapRoute is software, not a broker or custodian. Quotes are estimates from third-party APIs and can change before execution. Review every unsigned payload before signing. Nothing here is financial advice.

## Funding metadata

`FUNDING.json` in the repository root follows the Drips `FUNDING.json` format and names the Ethereum address that can claim and manage this project on Drips:

```json
{
  "drips": {
    "ethereum": {
      "ownedBy": "0xa22BbF67c85264e2606E133315858f9567DEfF8D"
    }
  }
}
```

## Public Goods & Retroactive Funding Metrics

![npm downloads](https://img.shields.io/badge/npm%20downloads-not%20published-lightgrey) ![GitHub stars](https://img.shields.io/badge/GitHub%20stars-not%20published-lightgrey)

Planned non-PII usage metrics, counted in aggregate only (no wallet addresses, IP addresses or request contents):

| Metric | Description |
| --- | --- |
| Quotes served | Number of `get_swap_quote` calls |
| Unsigned swaps built | Number of `build_unsigned_swap_tx` calls |
| Quotes by chain / router | Aggregate distribution only |

No metrics are collected in this local build.

### Support

Optional donations to public receive-only addresses:

| Network | Address |
| --- | --- |
| EVM | `0xa22BbF67c85264e2606E133315858f9567DEfF8D` |
| Solana | `27f9r4obVczWnFMiUxq34jMN5eve5CuNTWYhY7EyCQsR` |
| Bitcoin | `bc1qundf3kjswctgmhz9k2tdggmu4xgx60hsjrxap4` |
| USDT (TRC-20) | `TQTtLjSknfuu9Esd2bzYTgXMkNJH8FKWdg` |
| TON | `UQBimKw2uQPOZYXFYHNL6pcT3NwtUiBKrsQCPayIhPoArNlV` |
| Sui | `0x711ec17bc04d82d6b9da72922647c71772973de42a84c9c89ebf6f08fa582557` |

Voluntary, unconditional donation to open-source public goods. Not an investment, loan, or purchase. No tokens, no equity, no returns, no refund, no guaranteed roadmap, and no ongoing maintenance or support obligation.

## Registry metadata

- Official MCP Registry name: `io.github.BotShelfVampire/swaproute-mcp` (`server.json`, `mcpName` in `package.json`)
- Smithery configuration: `smithery.yaml`
- Glama ownership claim: `glama.json`
- Directory listing checklist and copy-paste commands: [`docs/DISTRIBUTION_CHECKLIST.md`](docs/DISTRIBUTION_CHECKLIST.md)

## Glama listing

[![SwapRoute MCP on Glama](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp/badges/score.svg)](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp)

Browse the tools, check the quality score, and try the server online with MCP Inspector on the [Glama listing](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp).


Optional support: [donate](https://botshelfvampire.com/donate/) (receive-only addresses on 10 networks). To put the SwapRoute swap on a site, app or Telegram mini app, see the [embed guide](https://botshelfvampire.com/embed-guide/).

## License

MIT
