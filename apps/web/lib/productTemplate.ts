import { COUNTRIES } from "./countries";
import {
  CATEGORIES, CATEGORY_TREE, COMMON_CERTIFICATIONS, CONDITIONS, DISPATCH_STATUSES,
  INCOTERMS, TAX_TYPES, UNITS, getSpecTemplate,
} from "./catalogTaxonomy";

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "CNY", "TWD", "HKD"];

export const COLUMNS = [
  "Product name*", "Description*", "Category*", "Subcategory", "Specifications (Name: value; Name: value)",
  "Brand", "Part number", "SKU", "Condition", "Country of origin",
  "Currency*", "Unit price*", "Unit", "Units per pack", "Tax type", "Tax rate %", "Price includes tax (yes/no)",
  "Quantity available*", "MOQ", "Dispatch status", "Lead time (days)*", "Shipping cost",
  "Datasheet link", "Authorized distributor", "Warranty (months)", "Certifications (comma separated)",
  "Unit weight (g)", "Ships from city", "Ships from country", "Incoterm", "Samples available",
  "Price valid until", "HS code",
];

const ROWS = 200;

export async function downloadTemplate() {
  // ExcelJS can write dropdowns; loaded only when the button is clicked.
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  ws.columns = COLUMNS.map((header) => ({ header, width: Math.max(18, header.length + 3) }));
  ws.getRow(1).font = { bold: true };

  const lists = wb.addWorksheet("Lists");
  let listCol = 0;
  function dropdown(column: string, values: readonly string[], strict = true) {
    const list = lists.getColumn(++listCol);
    list.values = [column, ...values];
    list.width = 28;
    const ref = `Lists!$${list.letter}$2:$${list.letter}$${values.length + 1}`;
    const c = COLUMNS.indexOf(column) + 1;
    for (let r = 2; r <= ROWS + 1; r++) {
      ws.getCell(r, c).dataValidation = { type: "list", allowBlank: true, formulae: [ref], showErrorMessage: strict };
    }
  }

  const yesNo = ["Yes", "No"];
  dropdown("Category*", CATEGORIES);
  dropdown("Condition", CONDITIONS.map((c) => c.label));
  dropdown("Country of origin", COUNTRIES);
  dropdown("Currency*", CURRENCIES);
  dropdown("Unit", UNITS.map((u) => u.label));
  dropdown("Tax type", TAX_TYPES);
  dropdown("Tax rate %", ["0", "5", "12", "18", "28"], false); // other taxes can use any rate
  dropdown("Price includes tax (yes/no)", yesNo);
  dropdown("Dispatch status", DISPATCH_STATUSES);
  dropdown("Authorized distributor", yesNo);
  dropdown("Ships from country", COUNTRIES);
  dropdown("Incoterm", INCOTERMS.map((i) => i.value));
  dropdown("Samples available", yesNo);
  // Excel dropdowns pick one value; more can be typed with commas.
  dropdown("Certifications (comma separated)", COMMON_CERTIFICATIONS, false);

  // Subcategory depends on the Category picked in the same row: one column per category.
  const subs = wb.addWorksheet("Subcategories");
  CATEGORIES.forEach((c, i) => {
    subs.getColumn(i + 1).values = [c, ...(CATEGORY_TREE[c] ?? [])];
    subs.getColumn(i + 1).width = 28;
  });
  const cat = `$${ws.getColumn(COLUMNS.indexOf("Category*") + 1).letter}`;
  const subCol = COLUMNS.indexOf("Subcategory") + 1;
  for (let r = 2; r <= ROWS + 1; r++) {
    const start = `OFFSET(Subcategories!$A$2,0,MATCH(${cat}${r},Subcategories!$1:$1,0)-1,100,1)`;
    ws.getCell(r, subCol).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`OFFSET(${start},0,0,MAX(1,COUNTA(${start})),1)`],
    };
  }

  const req = wb.addWorksheet("Required specs");
  req.addRow(["Category", "Subcategory", "Required specifications"]);
  CATEGORIES.forEach((c) => {
    const list: readonly string[] = CATEGORY_TREE[c] ?? [];
    (list.length ? list : [""]).forEach((s) => {
      const keys = getSpecTemplate(c, s || null).filter((f) => f.required).map((f) => f.key);
      req.addRow([c, s, keys.join(", ")]);
    });
  });
  req.columns.forEach((c) => (c.width = 32));

  const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
  const a = document.createElement("a");
  a.href = url;
  a.download = "metis-product-template.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}