import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "src/index.ts"],
  cwd: process.cwd(),
});

const client = new Client({ name: "test-client", version: "1.0.0" });
await client.connect(transport);

const tools = await client.listTools();
console.error("TOOLS:", tools.tools.map((t) => t.name).join(", "));

async function call(name: string, args: Record<string, unknown>) {
  try {
    const res: any = await client.callTool({ name, arguments: args });
    const text = res.content?.[0]?.text ?? "";
    const status = text.startsWith("Error:") ? "ERR " : "PASS";
    console.error(`${status} ${name}:`, text.slice(0, 250).replace(/\s+/g, " "));
  } catch (e: any) {
    console.error(`FAIL ${name}:`, e.message);
  }
}

await call("get_quote", { symbol: "RELIANCE" });
await call("get_quote", { symbol: "^NSEI" });
await call("get_historical", { symbol: "TCS", from: "2026-05-01", to: "2026-06-01", interval: "1d" });
await call("search_symbol", { query: "tata consultancy" });
await call("search_funds", { query: "parag parikh flexi" });
await call("get_fund_nav", { scheme_code: "122639", limit: 5 });
await call("get_fundamentals", { symbol: "HDFCBANK" });
await call("compare_stocks", { symbols: ["HDFCBANK", "ICICIBANK", "SBIN"] });
await call("get_index", { index: "NIFTY BANK" });
await call("get_index", { index: "SENSEX" });
await call("get_market_status", {});
await call("get_gainers_losers", { type: "gainers", count: 5 });
await call("get_gainers_losers", { type: "losers", count: 5 });
await call("get_corporate_actions", { symbol: "RELIANCE", from: "2025-01-01" });
await call("get_corporate_actions", {});
await call("get_options_chain", { symbol: "NIFTY" });
await call("get_options_chain", { symbol: "RELIANCE" });
await call("get_ipo_list", { type: "current" });
await call("get_ipo_list", { type: "past" });
await call("get_fund_details", { scheme_code: "122639" });
await call("compare_funds", { scheme_codes: ["122639", "120828"], days: 365 });
await call("portfolio_summary", { holdings: [
  { symbol: "RELIANCE", quantity: 10, buyPrice: 1200 },
  { symbol: "TCS", quantity: 5, buyPrice: 3000 },
  { symbol: "HDFCBANK", quantity: 20, buyPrice: 700 },
] });

await client.close();
process.exit(0);
