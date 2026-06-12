import { NSE } from "nse-bse-api";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let nseInstance: NSE | null = null;

// Lazy init with session reuse; NSE requires a download/cookie folder
export function getNSE(): NSE {
  if (!nseInstance) {
    const dir = join(tmpdir(), "india-stock-mcp");
    mkdirSync(dir, { recursive: true });
    nseInstance = new NSE(dir);
    process.on("SIGINT",  () => { nseInstance?.exit(); process.exit(0); });
    process.on("SIGTERM", () => { nseInstance?.exit(); process.exit(0); });
  }
  return nseInstance;
}

// Raw NSE quote payload: { info: {...}, priceInfo: {...}, ... }
export async function getNSEQuote(symbol: string) {
  return await getNSE().quote({ symbol: symbol.toUpperCase().trim() });
}

export async function lookupSymbol(query: string) {
  return await getNSE().lookup(query.toLowerCase());
}

// Array of market segments: { market, marketStatus, tradeDate, index, last, ... }
export async function getMarketStatus() {
  return await getNSE().status();
}

// All NSE indices with last/variation/pe/pb/yearHigh etc.
export async function listIndices() {
  return await getNSE().listIndices();
}

// Dividends, splits, bonuses. Symbol optional — without it returns recent market-wide actions
export async function getCorporateActions(symbol?: string, from?: Date, to?: Date) {
  const params: any = {};
  if (symbol) params.symbol = symbol.toUpperCase().trim();
  if (from) params.from_date = from;
  if (to) params.to_date = to;
  params.segment = "equities";
  return await getNSE().actions(params);
}

export async function getIPOs(type: "current" | "upcoming" | "past") {
  const nse = getNSE();
  if (type === "current") return await nse.listCurrentIPO();
  if (type === "upcoming") return await nse.listUpcomingIPO();
  // past: default to last 3 months
  const to = new Date();
  const from = new Date(to.getTime() - 90 * 24 * 60 * 60 * 1000);
  return await nse.listPastIPO(from, to);
}

export async function getExpiryDates(symbol: string) {
  return await getNSE().getExpiryDatesV3(symbol.toUpperCase().trim());
}

// Compact chain around ATM: { symbol, underlyingValue, atmStrike, strikeRange, totalStrikes, data[] }
export async function getOptionsChain(symbol: string, expiry?: string, strikeRange?: number) {
  return await getNSE().filteredOptionChainV3(symbol.toUpperCase().trim(), expiry, strikeRange);
}
