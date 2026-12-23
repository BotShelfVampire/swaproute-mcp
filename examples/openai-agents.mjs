// SwapRoute MCP with the OpenAI Agents SDK (JavaScript).
// Install: npm install @openai/agents zod
// Run:     OPENAI_API_KEY=... node examples/openai-agents.mjs
import { Agent, MCPServerStdio, run } from "@openai/agents";

const swaproute = new MCPServerStdio({
  name: "swaproute",
  command: "npx",
  args: ["-y", "-p", "github:BotShelfVampire/swaproute-mcp", "swaproute-mcp"],
});

await swaproute.connect();
try {
  const agent = new Agent({
    name: "Swap assistant",
    instructions:
      "Use the SwapRoute tools for quotes. For cross-chain swaps pass toChain. " +
      "Never ask for private keys; build_unsigned_swap_tx only returns an unsigned payload for the user's own wallet.",
    mcpServers: [swaproute],
  });
  const result = await run(
    agent,
    "Quote 100 USDC on Base to WETH on Arbitrum (cross-chain), then show the integrator fee recipient and amount out.",
  );
  console.log(result.finalOutput);
} finally {
  await swaproute.close();
}
