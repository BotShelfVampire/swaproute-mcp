# SwapRoute MCP

Non-custodial multi-chain swap quotes and unsigned swap payloads for AI agents, exposed as an [MCP](https://modelcontextprotocol.io) server and a CLI. Supports 10 chains: Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche, Solana, TON and Sui.

SwapRoute asks public DEX aggregator APIs for live quotes, embeds the aggregator's official integrator/partner fee (default **25 bps = 0.25%**, configurable from 10 to 50 bps), and returns an **unsigned** transaction or order. The caller's own wallet signs and broadcasts. SwapRoute never holds keys or funds.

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
| `list_supported_chains` | Chains, routers, fee settings, fee recipients, and KYC / API key / recipient setup requirements |
| `get_swap_quote` | Live quotes with the integrator fee embedded, best quote first |
| `build_unsigned_swap_tx` | Unsigned swap payload for the user's own wallet to sign |

Common arguments: `chain`, `from`, `to`, `amount` (or `amountRaw`), `feeBps`, `slippageBps`, `sender`, `recipient`, `router`, `includeOptIn`.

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

## License

MIT
