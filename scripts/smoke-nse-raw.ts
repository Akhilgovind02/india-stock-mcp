const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const headers: Record<string, string> = {
  "User-Agent": UA,
  Accept: "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.nseindia.com/market-data/live-equity-market",
};

// Prime cookies from homepage
const home = await fetch("https://www.nseindia.com/", { headers });
const cookies = home.headers
  .getSetCookie()
  .map((c) => c.split(";")[0])
  .join("; ");
console.error("home status:", home.status, "| cookies:", cookies.slice(0, 120));

for (const url of [
  "https://www.nseindia.com/api/equity-stockIndices?index=NIFTY%2050",
  "https://www.nseindia.com/api/quote-equity?symbol=RELIANCE",
  "https://www.nseindia.com/api/search/autocomplete?q=reliance",
]) {
  try {
    const res = await fetch(url, { headers: { ...headers, Cookie: cookies } });
    const body = res.ok ? JSON.stringify(await res.json()).slice(0, 200) : "";
    console.error(`${res.ok ? "PASS" : "FAIL " + res.status} ${url.slice(28, 80)}: ${body}`);
  } catch (e: any) {
    console.error(`FAIL ${url}: ${e.message}`);
  }
}
process.exit(0);
