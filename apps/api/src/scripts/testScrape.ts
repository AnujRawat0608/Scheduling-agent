import "dotenv/config";

const urls = [
  "https://www.welkinrim.com/products",
  "https://www.welkinrim.com/products/haemng-3df7b444",
];

async function main() {
  console.log("Firecrawl key set:", Boolean(process.env.FIRECRAWL_API_KEY));

  for (const url of urls) {
    try {
      const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}` },
        body: JSON.stringify({ url, formats: ["markdown"], waitFor: 6000, onlyMainContent: false }),
      });
      const json = (await res.json()) as any;
      const md: string = json?.data?.markdown ?? "";
      console.log(`\n${url}\nHTTP ${res.status} | chars ${md.length} | contains 1550: ${/1550/.test(md)}`);
      if (!md) console.log("Response:", JSON.stringify(json).slice(0, 500));
      console.log(md.slice(0, 600));
    } catch (err) {
      console.log(`\n${url}\nFAILED:`, err instanceof Error ? err.message : err);
    }
  }
}

main();