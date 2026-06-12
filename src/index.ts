#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import * as yahoo from "./clients/yahoo.js";
import * as nse from "./clients/nse.js";
import * as mfapi from "./clients/mfapi.js";

const server = new McpServer({
  name: "india-stock-mcp",
  version: "1.0.0",
});

function ok(data: unknown) {
  // compact JSON — pretty-printing inflates client token usage 20-40% on large payloads
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}
function err(message: string) {
  return { content: [{ type: "text" as const, text: `Error: ${message}` }] };
}

// A stray rejection outside a tool handler (e.g. library-internal timer) must not
// kill the stdio transport — log to stderr and keep serving
process.on("unhandledRejection", (e) => console.error("unhandledRejection:", e));
process.on("uncaughtException", (e) => console.error("uncaughtException:", e));

// NSE's quote-equity endpoint currently 403s for everyone; after the first 403
// skip the doomed NSE attempt for the rest of the session (saves a roundtrip per quote)
let nseQuoteUnavailable = false;

// ─── TOOL 1: get_quote ────────────────────────────────────────────────────────
server.tool(
  "get_quote",
  "Get live price, volume, 52-week range, and basic stats for an NSE/BSE stock. " +
  "Examples: RELIANCE, TCS, HDFCBANK, NIFTY 50 (index), ^NSEI (Nifty index code).",
  {
    symbol: z.string().describe(
      "NSE stock symbol (e.g. RELIANCE, TCS, HDFCBANK) or index name (NIFTY 50, NIFTY BANK). " +
      "Do NOT append .NS — it is added automatically."
    ),
  },
  async ({ symbol }) => {
    try {
      // Try NSE direct first for live data, fall back to Yahoo
      if (!nseQuoteUnavailable && !symbol.startsWith("^") && !symbol.includes(" ")) {
        try {
          const raw: any = await nse.getNSEQuote(symbol);
          const p = raw?.priceInfo;
          if (p?.lastPrice != null) {
            return ok({
              source: "NSE",
              symbol: raw?.info?.symbol ?? symbol.toUpperCase(),
              companyName: raw?.info?.companyName,
              lastPrice: p.lastPrice,
              change: p.change,
              pChange: p.pChange,
              open: p.open,
              high: p?.intraDayHighLow?.max,
              low: p?.intraDayHighLow?.min,
              previousClose: p.previousClose,
              weekHigh52: p?.weekHighLow?.max,
              weekLow52: p?.weekHighLow?.min,
              volume: raw?.securityWiseDP?.quantityTraded ?? raw?.preOpenMarket?.totalTradedVolume,
            });
          }
          // missing price info — fall through to Yahoo
        } catch (e: any) {
          if (String(e?.message ?? "").includes("403")) nseQuoteUnavailable = true;
          // fall through to Yahoo
        }
      }
      const q = await yahoo.getQuote(symbol);
      if (!q || (q as any).regularMarketPrice == null) {
        return err(
          `No quote found for '${symbol}'. Symbol may be delisted or renamed — use search_symbol to find the current symbol.`
        );
      }
      return ok({
        source: "Yahoo Finance",
        symbol: q.symbol,
        name: q.shortName || q.longName,
        price: q.regularMarketPrice,
        change: q.regularMarketChange,
        changePct: q.regularMarketChangePercent,
        open: q.regularMarketOpen,
        high: q.regularMarketDayHigh,
        low: q.regularMarketDayLow,
        previousClose: q.regularMarketPreviousClose,
        volume: q.regularMarketVolume,
        marketCap: q.marketCap,
        peRatio: q.trailingPE,
        weekHigh52: q.fiftyTwoWeekHigh,
        weekLow52: q.fiftyTwoWeekLow,
        currency: q.currency,
        exchange: q.exchange,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 2: get_historical ───────────────────────────────────────────────────
server.tool(
  "get_historical",
  "Get OHLCV historical price data for a stock. Returns date, open, high, low, close, volume.",
  {
    symbol: z.string().describe("NSE stock symbol e.g. RELIANCE, TCS"),
    from:   z.string().describe("Start date in YYYY-MM-DD format"),
    to:     z.string().describe("End date in YYYY-MM-DD format"),
    interval: z.enum(["1d", "1wk", "1mo"]).default("1d")
              .describe("Data interval: 1d (daily), 1wk (weekly), 1mo (monthly)"),
  },
  async ({ symbol, from, to, interval }) => {
    try {
      const data = await yahoo.getHistorical(symbol, from, to, interval);
      const formatted = data.map((d) => ({
        date: d.date.toISOString().split("T")[0],
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
        volume: d.volume,
      }));
      return ok({ symbol: symbol.toUpperCase(), interval, count: formatted.length, data: formatted });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 3: search_symbol ────────────────────────────────────────────────────
server.tool(
  "search_symbol",
  "Search for a stock symbol by company name. Returns matching symbols with exchange info.",
  {
    query: z.string().describe("Company name or partial name e.g. 'HDFC Bank', 'Tata Consul', 'Wipro'"),
  },
  async ({ query }) => {
    try {
      // Try NSE lookup first (returns object with symbols array)
      try {
        const found: any = await nse.lookupSymbol(query);
        const list = Array.isArray(found) ? found : found?.symbols;
        if (list?.length) {
          return ok({ source: "NSE", results: list.slice(0, 10) });
        }
      } catch { /* fall through */ }
      // Yahoo fallback
      const results = await yahoo.searchSymbols(query);
      return ok({
        source: "Yahoo Finance",
        results: results.slice(0, 10).map((r: any) => ({
          symbol: r.symbol,
          name: r.shortname || r.longname,
          exchange: r.exchange,
          type: r.quoteType,
        })),
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 4: search_funds ─────────────────────────────────────────────────────
server.tool(
  "search_funds",
  "Search Indian mutual funds by name. Returns scheme codes and names for use with other fund tools.",
  {
    query: z.string().describe(
      "Fund name or partial name e.g. 'HDFC Top', 'SBI Small Cap', 'Mirae Emerging', 'ELSS'"
    ),
  },
  async ({ query }) => {
    try {
      const results = await mfapi.searchFunds(query);
      return ok({
        query,
        count: results.length,
        results: results.slice(0, 20),
        note: "Use schemeCode with get_fund_nav for NAV history.",
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 5: get_fund_nav ─────────────────────────────────────────────────────
server.tool(
  "get_fund_nav",
  "Get NAV (Net Asset Value) history for a mutual fund scheme. Use search_funds first to get scheme code.",
  {
    scheme_code: z.string().describe("AMFI scheme code from search_funds e.g. '119551'"),
    limit: z.number().default(30).describe("Number of recent NAV entries to return (max 365)"),
  },
  async ({ scheme_code, limit }) => {
    try {
      const data = await mfapi.getFundHistory(scheme_code);
      const navData = (data.data || []).slice(0, Math.min(limit, 365));
      return ok({
        schemeCode: scheme_code,
        meta: data.meta,
        latestNAV: navData[0],
        navHistory: navData,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 6: get_fundamentals ─────────────────────────────────────────────────
server.tool(
  "get_fundamentals",
  "Get fundamental financial data: P/E ratio, EPS, ROE, revenue, profit margins, debt, and more.",
  {
    symbol: z.string().describe("NSE stock symbol e.g. HDFCBANK, INFY, WIPRO"),
  },
  async ({ symbol }) => {
    try {
      const s: any = await yahoo.getFundamentals(symbol);
      return ok({
        symbol: symbol.toUpperCase(),
        financialData: {
          currentPrice:    s.financialData?.currentPrice,
          targetMeanPrice: s.financialData?.targetMeanPrice,
          revenueGrowth:   s.financialData?.revenueGrowth,
          earningsGrowth:  s.financialData?.earningsGrowth,
          grossMargins:    s.financialData?.grossMargins,
          operatingMargins:s.financialData?.operatingMargins,
          profitMargins:   s.financialData?.profitMargins,
          returnOnEquity:  s.financialData?.returnOnEquity,
          returnOnAssets:  s.financialData?.returnOnAssets,
          totalDebt:       s.financialData?.totalDebt,
          totalCash:       s.financialData?.totalCash,
          freeCashflow:    s.financialData?.freeCashflow,
          debtToEquity:    s.financialData?.debtToEquity,
        },
        keyStats: {
          trailingEps: s.defaultKeyStatistics?.trailingEps,
          forwardEps:  s.defaultKeyStatistics?.forwardEps,
          pegRatio:    s.defaultKeyStatistics?.pegRatio,
          beta:        s.defaultKeyStatistics?.beta,
          bookValue:   s.defaultKeyStatistics?.bookValue,
          priceToBook: s.defaultKeyStatistics?.priceToBook,
          sharesOutstanding: s.defaultKeyStatistics?.sharesOutstanding,
        },
        summaryDetail: {
          trailingPE:    s.summaryDetail?.trailingPE,
          forwardPE:     s.summaryDetail?.forwardPE,
          dividendYield: s.summaryDetail?.dividendYield,
          dividendRate:  s.summaryDetail?.dividendRate,
          payoutRatio:   s.summaryDetail?.payoutRatio,
          marketCap:     s.summaryDetail?.marketCap,
        },
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 7: compare_stocks ───────────────────────────────────────────────────
server.tool(
  "compare_stocks",
  "Compare 2–5 stocks side by side: price, P/E, EPS, market cap, margins, growth rates.",
  {
    symbols: z.array(z.string()).min(2).max(5)
             .describe("Array of NSE symbols to compare e.g. [\"HDFCBANK\", \"ICICIBANK\", \"SBIN\"]"),
  },
  async ({ symbols }) => {
    try {
      const results = await Promise.allSettled(
        symbols.map((s) => yahoo.getFundamentals(s))
      );
      const comparison = results.map((r, i) => {
        if (r.status === "rejected") return { symbol: symbols[i], error: r.reason?.message };
        const s: any = r.value;
        return {
          symbol: symbols[i].toUpperCase(),
          price:       s.financialData?.currentPrice,
          marketCap:   s.summaryDetail?.marketCap,
          trailingPE:  s.summaryDetail?.trailingPE,
          forwardPE:   s.summaryDetail?.forwardPE,
          eps:         s.defaultKeyStatistics?.trailingEps,
          revenueGrowth: s.financialData?.revenueGrowth,
          profitMargins: s.financialData?.profitMargins,
          roe:         s.financialData?.returnOnEquity,
          debtToEquity: s.financialData?.debtToEquity,
          dividendYield: s.summaryDetail?.dividendYield,
          beta:        s.defaultKeyStatistics?.beta,
        };
      });
      return ok({ comparison });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 8: get_index ────────────────────────────────────────────────────────
server.tool(
  "get_index",
  "Get live data for a market index: price, change, P/E, P/B, year high/low, advances/declines. " +
  "Available: NIFTY 50, NIFTY BANK, NIFTY IT, NIFTY MIDCAP 100, NIFTY SMALLCAP 100, " +
  "NIFTY AUTO, NIFTY PHARMA, SENSEX, and all other NSE indices.",
  {
    index: z.string().describe(
      "Index name e.g. 'NIFTY 50', 'NIFTY BANK', 'NIFTY IT', 'SENSEX', 'NIFTY MIDCAP 100'"
    ),
  },
  async ({ index }) => {
    try {
      const name = index.toUpperCase().trim();
      // Single alias table: values starting with "^" route to Yahoo (BSE indices),
      // everything else is a canonical NSE index name looked up via listIndices
      const INDEX_ALIASES: Record<string, string> = {
        "SENSEX": "^BSESN",
        "BSE SENSEX": "^BSESN",
        "NIFTY": "NIFTY 50",
        "BANKNIFTY": "NIFTY BANK",
        "BANK NIFTY": "NIFTY BANK",
        "FINNIFTY": "NIFTY FINANCIAL SERVICES",
      };
      const target = INDEX_ALIASES[name] ?? name;
      if (target.startsWith("^")) {
        const q: any = await yahoo.getQuote(target);
        return ok({
          source: "Yahoo Finance", index: name, price: q.regularMarketPrice,
          change: q.regularMarketChange, changePct: q.regularMarketChangePercent,
          open: q.regularMarketOpen, high: q.regularMarketDayHigh, low: q.regularMarketDayLow,
          previousClose: q.regularMarketPreviousClose,
          yearHigh: q.fiftyTwoWeekHigh, yearLow: q.fiftyTwoWeekLow,
        });
      }
      // All NSE indices from one listIndices call
      const all: any = await nse.listIndices();
      const match = (all?.data ?? []).find(
        (d: any) => d.index?.toUpperCase() === target || d.indexSymbol?.toUpperCase() === target
      );
      if (!match) {
        const available = (all?.data ?? []).map((d: any) => d.index).slice(0, 50);
        return err(`Index '${index}' not found. Available NSE indices include: ${available.join(", ")}`);
      }
      return ok({
        source: "NSE",
        index: match.index,
        last: match.last,
        variation: match.variation,
        percentChange: match.percentChange,
        open: match.open,
        high: match.high,
        low: match.low,
        previousClose: match.previousClose,
        yearHigh: match.yearHigh,
        yearLow: match.yearLow,
        pe: match.pe,
        pb: match.pb,
        dividendYield: match.dy,
        advances: match.advances,
        declines: match.declines,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 9: get_market_status ────────────────────────────────────────────────
server.tool(
  "get_market_status",
  "Check if NSE market is currently open or closed, and get trading session info.",
  {},
  async () => {
    try {
      const status = await nse.getMarketStatus();
      return ok(status);
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// NIFTY 50 constituents for gainers/losers (NSE's own endpoint is no longer
// publicly accessible; computed from live Yahoo quotes instead).
// MAINTENANCE: list verified 2026-06-12 (incl. TMCV/TMPV from Tata Motors demerger).
// NSE reconstitutes the index ~2x/year — check niftyindices.com and update;
// stale symbols are skipped silently, new constituents are simply missed.
const NIFTY50_SYMBOLS = [
  "ADANIENT", "ADANIPORTS", "APOLLOHOSP", "ASIANPAINT", "AXISBANK",
  "BAJAJ-AUTO", "BAJFINANCE", "BAJAJFINSV", "BEL", "BHARTIARTL",
  "CIPLA", "COALINDIA", "DRREDDY", "EICHERMOT", "ETERNAL",
  "GRASIM", "HCLTECH", "HDFCBANK", "HDFCLIFE", "HEROMOTOCO",
  "HINDALCO", "HINDUNILVR", "ICICIBANK", "INDUSINDBK", "INFY",
  "ITC", "JIOFIN", "JSWSTEEL", "KOTAKBANK", "LT",
  "M&M", "MARUTI", "NESTLEIND", "NTPC", "ONGC",
  "POWERGRID", "RELIANCE", "SBILIFE", "SBIN", "SHRIRAMFIN",
  "SUNPHARMA", "TATACONSUM", "TMCV", "TMPV", "TATASTEEL", "TCS",
  "TECHM", "TITAN", "TRENT", "ULTRACEMCO", "WIPRO",
];

// ─── TOOL 10: get_gainers_losers ──────────────────────────────────────────────
server.tool(
  "get_gainers_losers",
  "Get top gainers or losers among NIFTY 50 stocks, ranked by % change (live Yahoo quotes).",
  {
    type:  z.enum(["gainers", "losers"]).describe("Whether to get top gainers or top losers"),
    count: z.number().min(1).max(50).default(10).describe("How many stocks to return"),
  },
  async ({ type, count }) => {
    try {
      const quotes: any[] = await yahoo.getQuotes(NIFTY50_SYMBOLS);
      const ranked = quotes
        .filter((q) => q?.regularMarketChangePercent != null)
        .map((q) => ({
          symbol: (q.symbol || "").replace(/\.NS$/, ""),
          name: q.shortName || q.longName,
          price: q.regularMarketPrice,
          change: q.regularMarketChange,
          changePct: q.regularMarketChangePercent,
          volume: q.regularMarketVolume,
        }))
        .sort((a, b) =>
          type === "gainers" ? b.changePct - a.changePct : a.changePct - b.changePct
        )
        .slice(0, count);
      return ok({ type, universe: "NIFTY 50", count: ranked.length, data: ranked });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 11: get_corporate_actions ───────────────────────────────────────────
server.tool(
  "get_corporate_actions",
  "Get dividends, stock splits, bonus issues, and rights issues. Pass a symbol for one stock, " +
  "or omit it for recent market-wide corporate actions.",
  {
    symbol: z.string().optional().describe("NSE symbol e.g. RELIANCE, INFY. Omit for market-wide list."),
    from:   z.string().optional().describe("Start date YYYY-MM-DD (default: 1 year ago)"),
    to:     z.string().optional().describe("End date YYYY-MM-DD (default: today)"),
  },
  async ({ symbol, from, to }) => {
    try {
      const toDate = to ? new Date(to) : new Date();
      const fromDate = from
        ? new Date(from)
        : new Date(toDate.getTime() - 365 * 24 * 60 * 60 * 1000);
      const actions: any[] = await nse.getCorporateActions(symbol, fromDate, toDate);
      const formatted = (actions ?? []).slice(0, 50).map((a: any) => ({
        symbol: a.symbol,
        company: a.comp,
        subject: a.subject,
        exDate: a.exDate,
        recordDate: a.recDate,
        series: a.series,
        faceValue: a.faceVal,
      }));
      return ok({
        symbol: symbol?.toUpperCase() ?? "ALL",
        from: fromDate.toISOString().split("T")[0],
        to: toDate.toISOString().split("T")[0],
        count: formatted.length,
        actions: formatted,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 12: get_options_chain ───────────────────────────────────────────────
server.tool(
  "get_options_chain",
  "Get F&O options chain for a stock or index: calls and puts around the ATM strike with " +
  "last price, OI, OI change, IV, and volume. Works for NIFTY, BANKNIFTY, and F&O stocks like RELIANCE.",
  {
    symbol: z.string().describe("NSE F&O symbol e.g. NIFTY, BANKNIFTY, RELIANCE, TCS"),
    expiry: z.string().optional()
             .describe("Optional expiry in DD-Mon-YYYY format e.g. '16-Jun-2026'. Default: nearest expiry."),
    strike_range: z.number().min(100).optional()
             .describe("Optional +/- range in points around ATM strike to include"),
  },
  async ({ symbol, expiry, strike_range }) => {
    try {
      const [chain, expiries] = await Promise.all([
        nse.getOptionsChain(symbol, expiry, strike_range),
        nse.getExpiryDates(symbol).catch(() => []),
      ]);
      return ok({
        symbol: chain?.symbol ?? symbol.toUpperCase(),
        underlyingValue: chain?.underlyingValue,
        atmStrike: chain?.atmStrike,
        expiry: expiry ?? (expiries as string[])[0],
        availableExpiries: (expiries as string[]).slice(0, 12),
        strikeRange: chain?.strikeRange,
        totalStrikes: chain?.totalStrikes,
        timestamp: chain?.timestamp,
        data: chain?.data,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 13: get_ipo_list ────────────────────────────────────────────────────
server.tool(
  "get_ipo_list",
  "Get list of current, upcoming, or recently listed (past 3 months) IPOs on NSE.",
  {
    type: z.enum(["current", "upcoming", "past"]).default("current")
          .describe("'current' = open for subscription, 'upcoming' = announced, 'past' = listed in last 3 months"),
  },
  async ({ type }) => {
    try {
      const ipos: any = await nse.getIPOs(type);
      const list = Array.isArray(ipos) ? ipos.slice(0, 30) : ipos;
      return ok({ type, count: Array.isArray(list) ? list.length : undefined, ipos: list });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 14: get_fund_details ────────────────────────────────────────────────
server.tool(
  "get_fund_details",
  "Get mutual fund details: fund house, category, current NAV. Includes Morningstar rating, " +
  "expense ratio, and AUM when the rich data source is available.",
  {
    scheme_code: z.string().describe("AMFI scheme code from search_funds e.g. '122639'"),
  },
  async ({ scheme_code }) => {
    try {
      const details = await mfapi.getFundDetails(scheme_code);
      return ok({ schemeCode: scheme_code, details });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 15: compare_funds ───────────────────────────────────────────────────
server.tool(
  "compare_funds",
  "Compare 2–4 mutual funds side by side: latest NAV and % return over the chosen period.",
  {
    scheme_codes: z.array(z.string()).min(2).max(4)
                  .describe("Array of AMFI scheme codes e.g. [\"122639\", \"120503\"]"),
    days: z.number().min(7).max(3650).default(365)
          .describe("Comparison period in days (NAV entries are trading days)"),
  },
  async ({ scheme_codes, days }) => {
    try {
      const results = await Promise.allSettled(
        scheme_codes.map((code) => mfapi.getFundHistory(code))
      );
      const comparison = results.map((r, i) => {
        if (r.status === "rejected") return { code: scheme_codes[i], error: r.reason?.message };
        const d: any = r.value;
        // NAV data is newest-first, one entry per trading day
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        const history = (d.data || []).filter((e: any) => {
          const [dd, mm, yyyy] = (e.date || "").split("-");
          return new Date(`${yyyy}-${mm}-${dd}`) >= cutoff;
        });
        if (history.length === 0) {
          return {
            code: scheme_codes[i],
            name: d.meta?.scheme_name,
            error: `No NAV data in the last ${days} days — scheme may be invalid or discontinued`,
          };
        }
        const latest = parseFloat(history[0]?.nav || "0");
        const oldest = parseFloat(history[history.length - 1]?.nav || "0");
        const returnPct = oldest > 0 ? +((latest - oldest) / oldest * 100).toFixed(2) : null;
        return {
          code: scheme_codes[i],
          name: d.meta?.scheme_name,
          category: d.meta?.scheme_category,
          fundHouse: d.meta?.fund_house,
          latestNAV: latest,
          latestDate: history[0]?.date,
          periodDays: days,
          returnPct,
        };
      });
      return ok({ comparison, periodDays: days });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── TOOL 16: portfolio_summary ───────────────────────────────────────────────
server.tool(
  "portfolio_summary",
  "Analyze a stock portfolio. Pass holdings with buy price and quantity, get current value, " +
  "P&L, allocation breakdown, and gain/loss per holding. Max 20 holdings.",
  {
    holdings: z.array(z.object({
      symbol:   z.string().describe("NSE symbol"),
      quantity: z.number().positive().describe("Number of shares held"),
      buyPrice: z.number().positive().describe("Average buy price per share in INR"),
    })).min(1).max(20).describe("Array of stock holdings"),
  },
  async ({ holdings }) => {
    try {
      const results = await Promise.allSettled(
        holdings.map((h) => yahoo.getQuote(h.symbol))
      );
      let totalInvested = 0;
      let totalCurrent  = 0;
      let failedCount   = 0;
      const positions = results.map((r, i) => {
        const h = holdings[i];
        const invested = h.buyPrice * h.quantity;
        // a quote object without a price (suspended/delisted) is as useless as no quote
        if (r.status === "rejected" || (r.value as any)?.regularMarketPrice == null) {
          // excluded from totals so P&L% is not skewed by a missing price
          failedCount++;
          return { symbol: h.symbol, quantity: h.quantity, buyPrice: h.buyPrice,
            invested, error: "Could not fetch current price — excluded from totals" };
        }
        totalInvested += invested;
        const q: any = r.value;
        const currentPrice = q.regularMarketPrice;
        const currentValue = currentPrice * h.quantity;
        const pnl = currentValue - invested;
        totalCurrent += currentValue;
        return {
          symbol: h.symbol.toUpperCase(), name: q.shortName,
          quantity: h.quantity, buyPrice: h.buyPrice,
          currentPrice, invested: +invested.toFixed(2),
          currentValue: +currentValue.toFixed(2),
          pnl: +pnl.toFixed(2),
          pnlPct: +((pnl / invested) * 100).toFixed(2),
          allocation: 0, // filled below
        };
      });
      positions.forEach((p: any) => {
        if (typeof p.currentValue === "number" && totalCurrent > 0) {
          p.allocation = +((p.currentValue / totalCurrent) * 100).toFixed(2);
        }
      });
      const totalPnL = totalCurrent - totalInvested;
      return ok({
        summary: {
          totalInvested: +totalInvested.toFixed(2),
          totalCurrentValue: +totalCurrent.toFixed(2),
          totalPnL: +totalPnL.toFixed(2),
          totalPnLPct: totalInvested > 0 ? +((totalPnL / totalInvested) * 100).toFixed(2) : null,
          holdingCount: holdings.length,
          excludedCount: failedCount || undefined,
        },
        positions,
      });
    } catch (e: any) {
      return err(e.message);
    }
  }
);

// ─── Start Server ─────────────────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("india-stock-mcp running on stdio");
