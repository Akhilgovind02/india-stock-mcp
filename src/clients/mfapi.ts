const MFAPI_BASE  = "https://api.mfapi.in";
const MFDATA_BASE = "https://mfdata.in/api/v1";

// mfapi.in is flaky (occasional timeouts / dropped connections) — retry once
async function fetchJSON(url: string, timeoutMs = 30_000, attempt = 1): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "india-stock-mcp/1.0.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.json();
  } catch (e) {
    if (attempt >= 2) throw e;
    await new Promise((r) => setTimeout(r, 1000));
    return fetchJSON(url, timeoutMs, attempt + 1);
  }
}

export async function searchFunds(query: string) {
  return await fetchJSON(`${MFAPI_BASE}/mf/search?q=${encodeURIComponent(query)}`);
  // Returns: [{ schemeCode, schemeName }]
}

export async function getFundHistory(schemeCode: string | number) {
  return await fetchJSON(`${MFAPI_BASE}/mf/${enc(schemeCode)}`);
  // Returns: { status, meta: { fund_house, scheme_type, scheme_category, scheme_name }, data: [{ date, nav }] }
}

export async function getFundLatestNAV(schemeCode: string | number) {
  return await fetchJSON(`${MFAPI_BASE}/mf/${enc(schemeCode)}/latest`);
  // Returns: { status, meta, data: [{ date, nav }] }
}

function enc(code: string | number): string {
  return encodeURIComponent(String(code).trim());
}

// mfdata.in is frequently unreachable — try it briefly for ratings/expense ratio,
// otherwise build details from mfapi.in meta + latest NAV
export async function getFundDetails(schemeCode: string | number) {
  try {
    const rich = await fetchJSON(`${MFDATA_BASE}/schemes/${enc(schemeCode)}`, 8_000);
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
