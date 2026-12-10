import { readFileSync, writeFileSync } from "node:fs";
import { discoverWebQuotes } from "../procurement/lib/webSourcing/index.js"; // <- adjust
import { warmSeedCatalogs } from "../procurement/lib/webSourcing/seedSuppliers.js";  // <- adjust
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";


type Case = {
  name: string;
  item: string;
  specifications?: string;
  quantity?: number;
  expect?: string[];
  forbid?: string[];
  expectNone?: boolean;
  expectTitle?: string[]; // regex strings
forbidTitle?: string[];
expectPrice?: { title: string; price: number }[];
expectFlag?: { title: string; flag: string }[];
};

const here = dirname(fileURLToPath(import.meta.url));
const cases: Case[] = JSON.parse(readFileSync(join(here, "cases.json"), "utf8"));
const has = (urls: string[], needle: string) => urls.some((u) => u.toLowerCase().includes(needle.toLowerCase()));

async function main() {
  await warmSeedCatalogs(); // load catalogues once, up front
  let passed = 0;
  const report: any[] = [];

    for (const c of cases) {
    const { quotes, leads } = await discoverWebQuotes(
      { item: c.item, specifications: c.specifications, quantity: c.quantity ?? 1 } as any,
      ["India"]
    );

    // Close matches are allowed to appear, so the "must not return" checks look at exact results only.
    const isClose = (q: any) => q.flags?.includes("close_match");
    const exactQuotes = quotes.filter((q: any) => !isClose(q));

    const urls = [
      ...exactQuotes.map((q: any) => q.sourceUrl ?? ""),
      ...leads.map((l: any) => l.sourceUrl ?? ""),
    ];
    const titles: string[] = [
      ...exactQuotes.map((q: any) => q.offerItem ?? ""),
      ...leads.map((l: any) => l.productTitle ?? ""),
    ];
    const anyTitle = (re: string) => titles.some((t) => new RegExp(re, "i").test(t));

    const problems: string[] = [];
    for (const e of c.expect ?? []) if (!has(urls, e)) problems.push(`MISSING ${e}`);
    for (const f of c.forbid ?? []) if (has(urls, f)) problems.push(`WRONG ${f}`);
    for (const e of c.expectTitle ?? []) if (!anyTitle(e)) problems.push(`MISSING title /${e}/`);
    for (const f of c.forbidTitle ?? []) if (anyTitle(f)) problems.push(`WRONG title /${f}/`);
    if (c.expectNone && urls.length > 0) problems.push(`expected nothing, got ${urls.length}`);

    // Price and flag checks look at ALL quotes, because the flag test is about close matches.
    for (const e of c.expectPrice ?? []) {
      const hits = quotes.filter((q: any) => new RegExp(e.title, "i").test(q.offerItem ?? ""));
      if (hits.length === 0) problems.push(`NO QUOTE matching /${e.title}/`);
      for (const h of hits as any[]) {
        if (Math.abs(h.unitPrice - e.price) > 0.01)
          problems.push(`WRONG PRICE ${h.unitPrice} for "${h.offerItem}" (wanted ${e.price})`);
      }
    }
    for (const e of c.expectFlag ?? []) {
      const hits = quotes.filter((q: any) => new RegExp(e.title, "i").test(q.offerItem ?? ""));
      if (!hits.some((h: any) => h.flags?.includes(e.flag))) problems.push(`MISSING flag ${e.flag} on /${e.title}/`);
    }

    const ok = problems.length === 0;
    if (ok) passed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}`);
    if (!ok) {
      problems.forEach((p) => console.log(`        ${p}`));
      quotes.slice(0, 5).forEach((q: any) =>
        console.log(`        -> ${q.offerItem} | ${q.currency} ${q.unitPrice} | flags=[${q.flags?.join(",")}]`)
      );
    }
    report.push({ name: c.name, ok, problems, urls });
  }

  console.log(`\n${passed}/${cases.length} passed`);
  writeFileSync(join(here, "last-run.json"), JSON.stringify(report, null, 2));
}

main();