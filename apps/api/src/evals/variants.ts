import { SEEDS } from "../procurement/lib/webSourcing/seedSuppliers.js";
import { getCatalog } from "../procurement/lib/webSourcing/catalog.js";

for (const s of SEEDS.filter((x) => x.country === "India" && x.platform !== "scrape" && x.platform !== "manual")) {
  const items = await getCatalog({ ...s, platform: s.platform as "shopify" | "woocommerce" });
  const multi = items.filter(
    (i) => i.priceVaries || new Set(i.variants?.map((v) => v.price)).size > 1
  );
  console.log(`\n${s.domain}: ${multi.length} product(s) with differing variant prices`);
  for (const i of multi.slice(0, 5)) {
    console.log(`  ${i.title}`);
    (i.variants ?? []).slice(0, 4).forEach((v) => console.log(`      ${v.title} -> ${v.price}`));
  }
}