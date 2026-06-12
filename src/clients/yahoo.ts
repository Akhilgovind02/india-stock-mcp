import YahooFinance from "yahoo-finance2";

// v3: default export is a class; options go to the constructor
// (setGlobalConfig from v2 no longer exists)
const yf = new YahooFinance({
  validation: { logErrors: false },
  suppressNotices: ["yahooSurvey", "ripHistorical"],
});

export async function getQuote(symbol: string) {
  const sym = formatNSESymbol(symbol);
  return await yf.quote(sym);
}

export async function getHistorical(
  symbol: string,
  from: string,
  to: string,
  interval: "1d" | "1wk" | "1mo" = "1d"
) {
  const sym = formatNSESymbol(symbol);
  return await yf.historical(sym, {
    period1: from,
    period2: to,
    interval,
  });
}

export async function getQuotes(symbols: string[]) {
  return await yf.quote(symbols.map(formatNSESymbol));
}

export async function getFundamentals(symbol: string) {
  const sym = formatNSESymbol(symbol);
  return await yf.quoteSummary(sym, {
    modules: ["financialData", "defaultKeyStatistics", "summaryDetail"],
  });
}

export async function searchSymbols(query: string) {
  const results = await yf.search(query, { newsCount: 0 });
  return (results.quotes as any[]).filter(
    (q) => q.exchange === "NSI" || q.exchange === "BSE"
  );
}

// Append .NS for NSE if no exchange suffix present
function formatNSESymbol(symbol: string): string {
  const s = symbol.toUpperCase().trim();
  if (s.startsWith("^")) return s;           // index like ^NSEI
  if (s.includes(".")) return s;             // already has suffix
  return `${s}.NS`;                          // default to NSE
}
