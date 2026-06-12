import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "src/index.ts"],
  cwd: process.cwd(),
});

const client = new Client({ name: "test-client", version: "1.0.0" });
await client.connect(transport);

async function call(name: string, args: Record<string, unknown>) {
  const res: any = await client.callTool({ name, arguments: args });
  console.error(`${name}:`, (res.content?.[0]?.text ?? "").slice(0, 300).replace(/\s+/g, " "));
}

await call("get_quote", { symbol: "TATAMOTORS" });   // dead symbol → clean error expected
await call("get_quote", { symbol: "TMCV" });          // demerged entity → quote expected
await call("get_gainers_losers", { type: "gainers", count: 5 });
await call("portfolio_summary", { holdings: [
  { symbol: "TATAMOTORS", quantity: 10, buyPrice: 900 },  // dead → per-position error, not tool crash
  { symbol: "RELIANCE", quantity: 10, buyPrice: 1200 },
] });

await client.close();
process.exit(0);
