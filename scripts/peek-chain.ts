import { getNSE } from "../src/clients/nse.js";
const nse = getNSE();
const r: any = await nse.filteredOptionChainV3("NIFTY");
console.error(JSON.stringify(r.data[10], null, 1).slice(0, 1500));
nse.exit();
process.exit(0);
