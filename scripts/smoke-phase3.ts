import { getNSE } from "../src/clients/nse.js";

const nse = getNSE();

async function run(name: string, fn: () => Promise<unknown> | unknown) {
  try {
    const r: any = await fn();
    console.error(`PASS ${name}:`, JSON.stringify(r)?.slice(0, 350));
  } catch (e: any) {
    console.error(`FAIL ${name}:`, e.message?.slice(0, 200));
  }
}

await run("nse.actions(RELIANCE)", () =>
  nse.actions({ segment: "equities", symbol: "RELIANCE", from_date: new Date("2025-01-01"), to_date: new Date("2026-06-12") })
);
await run("nse.actions() no params", async () => {
  const r: any = await nse.actions();
  return { count: r?.length, sample: r?.[0] };
});
await run("nse.listCurrentIPO()", async () => {
  const r: any = await nse.listCurrentIPO();
  return { count: r?.length ?? Object.keys(r ?? {}).length, sample: Array.isArray(r) ? r[0] : r };
});
await run("nse.listUpcomingIPO()", async () => {
  const r: any = await nse.listUpcomingIPO();
  return { count: r?.length ?? Object.keys(r ?? {}).length, sample: Array.isArray(r) ? r[0] : r };
});
await run("nse.listPastIPO()", async () => {
  const r: any = await nse.listPastIPO(new Date("2026-04-01"), new Date("2026-06-12"));
  return { count: r?.length ?? Object.keys(r ?? {}).length, sample: Array.isArray(r) ? r[0] : r };
});
await run("nse.getExpiryDatesV3(NIFTY)", () => nse.getExpiryDatesV3("NIFTY"));
await run("nse.optionChainV3(NIFTY)", async () => {
  const r: any = await nse.optionChainV3({ symbol: "NIFTY", type: "Indices" });
  return { keys: Object.keys(r ?? {}), count: r?.records?.data?.length ?? r?.data?.length };
});
await run("nse.filteredOptionChainV3(NIFTY)", async () => {
  const r: any = await nse.filteredOptionChainV3("NIFTY");
  return { keys: Object.keys(r ?? {}), sample: JSON.stringify(r)?.slice(0, 150) };
});

// mfdata.in
for (const url of [
  "https://mfdata.in/api/v1/schemes/122639",
  "https://mfdata.in/api/v1/schemes/search?q=parag",
]) {
  await run(`mfdata ${url.slice(26)}`, async () => {
    const res = await fetch(url, {
      headers: { "User-Agent": "india-stock-mcp/1.0.0" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  });
}

nse.exit();
process.exit(0);
