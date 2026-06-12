import YahooFinance from "yahoo-finance2";

const yf = new YahooFinance({
  validation: { logErrors: false },
  suppressNotices: ["yahooSurvey", "ripHistorical"],
});

for (const scrId of ["day_gainers", "day_losers"] as const) {
  try {
    const r: any = await yf.screener(
      { scrIds: scrId, count: 5, region: "IN", lang: "en-IN" } as any,
      { validateResult: false }
    );
    const rows = r?.quotes?.map((q: any) => `${q.symbol} ${q.regularMarketChangePercent?.toFixed(2)}%`);
    console.error(`PASS ${scrId}:`, JSON.stringify(rows));
  } catch (e: any) {
    console.error(`FAIL ${scrId}:`, e.message?.slice(0, 300));
  }
}
process.exit(0);
