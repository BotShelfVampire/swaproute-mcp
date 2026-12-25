# SwapRoute MCP — Non-custodial swap and native USDC bridge quotes, unsigned transactions

**Swap or bridge in the browser:** [SwapRoute](https://botshelfvampire.com/swaproute/) is fully non-custodial and needs no account and no KYC. Private keys stay in your wallet, and you sign the unsigned transaction yourself. The fee is a flat, disclosed 0.25%. Before you sign, the page shows the current market rate and the execution rate. Self-custody: you use it at your own risk, and there is no custody and no loss coverage.

Routes verified live in Stage 2 on [SwapRoute](https://botshelfvampire.com/swaproute/):

- **Ethereum USDC ↔ WETH** on [SwapRoute](https://botshelfvampire.com/swaproute/)
- **Native USDC bridge, 20 directions** among **Ethereum, Base, Arbitrum, Optimism and Polygon**
- **Sui SUI → native USDC** on [SwapRoute](https://botshelfvampire.com/swaproute/)
- **Solana** swaps on [Solana swaps](https://botshelfvampire.com/solana/) (Jupiter): SOL and USDC, USDT, JitoSOL, JUP, BONK, WIF, PYTH, RAY, JTO or cbBTC
- **TRON** swaps on [TRON swaps](https://botshelfvampire.com/tron/) (SunSwap V2): TRX ↔ USDT (TRC-20)
- **TON** swaps on [TON swaps](https://botshelfvampire.com/ton/) (STON.fi): TON to USDT, UTYA, CATS, REDO or CHERRY
- **Cosmos Hub** swaps on [Cosmos Hub swaps](https://botshelfvampire.com/cosmos/) (Skip Go): ATOM and USDC, USDT, OSMO, TIA, INJ, STARS, dATOM or SCRT

Aptos swaps remain paused while under review. Aptos Pay is live as a payment network on SwapRoute Pay.

Agent and developer overview: [SwapRoute for AI agents](https://botshelfvampire.com/agents/).

Bridge deep links open SwapRoute with the route, chains and amount already filled in. Nothing is quoted or signed automatically. Example, Base to Arbitrum, 10000 USDC:

<https://botshelfvampire.com/swaproute/?route=bridge&from=base&to=arbitrum&amount=10000>

More presets: [Ethereum to Base](https://botshelfvampire.com/swaproute/?route=bridge&from=ethereum&to=base&amount=100), [Arbitrum to Optimism](https://botshelfvampire.com/swaproute/?route=bridge&from=arbitrum&to=optimism&amount=100), [Base to Polygon](https://botshelfvampire.com/swaproute/?route=bridge&from=base&to=polygon&amount=100), [Ethereum USDC to WETH](https://botshelfvampire.com/swaproute/?route=evm&from=USDC&to=WETH&amount=100), [Sui SUI to USDC](https://botshelfvampire.com/swaproute/?route=sui&amount=1).

**Get paid in crypto:** [SwapRoute Pay](https://botshelfvampire.com/swaproute-pay/?lang=en) creates a payment link and QR code. The payer pays from their own wallet and the crypto goes straight to your wallet. Payment networks: Base, Arbitrum, Polygon, Optimism, Ethereum, BNB Chain, Avalanche, Solana, TRON, TON, Bitcoin, Sui, Cosmos Hub, Aptos and Litecoin. Non-custodial, no sign-up, no KYC, 0.25% fee paid by the payer.

## About this MCP server and CLI

**SwapRoute MCP** is a **non-custodial MCP server and CLI** for AI agents and developers. It gets swap and bridge quotes from public DEX aggregator APIs and returns an **unsigned transaction** that the user's own wallet reviews, signs and broadcasts. No private keys, no seed phrases, no custody: the server never signs or sends anything. A quote from this server is not a statement that the same route can be signed on the SwapRoute browser page; the browser pages offer the Stage 2 routes listed above. Aptos swaps remain paused.

Works with Claude Desktop, Claude Code, Cursor, Codex and any MCP client that supports stdio servers.

- **Non-custodial by design**: quotes and unsigned payloads only
- **Transparent fee**: default **25 bps = 0.25%**, embedded in the quote and checked against the live API response
- **One MCP server, one CLI**, installable with npx straight from GitHub

SwapRoute is an independent open-source project and is not affiliated with or endorsed by LI.FI, Across or any other aggregator.

## Fees by route (measured 2026-12-23)

SwapRoute's own fee is **0.25%** (25 bps). The total platform fee depends on the router:

| Route | SwapRoute fee | Other platform fee | Total platform fee |
| --- | --- | --- | --- |
| Same-chain quote via KyberSwap or ParaSwap (`--router kyberswap` / `--router paraswap`) | 0.25% | none found | **0.25%**, plus DEX pool fees and price impact inside the rate, plus gas |
| Same-chain quote via LI.FI | 0.25% | LI.FI fixed fee 0.25% | **0.50%**, plus pool fees, price impact and gas |
| Cross-chain quote via LI.FI (`router: lifi`) | 0.25% | LI.FI fixed fee 0.25% | **0.50%**, plus bridge costs, price impact and gas |
| Cross-chain quote via Across (`router: across`, EVM to EVM) | 0.25% | Across bridge fee | **about 0.26%** total for USDC to USDC in samples, plus gas |

Network and protocol fees are separate from the disclosed 0.25% SwapRoute fee. Full breakdown: [SwapRoute fees](https://botshelfvampire.com/fees/), machine-readable [fees.json](https://botshelfvampire.com/fees.json).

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
| `list_supported_chains` | Chains and routers the quote server knows, fee settings, fee recipients, and KYC / API key / recipient setup requirements |
| `get_swap_quote` | Live same-chain and cross-chain swap quotes via LI.FI and other DEX aggregators, integrator fee embedded and disclosed, best quote first. Read-only |
| `build_unsigned_swap_tx` | Builds an **unsigned** swap transaction for the user's own wallet to review and sign. The server never signs, holds keys, or broadcasts |
| `check_swap_status` | Read-only status of a broadcast swap or cross-chain bridge transfer (`PENDING`, `DONE`, `FAILED`, `NOT_FOUND`) from the public LI.FI status API. No API key |

Common arguments: `chain`, optional `toChain` (cross-chain destination; omit for same-chain), `from`, `to`, `amount` (or `amountRaw`), `feeBps`, `slippageBps`, `sender`, `recipient`, `router`, `includeOptIn`.

## Native USDC bridge

The browser bridge moves native USDC directly between Ethereum, Base, Arbitrum, Optimism and Polygon, in all 20 directions. Open a preset with a deep link, for example:

```text
https://botshelfvampire.com/swaproute/?route=bridge&from=base&to=arbitrum&amount=10000
https://botshelfvampire.com/swaproute/?route=bridge&from=ethereum&to=arbitrum&amount=1000
https://botshelfvampire.com/swaproute/?route=bridge&from=arbitrum&to=optimism&amount=100
```

The page fills in the source chain, destination chain and amount. You still review the quote and sign in your own wallet. The bridge needs a wallet that can sign an atomic batch. A source deposit does not by itself prove destination settlement.

CLI quote for the same-chain Ethereum pair:

```bash
npx -p github:BotShelfVampire/swaproute-mcp swaproute quote --chain ethereum --from USDC --to WETH --amount 1000 --json
```

MCP call for a USDC bridge quote:

```json
{
  "name": "get_swap_quote",
  "arguments": { "chain": "base", "from": "USDC", "to": "USDC", "amount": "100", "toChain": "arbitrum" }
}
```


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

- Live quote comparison across public aggregators
- Fee parameters embedded and checked against the live API response (`fee.verifiedInResponse`)
- Unsigned payloads only; the user's own wallet signs
- MCP tools for agents, plus a CLI for humans and scripts

## Stage 2 routes on the SwapRoute pages

| Route | Page | Browser signing |
| --- | --- | --- |
| USDC ↔ WETH | [SwapRoute](https://botshelfvampire.com/swaproute/), Ethereum | Verified live |
| Native USDC bridge | [SwapRoute](https://botshelfvampire.com/swaproute/), Ethereum, Base, Arbitrum, Optimism, Polygon (20 directions) | Verified live |
| SUI → native USDC | [SwapRoute](https://botshelfvampire.com/swaproute/), Sui | Verified live |
| SOL swaps | [Solana](https://botshelfvampire.com/solana/) | Verified live |
| TRX ↔ USDT | [TRON](https://botshelfvampire.com/tron/) | Verified live |
| TON swaps | [TON](https://botshelfvampire.com/ton/) | Verified live |
| ATOM swaps | [Cosmos Hub](https://botshelfvampire.com/cosmos/) | Verified live |
| Aptos swaps | Aptos | Paused while under review |

SwapRoute Pay payment links: [SwapRoute Pay](https://botshelfvampire.com/swaproute-pay/?lang=en), 15 networks including TRON Pay, TON Pay and Aptos Pay.

## CLI

```bash
node src/cli.js chains
node src/cli.js quote --chain ethereum --from USDC --to WETH --amount 1000 --sender 0xYourAddress
node src/cli.js quote --chain sui --from SUI --to USDC --amount 1
node src/cli.js quote --chain base --from USDC --to USDC --amount 100 --to-chain arbitrum --json
node src/cli.js status --tx 0xSourceTxHash --from-chain base --to-chain arbitrum
```

## Tests

```bash
npm test
```

The suite includes unit tests, live read-only quote and unsigned-build checks against the public aggregator APIs, CLI checks, and an MCP stdio handshake test.

## Disclaimer

SwapRoute is software, not a broker or custodian. It is fully non-custodial: private keys stay in your wallet, and transactions are returned unsigned. Self-custody, use at your own risk: there is no custody and no loss coverage. Quotes are estimates from third-party APIs and can change before execution. Review every unsigned payload before signing. Nothing here is financial advice.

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
