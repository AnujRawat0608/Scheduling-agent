// Run from apps/web:  node fix-rfqinbox.cjs
const fs = require("fs");
const file = "components/RfqInbox.tsx";
const original = fs.readFileSync(file, "utf8");
const eol = original.includes("\r\n") ? "\r\n" : "\n";

// "Deliver to" </div>, then the new block, then the ")}" that belongs before it.
const wrong = /(\{rfq\.deliveryAddress\}<\/dd>\s*<\/div>)\s*(\{\(\(\) => \{[\s\S]*?\}\)\(\)\})\s*\)\}/;

if (!wrong.test(original)) {
  console.log("Nothing changed. The misplaced block was not found.");
  process.exit(1);
}

const fixed = original.replace(
  wrong,
  (_, deliverTo, block) => `${deliverTo}${eol}                  )}${eol}${eol}                  ${block}`
);

fs.writeFileSync(file + ".bak", original);
fs.writeFileSync(file, fixed);
console.log("Done. Old file saved as " + file + ".bak");