import * as yahoo from "../src/clients/yahoo.js";
import * as nse from "../src/clients/nse.js";
import * as mfapi from "../src/clients/mfapi.js";

async function run(name: string, fn: () => Promise<unknown>) {
  try {
    const r: any = await fn();
    console.error(`PASS ${name}:`, JSON.stringify(r).slice(0, 300));
  } catch (e: any) {
    console.error(`FAIL ${name}:`, e.message);
  }
}

await run("yahoo.getQuote(RELIANCE)", () => yahoo.getQuote("RELIANCE"));
await run("yahoo.getHistorical(TCS)", () => yahoo.getHistorical("TCS", "2026-05-01", "2026-06-01"));
await run("yahoo.searchSymbols(hdfc bank)", () => yahoo.searchSymbols("hdfc bank"));
await run("nse.getNSEQuote(RELIANCE)", () => nse.getNSEQuote("RELIANCE"));
await run("nse.lookupSymbol(reliance)", () => nse.lookupSymbol("reliance"));
await run("mfapi.searchFunds(hdfc top)", () => mfapi.searchFunds("hdfc top"));
await run("mfapi.getFundHistory(119551)", () => mfapi.getFundHistory(119551));

process.exit(0);
