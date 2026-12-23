// SwapRoute MCP with the Vercel AI SDK MCP client.
// Install: npm install ai @ai-sdk/mcp @ai-sdk/openai
// Run:     OPENAI_API_KEY=... node examples/vercel-ai-sdk.mjs
import { generateText } from "ai";
import { createMCPClient } from "@ai-sdk/mcp";
import { StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { openai } from "@ai-sdk/openai";

const client = await createMCPClient({
  transport: new StdioMCPTransport({
    command: "npx",
    args: ["-y", "-p", "github:BotShelfVampire/swaproute-mcp", "swaproute-mcp"],
  }),
});

try {
  const tools = await client.tools();
  console.log("SwapRoute tools:", Object.keys(tools));
  const { text } = await generateText({
    model: openai("gpt-4.1-mini"),
    tools,
    prompt:
      "Use get_swap_quote to quote 100 USDC on Base to USDC on Arbitrum (toChain arbitrum). " +
      "Report amountOut, the bridge tool and the fee recipient. Do not build or sign anything.",
  });
  console.log(text);
} finally {
  await client.close();
}
