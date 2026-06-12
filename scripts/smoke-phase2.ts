import { getNSE } from "../src/clients/nse.js";
import YahooFinance from "yahoo-finance2";

const yf = new YahooFinance({
  validation: { logErrors: false },
  suppressNotices: ["yahooSurvey", "ripHistorical"],
});
const nse = getNSE();

async function run(name: string, fn: () => Promise<unknown> | unknown) {
  try {
    const r: any = await fn();
    console.error(`PASS ${name}:`, JSON.stringify(r)?.slice(0, 400));
  } catch (e: any) {
    console.error(`FAIL ${name}:`, e.message);
  }
}

await run("nse.status()", () => nse.status());
await run("nse.listIndices()", async () => {
  const r: any = await nse.listIndices();
  return { keys: Object.keys(r ?? {}), sample: r?.data?.[0] };
});
let marketData: any;
await run("nse.listEquityStocksByIndex(NIFTY 50)", async () => {
  marketData = await nse.listEquityStocksByIndex("NIFTY 50");
  return { keys: Object.keys(marketData ?? {}), count: marketData?.data?.length, sample: marketData?.data?.[1] };
});
await run("nse.gainers(data)", () => nse.gainers(marketData, 3));
await run("nse.losers(data)", () => nse.losers(marketData, 3));
await run("yahoo.quoteSummary(HDFCBANK.NS)", async () => {
  const s: any = await yf.quoteSummary("HDFCBANK.NS", {
    modules: ["financialData", "defaultKeyStatistics", "summaryDetail"],
  });
  return {
    pe: s?.summaryDetail?.trailingPE,
    roe: s?.financialData?.returnOnEquity,
    eps: s?.defaultKeyStatistics?.trailingEps,
  };
});

nse.exit();
process.exit(0);
