# SwapRoute MCP — distribution & registry checklist

Local preparation only. Nothing in this file has been executed. Every step below publishes or changes something outside this machine, so run it only after the required approval.

Current state (2026-12-23):

- GitHub repo `BotShelfVampire/swaproute-mcp` is public (repo id `1508147928`); GitHub Pages: https://botshelfvampire.github.io/swaproute-mcp/
- npm: `swaproute-mcp` is **not published** (registry.npmjs.org returns 404) and npm is not logged in on this machine.
- Official MCP Registry name reserved by metadata: `io.github.BotShelfVampire/swaproute-mcp`

## 0. Push the metadata commit

```bash
cd /workspace/swap_mcp
git log --oneline -3          # confirm the registry-metadata commit is on top of 3fe7153
git push origin main
```

## 1. GitHub description, homepage and topics

```bash
gh repo edit BotShelfVampire/swaproute-mcp \
  --description "Non-custodial LI.FI cross-chain swap MCP server and CLI: quotes and unsigned transactions, no private keys (EVM, Solana, TON, Sui)" \
  --homepage "https://botshelfvampire.github.io/swaproute-mcp/" \
  --add-topic mcp --add-topic mcp-server --add-topic model-context-protocol \
  --add-topic lifi --add-topic swap --add-topic cross-chain --add-topic bridge \
  --add-topic defi --add-topic non-custodial --add-topic unsigned-transaction \
  --add-topic solana --add-topic base --add-topic ethereum --add-topic ton --add-topic sui \
  --add-topic claude --add-topic cursor --add-topic ai-agents
```

## 2. npm publish (prerequisite for the official MCP Registry npm entry)

The official registry verifies npm ownership by reading `mcpName` from the published `package.json`, and it checks that the package version exists. `server.json` references npm `swaproute-mcp@0.1.0`, so npm must be published first.

```bash
npm login                      # needs an npm account; not done yet
npm view swaproute-mcp name    # expect 404 (name still free) before publishing
npm publish --access public
npm view swaproute-mcp mcpName # expect io.github.BotShelfVampire/swaproute-mcp
```

After npm publish, the client config can be shortened to:

```json
{
  "mcpServers": {
    "swaproute": { "command": "npx", "args": ["-y", "swaproute-mcp", "swaproute-mcp"] }
  }
}
```

(`npx swaproute-mcp` runs the `swaproute-mcp` bin because it matches the package name. Verify once after publishing.)

## 3. Official MCP Registry (mcp-publisher)

```bash
# install (Linux amd64); see https://github.com/modelcontextprotocol/registry/releases for other platforms
curl -L "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_linux_amd64.tar.gz" | tar xz mcp-publisher
sudo mv mcp-publisher /usr/local/bin/ 2>/dev/null || mv mcp-publisher ~/.local/bin/

cd /workspace/swap_mcp
mcp-publisher login github     # device-code login as the BotShelfVampire account; grants the io.github.BotShelfVampire/* namespace
mcp-publisher publish          # reads ./server.json

# verify
curl "https://registry.modelcontextprotocol.io/v0/servers?search=swaproute"
curl "https://registry.modelcontextprotocol.io/v0/servers?search=lifi"
```

Checks the registry performs: name starts with `io.github.BotShelfVampire/`, `description` <= 100 chars, npm package exists with matching `mcpName` and version.

If npm cannot be published, do **not** publish `server.json` with the npm package as is; the registry will reject it. A fallback is an MCPB bundle on a GitHub release (`registryType: "mcpb"` with `fileSha256`), which needs a release to be created first.

## 4. Glama

1. Sign in at https://glama.ai/mcp/servers and add / claim `https://github.com/BotShelfVampire/swaproute-mcp` (https://glama.ai/mcp/servers/new).
2. `glama.json` in the repo root lists `BotShelfVampire` as maintainer, which is what Glama uses for the ownership claim. If the claim does not pick it up, run the Claim flow again after the push.
3. After the listing exists, add a Glama backlink to `README.md` (required before an awesome-mcp-servers PR):

```markdown
## Glama listing

[![SwapRoute MCP on Glama](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp/badges/score.svg)](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp)

Browse the tools, check the quality score, and try the server online with MCP Inspector on the [Glama listing](https://glama.ai/mcp/servers/BotShelfVampire/swaproute-mcp).
```

(Badge URL pattern follows Glama's usual format; confirm it resolves once the listing exists.)

## 5. punkpeye/awesome-mcp-servers PR

Requires: public GitHub repo (done), Glama backlink in README (step 4), alphabetical placement inside the category, one server per line. Suggested category: the list's finance / crypto section (check the current headings).

One-line entry:

```markdown
- [BotShelfVampire/swaproute-mcp](https://github.com/BotShelfVampire/swaproute-mcp) 📇 🏠 - Non-custodial LI.FI cross-chain swap MCP server and CLI: live quotes and unsigned transactions, no private keys (EVM, Solana, TON, Sui).
```

(Legend emoji such as 📇 🏠 🍎 🪟 🐧 follow that list's own convention; match neighbouring entries.)

PR description note: "Adds Glama backlink in README: <Glama listing URL>".

## 6. mcp.so, Smithery, PulseMCP

- **mcp.so**: submission (https://mcp.so/submit) is paid (Standard $69 / Launch Boost $99 per the 2026-12-23 survey). Skip unless approved.
- **Smithery**: stopped hosting, proxy and accounts on 2026-10-31 and remains a public directory; no submission flow was found. `smithery.yaml` is included for compatibility only. Low priority.
- **PulseMCP**: submission requirements could not be checked (HTTP 403 during the survey).

## Name check

All public metadata uses `BotShelfVampire` / `SwapRoute Contributors` only. Before any push, confirm:

```bash
node --test --test-name-pattern='branding' test/e2e.test.js   # checks all tracked files for owner handles / old account name / social links
```
