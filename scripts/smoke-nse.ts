import { getNSE } from "../src/clients/nse.js";

const nse = getNSE();

try {
  const s = await nse.status();
  console.error("PASS status:", JSON.stringify(s).slice(0, 200));
} catch (e: any) {
  console.error("FAIL status:", e.message);
}

try {
  const q: any = await nse.quote({ symbol: "RELIANCE" });
  console.error("PASS quote:", JSON.stringify(q?.priceInfo).slice(0, 200));
} catch (e: any) {
  console.error("FAIL quote retry:", e.message);
}

try {
  const f = await nse.lookup("reliance");
  console.error("PASS lookup:", JSON.stringify(f).slice(0, 200));
} catch (e: any) {
  console.error("FAIL lookup:", e.message);
}

nse.exit();
process.exit(0);
