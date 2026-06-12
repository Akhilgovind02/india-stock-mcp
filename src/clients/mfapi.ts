const MFAPI_BASE  = "https://api.mfapi.in";
const MFDATA_BASE = "https://mfdata.in/api/v1";

async function fetchJSON(url: string, timeoutMs = 30_000): Promise<any> {
  const res = await fetch(url, {
    headers: { "User-Agent": "india-stock-mcp/1.0.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

export async function searchFunds(query: string) {
  return await fetchJSON(`${MFAPI_BASE}/mf/search?q=${encodeURIComponent(query)}`);
  // Returns: [{ schemeCode, schemeName }]
}

export async function getFundHistory(schemeCode: string | number) {
  return await fetchJSON(`${MFAPI_BASE}/mf/${schemeCode}`);
  // Returns: { status, meta: { fund_house, scheme_type, scheme_category, scheme_name }, data: [{ date, nav }] }
}

export async function getFundLatestNAV(schemeCode: string | number) {
  return await fetchJSON(`${MFAPI_BASE}/mf/${schemeCode}/latest`);
  // Returns: { status, meta, data: [{ date, nav }] }
}

// mfdata.in is frequently unreachable — try it briefly for ratings/expense ratio,
// otherwise build details from mfapi.in meta + latest NAV
export async function getFundDetails(schemeCode: string | number) {
  try {
    const rich = await fetchJSON(`${MFDATA_BASE}/schemes/${schemeCode}`, 8_000);
    if (rich?.data) return { source: "mfdata.in", ...rich.data };
  } catch {
    // fall through
  }
  const basic = await getFundLatestNAV(schemeCode);
  return {
    source: "mfapi.in",
    ...basic.meta,
    nav: basic.data?.[0]?.nav,
    nav_date: basic.data?.[0]?.date,
    note: "Ratings/expense ratio unavailable (mfdata.in unreachable)",
  };
}
