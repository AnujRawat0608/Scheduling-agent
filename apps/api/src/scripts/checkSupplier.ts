/**
 * Checks whether a supplier's website publishes its product list as JSON, so it can be added
 * to seeds.ts as "shopify" or "woocommerce".
 *
 * Run from apps/api:
 *   npx tsx src/scripts/checkSupplier.ts uavgarage.com
 *   npx tsx src/scripts/checkSupplier.ts www.example.com
 *
 * Try the domain with and without "www." if the first run finds nothing.
 */

const domain = (process.argv[2] ?? "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

if (!domain) {
  console.log("Usage: npx tsx src/scripts/checkSupplier.ts example.com");
  process.exit(1);
}

async function get(url: string): Promise<{ status: number; text: string }> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json, text/html", "User-Agent": "Mozilla/5.0 (supplier check)" },
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, text: await res.text() };
  } catch (err) {
    return { status: 0, text: err instanceof Error ? err.message : String(err) };
  }
}

function tryJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function main() {
  console.log(`Checking ${domain}\n`);
  let verdict: string | null = null;

  // 1. Shopify: /products.json
  const shop = await get(`https://${domain}/products.json?limit=1`);
  const shopJson = tryJson(shop.text);
  if (shop.status === 200 && Array.isArray(shopJson?.products)) {
    const first = shopJson.products[0];
    console.log(`Shopify:      YES  (HTTP 200, first product: ${first?.title ?? "none listed"})`);
    verdict = `platform: "shopify"`;
  } else {
    console.log(`Shopify:      no   (HTTP ${shop.status})`);
  }

  // 2. WooCommerce: Store API
  const woo = await get(`https://${domain}/wp-json/wc/store/v1/products?per_page=1`);
  const wooJson = tryJson(woo.text);
  if (woo.status === 200 && Array.isArray(wooJson)) {
    const first = wooJson[0];
    console.log(
      `WooCommerce:  YES  (HTTP 200, first product: ${first?.name ?? "none listed"}, currency: ${first?.prices?.currency_code ?? "?"})`
    );
    verdict = verdict ?? `platform: "woocommerce"`;
  } else {
    console.log(`WooCommerce:  no   (HTTP ${woo.status})`);
  }

  // 3. Clues about the platform from the home page
  const home = await get(`https://${domain}/`);
  const html = home.text.toLowerCase();
  const clues: string[] = [];
  if (html.includes("cdn.shopify.com") || html.includes("shopify")) clues.push("Shopify");
  if (html.includes("wp-content") || html.includes("woocommerce")) clues.push("WordPress / WooCommerce");
  if (html.includes("wix.com website builder") || html.includes("wixstatic")) clues.push("Wix (no public product JSON)");
  if (html.includes("squarespace")) clues.push("Squarespace (no public product JSON)");
  if (html.includes("magento")) clues.push("Magento");
  if (html.includes("bigcommerce")) clues.push("BigCommerce");
  console.log(
    `Home page:    HTTP ${home.status}${clues.length ? `, looks like: ${clues.join(", ")}` : ", no platform clue found"}`
  );
  if (home.status === 403 || home.status === 429 || home.status === 503) {
    console.log("              The site may block automated requests (bot protection).");
  }

  console.log("\n--- Verdict ---");
  if (verdict) {
    console.log(`Add to seeds.ts with ${verdict}, domain: "${domain}".`);
  } else {
    console.log("No public product JSON found. Options:");
    console.log('  1. If the site lists its products (even without prices): use platform "manual" with a product list.');
    console.log("  2. Look for a hidden JSON request: browser F12 -> Network -> Fetch/XHR -> reload the shop page.");
    console.log("  3. Ask the supplier for a price list (CSV or spreadsheet).");
  }
}

main();