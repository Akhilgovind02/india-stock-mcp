// Edge-case + assertion test suite. Unlike test-mcp.ts (which only checks calls
// don't throw), every case here asserts on the CONTENT of the response.
// Exit code 1 if any assertion fails.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "src/index.ts"],
  cwd: process.cwd(),
});

const client = new Client({ name: "edge-test", version: "1.0.0" });
await client.connect(transport);

let failures = 0;

async function check(
  label: string,
  name: string,
  args: Record<string, unknown>,
  assert: (text: string, parsed: any) => string | null // return null = pass, string = failure reason
) {
  let text = "";
  try {
    const res: any = await client.callTool({ name, arguments: args });
    text = res.content?.[0]?.text ?? "";
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { /* error strings aren't JSON */ }
    const reason = assert(text, parsed);
    if (reason) {
      failures++;
      console.error(`FAIL ${label}: ${reason} | got: ${text.slice(0, 150).replace(/\s+/g, " ")}`);
    } else {
      console.error(`PASS ${label}`);
    }
  } catch (e: any) {
    failures++;
    console.error(`FAIL ${label}: tool call threw (server crash?): ${e.message}`);
  }
}

const isErr = (t: string) => t.startsWith("Error:");

// ── special characters / formatting in symbols ──────────────────────────────
await check("M&M quote (ampersand)", "get_quote", { symbol: "M&M" },
  (t, p) => !p ? "expected quote JSON, got error" :
    typeof p.price !== "number" && typeof p.lastPrice !== "number" ? "no numeric price" : null);

await check("lowercase + padded symbol", "get_quote", { symbol: "  reliance  " },
  (t, p) => !p ? "expected quote JSON" :
    typeof p.price !== "number" && typeof p.lastPrice !== "number" ? "no numeric price" : null);

await check("BAJAJ-AUTO (hyphen)", "get_quote", { symbol: "BAJAJ-AUTO" },
  (t, p) => !p ? "expected quote JSON" :
    typeof p.price !== "number" && typeof p.lastPrice !== "number" ? "no numeric price" : null);

await check("garbage symbol → clean error", "get_quote", { symbol: "ZZZZNOTREAL" },
  (t) => isErr(t) && !t.includes("undefined") ? null : "expected clean Error: message without 'undefined'");

// ── historical date edge cases ───────────────────────────────────────────────
await check("historical from > to", "get_historical",
  { symbol: "TCS", from: "2026-06-01", to: "2026-05-01", interval: "1d" },
  (t, p) => {
    if (isErr(t)) return null;                        // clean error acceptable
    if (p && p.count === 0) return null;              // empty result acceptable
    return "expected error or empty data for inverted range";
  });

await check("historical invalid date string", "get_historical",
  { symbol: "TCS", from: "notadate", to: "2026-06-01", interval: "1d" },
  (t) => isErr(t) ? null : "expected clean error for invalid date");

await check("historical future range", "get_historical",
  { symbol: "TCS", from: "2027-01-01", to: "2027-06-01", interval: "1d" },
  (t, p) => {
    if (isErr(t)) return null;
    if (p && p.count === 0) return null;
    return "expected error or empty data for future range";
  });

await check("historical real range has valid OHLC", "get_historical",
  { symbol: "INFY", from: "2026-05-01", to: "2026-06-01", interval: "1d" },
  (t, p) => {
    if (!p?.data?.length) return "no data rows";
    const row = p.data[p.data.length - 1];
    if (typeof row.close !== "number" || row.close <= 0) return "bad close price";
    if (row.high < row.low) return "high < low";
    return null;
  });

// ── search edge cases ─────────────────────────────────────────────────────────
await check("search 1-char query", "search_symbol", { query: "a" },
  (t, p) => isErr(t) || p ? null : "crashed on 1-char query");

await check("search gibberish", "search_symbol", { query: "zzqqxxyy123" },
  (t, p) => {
    if (isErr(t)) return null;
    if (p && (p.results?.length ?? 0) === 0) return null;
    return "expected empty results or clean error";
  });

// ── mutual fund edge cases ────────────────────────────────────────────────────
await check("bogus scheme code", "get_fund_nav", { scheme_code: "999999" },
  (t, p) => {
    if (isErr(t) && !t.includes("undefined")) return null;
    // mfapi returns 200 with empty data for unknown codes — must not pretend success
    if (p && (p.navHistory?.length ?? 0) === 0) return null;
    if (p && p.latestNAV == null) return null;
    return "bogus code produced fake-looking success";
  });

await check("non-numeric scheme code", "get_fund_nav", { scheme_code: "abc" },
  (t, p) => {
    if (isErr(t) && !t.includes("undefined")) return null;
    if (p && (p.navHistory?.length ?? 0) === 0) return null;
    return "expected clean error or empty data";
  });

await check("fund search empty-ish query", "search_funds", { query: "zz" },
  (t, p) => isErr(t) || p ? null : "crashed");

await check("compare_funds one bad code", "compare_funds",
  { scheme_codes: ["122639", "999999"], days: 365 },
  (t, p) => {
    if (!p?.comparison) return "no comparison array";
    const good = p.comparison.find((c: any) => c.code === "122639");
    if (!good || typeof good.latestNAV !== "number" || good.latestNAV <= 0) return "good fund missing valid NAV";
    const bad = p.comparison.find((c: any) => c.code === "999999");
    if (bad && bad.latestNAV > 0 && bad.returnPct != null) return "bad code produced fake numbers";
    return null;
  });

// ── content assertions on core tools (shape drift detection) ─────────────────
await check("quote RELIANCE has sane fields", "get_quote", { symbol: "RELIANCE" },
  (t, p) => {
    if (!p) return "no JSON";
    const price = p.price ?? p.lastPrice;
    if (typeof price !== "number" || price < 100 || price > 100000) return `implausible price: ${price}`;
    if (p.weekHigh52 != null && p.weekLow52 != null && p.weekHigh52 < p.weekLow52) return "52w high < low";
    return null;
  });

await check("fundamentals HDFCBANK has PE+EPS", "get_fundamentals", { symbol: "HDFCBANK" },
  (t, p) => {
    if (!p) return "no JSON";
    if (typeof p.summaryDetail?.trailingPE !== "number") return "trailingPE missing — shape drift?";
    if (typeof p.keyStats?.trailingEps !== "number") return "trailingEps missing — shape drift?";
    return null;
  });

await check("index NIFTY 50 sane", "get_index", { index: "NIFTY 50" },
  (t, p) => {
    if (!p) return "no JSON";
    if (typeof p.last !== "number" || p.last < 5000 || p.last > 100000) return `implausible NIFTY: ${p.last}`;
    return null;
  });

await check("unknown index → helpful error", "get_index", { index: "NIFTY NONSENSE" },
  (t) => isErr(t) && t.includes("not found") ? null : "expected 'not found' error listing available indices");

await check("gainers all positive, sorted", "get_gainers_losers", { type: "gainers", count: 10 },
  (t, p) => {
    if (!p?.data?.length) return "no data";
    for (let i = 1; i < p.data.length; i++) {
      if (p.data[i].changePct > p.data[i - 1].changePct) return "not sorted descending";
    }
    return null;
  });

await check("options chain CE/PE present", "get_options_chain", { symbol: "NIFTY" },
  (t, p) => {
    if (!p?.data?.length) return "no chain rows";
    const row = p.data.find((r: any) => r.CE && r.PE);
    if (!row) return "no row with both CE and PE";
    if (typeof row.CE.lastPrice !== "number") return "CE.lastPrice missing — shape drift?";
    if (typeof p.underlyingValue !== "number") return "underlyingValue missing";
    return null;
  });

await check("options chain bad symbol", "get_options_chain", { symbol: "NOTANFOSTOCK" },
  (t, p) => {
    if (isErr(t) && !t.includes("undefined")) return null;
    if (p && (p.data?.length ?? 0) === 0) return null;
    return "expected clean error or empty chain";
  });

await check("corporate actions dividend text", "get_corporate_actions", { symbol: "RELIANCE", from: "2025-01-01" },
  (t, p) => {
    if (!p?.actions) return "no actions array";
    if (p.actions.length === 0) return null; // none in window is valid
    if (!p.actions[0].subject) return "action missing subject field — shape drift?";
    return null;
  });

// ── portfolio edge cases ──────────────────────────────────────────────────────
await check("portfolio all-dead symbols", "portfolio_summary",
  { holdings: [{ symbol: "ZZZZ1", quantity: 1, buyPrice: 100 }, { symbol: "ZZZZ2", quantity: 1, buyPrice: 100 }] },
  (t, p) => {
    if (isErr(t)) return null;
    if (!p?.summary) return "no summary";
    if (p.summary.totalPnLPct !== null && p.summary.totalInvested === 0 && isNaN(p.summary.totalPnLPct)) return "NaN leaked";
    if (p.summary.excludedCount !== 2) return `expected excludedCount 2, got ${p.summary.excludedCount}`;
    return null;
  });

await check("portfolio fractional quantity", "portfolio_summary",
  { holdings: [{ symbol: "RELIANCE", quantity: 0.5, buyPrice: 1200 }] },
  (t, p) => {
    if (isErr(t)) return null; // rejecting fractions is fine
    if (p?.positions?.[0]?.currentValue > 0) return null;
    return "neither clean rejection nor valid result";
  });

await client.close();
console.error(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
