import "dotenv/config"; // loads GROQ_API_KEY from .env; run `npm i dotenv` if it's missing
import { discoverWebQuotes } from "../procurement/lib/webSourcing/index.js"; // <- copy from runs.ts
import { warmSeedCatalogs } from "../procurement/lib/webSourcing/seedSuppliers.js"; // <- copy from runs.ts
import { composeReply } from "../procurement/lib/webSourcing/reply.js";


const request = process.argv[2] ?? "Hobbywing X6 Plus Motor CW";
const specs = process.argv[3];

await warmSeedCatalogs();
const lineItem = { item: request, specifications: specs, quantity: 1 } as any;
const { quotes, leads } = await discoverWebQuotes(lineItem, ["India"]);
const reply = await composeReply(lineItem, quotes, leads);

console.log("\n=== REPLY (model used: " + reply.usedModel + ") ===\n" + reply.message + "\n");
for (const o of reply.options) {
  console.log(`[${o.id}] ${o.tier.toUpperCase()} | ${o.supplier} | ${o.title} | ${o.priceText ?? "no price"} | ${o.caveats.join("; ")}`);
  console.log(`     ${o.url}`);
}