import fs from "node:fs";
import { parse } from "csv-parse/sync";
import { db } from "../db/client.js";
import { pincodeDirectory } from "../db/pincodeSchema.js";

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim();

const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/seedPincodes.ts <path-to-csv>");
  process.exit(1);
}

const rows: Record<string, string>[] = parse(fs.readFileSync(file), {
  columns: true,
  skip_empty_lines: true,
  bom: true,
});

console.log("CSV columns found:", Object.keys(rows[0] ?? {}));

// Looks up a column ignoring case and spaces, so "StateName" and "statename" both work.
const pick = (r: Record<string, string>, names: string[]) => {
  for (const key of Object.keys(r)) {
    if (names.includes(key.toLowerCase().replace(/[\s_]/g, ""))) return r[key];
  }
  return undefined;
};

const unique = new Map<string, { pincode: string; district: string; state: string }>();
for (const r of rows) {
  const pincode = String(pick(r, ["pincode"]) ?? "").trim();
  const district = pick(r, ["district", "districtname"]);
  const state = pick(r, ["statename", "state"]);
  if (/^\d{6}$/.test(pincode) && district && state && !unique.has(pincode)) {
    unique.set(pincode, { pincode, district: titleCase(district), state: titleCase(state) });
  }
}

const all = [...unique.values()];
if (all.length === 0) {
  console.error("No valid rows found. Check the column names printed above.");
  process.exit(1);
}

for (let i = 0; i < all.length; i += 1000) {
  await db.insert(pincodeDirectory).values(all.slice(i, i + 1000)).onConflictDoNothing();
}
console.log(`Loaded ${all.length} pincodes`);
process.exit(0);