// Verify the PUBLISHED npm package works via npx (what end users run)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["-y", "india-stock-mcp@latest"],
});

const client = new Client({ name: "npx-test", version: "1.0.0" });
await client.connect(transport);

const tools = await client.listTools();
console.error(`TOOLS (${tools.tools.length}):`, tools.tools.map((t) => t.name).join(", "));

const res: any = await client.callTool({ name: "get_quote", arguments: { symbol: "INFY" } });
console.error("get_quote INFY:", (res.content?.[0]?.text ?? "").slice(0, 200));

await client.close();
process.exit(0);
