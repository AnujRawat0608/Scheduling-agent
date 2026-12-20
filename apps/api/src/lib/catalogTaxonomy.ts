/**
 * Shared catalog vocabulary for products: categories, units, conditions, etc.
 *
 * KEEP THESE TWO COPIES IDENTICAL (the file has no imports, so it can be copied as-is):
 *   apps/api/src/lib/catalogTaxonomy.ts   -> used for validation
 *   apps/web/lib/catalogTaxonomy.ts       -> used for forms and CSV templates
 */

// Currencies suppliers may price in. Adding one later is a one-line change here
// (plus a rate for it in the fx_rates table). Keep to 2-decimal currencies for now.
export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "CNY", "TWD", "HKD"] as const;
// Used by the API when a client sends no currency.
export const DEFAULT_CURRENCY = "USD";

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

export const CATEGORY_TREE: Record<string, readonly string[]> = {
  "Microcontrollers & dev boards": [
    "Arduino & compatible",
    "ESP32 / ESP8266 boards",
    "STM32 boards",
    "Raspberry Pi & SBCs",
    "Other dev boards",
  ],
  "Semiconductors & ICs": [
    "Microcontrollers (MCU)",
    "Voltage regulators & power ICs",
    "Motor drivers",
    "Memory",
    "Op-amps & analog",
    "Interface & communication ICs",
    "Other ICs",
  ],
  "Sensors & IMUs": [
    "IMUs (accelerometer / gyro)",
    "GPS & GNSS",
    "Barometers & pressure",
    "Magnetometers / compass",
    "Distance & lidar",
    "Cameras & vision",
    "Other sensors",
  ],
  "PCBs & assemblies": ["Bare PCBs", "PCB assembly (PCBA)", "Flight controllers", "Other boards"],
  "Motors & propulsion": ["Propellers", "BLDC motors", "ESCs", "Servos", "Other propulsion"],
  Power: ["LiPo & Li-ion batteries", "BECs & regulators", "Power distribution boards", "Chargers", "Other power"],
  "Connectors, cables & passives": [
    "Connectors",
    "Cables & wiring",
    "Resistors",
    "Capacitors",
    "Inductors & other passives",
  ],
  Mechanical: ["Frames & chassis", "Fasteners", "Standoffs & spacers", "Bearings", "Other mechanical"],
  "Tools & test equipment": ["Soldering & rework", "Measurement & test", "Other tools"],
  Other: ["Other"],
};

export const CATEGORIES: readonly string[] = Object.keys(CATEGORY_TREE);

// Categories from the first version of the Add Product form. Existing rows use these,
// and the old form still sends them, so the API keeps accepting them.
// Remove once the old rows are migrated.
export const LEGACY_CATEGORIES: readonly string[] = [
  "Single Board Computers",
  "Laptops & Computers",
  "Electronic Components",
  "Sensors & Modules",
  "Networking",
  "Power & Batteries",
  "Other",
];

export const SUPPLIER_TYPES = ["Manufacturer", "Distributor", "Wholesaler", "Retailer", "Trader"] as const;

/* ------------------------------------------------------------------ */
/* Value lists (value is stored, label is shown)                       */
/* ------------------------------------------------------------------ */

export const CONDITIONS = [
  { value: "new", label: "New" },
  { value: "new_surplus", label: "New surplus / excess stock" },
  { value: "refurbished", label: "Refurbished" },
  { value: "used", label: "Used" },
] as const;
export const CONDITION_VALUES: readonly string[] = CONDITIONS.map((c) => c.value);

export const UNITS = [
  { value: "piece", label: "Each" },
  { value: "pair", label: "Pair" },
  { value: "set", label: "Set" },
  { value: "pack", label: "Pack" },
  { value: "reel", label: "Reel" },
  { value: "tray", label: "Tray" },
  { value: "tube", label: "Tube" },
  { value: "box_of_10", label: "Box of 10" }, // legacy, still accepted
  { value: "box_of_100", label: "Box of 100" }, // legacy, still accepted
  { value: "kg", label: "Kilogram" },
  { value: "gram", label: "Gram" },
  { value: "meter", label: "Meter" },
  { value: "liter", label: "Liter" },
] as const;
export const UNIT_VALUES: readonly string[] = UNITS.map((u) => u.value);

export const INCOTERMS = [
  { value: "EXW", label: "EXW - Ex Works" },
  { value: "FCA", label: "FCA - Free Carrier" },
  { value: "FOB", label: "FOB - Free on Board" },
  { value: "CIF", label: "CIF - Cost, Insurance and Freight" },
  { value: "CIP", label: "CIP - Carriage and Insurance Paid" },
  { value: "DAP", label: "DAP - Delivered at Place" },
  { value: "DDP", label: "DDP - Delivered Duty Paid" },
] as const;
export const INCOTERM_VALUES: readonly string[] = INCOTERMS.map((i) => i.value);

export const DISPATCH_STATUSES = ["Dispatch ready", "Backordered", "Made to order"] as const;
export const TAX_TYPES = ["None", "GST", "VAT", "Sales Tax", "Other"] as const;
export const OFFER_STATUSES = ["active", "draft", "inactive"] as const;

// Suggestions for the certifications picker. The API accepts any short text.
export const COMMON_CERTIFICATIONS = [
  "RoHS",
  "REACH",
  "CE",
  "FCC",
  "UL",
  "BIS",
  "ISO 9001",
  "ISO 14001",
  "IATF 16949",
] as const;

/* ------------------------------------------------------------------ */
/* Spec templates: suggested spec keys per category / subcategory      */
/*                                                                     */
/* Do NOT add keys that already have their own field in the form:      */
/* Brand, Part number (MPN), SKU, Condition, Country of origin,        */
/* Warranty, Certifications (RoHS, REACH, CE ...), Datasheet.          */
/* Entering them twice makes buyers see two (often different) values.  */
/* ------------------------------------------------------------------ */

export interface SpecField {
  key: string;
  placeholder?: string;
  required?: boolean;
}

const BY_CATEGORY: Record<string, SpecField[]> = {
  "Microcontrollers & dev boards": [
    { key: "MCU / chip", placeholder: "e.g. ATmega328P", required: true },
    { key: "Authenticity", placeholder: "Genuine / Compatible / Clone", required: true },
    { key: "Clock speed", placeholder: "e.g. 16 MHz" },
    { key: "Flash / RAM", placeholder: "e.g. 32 KB / 2 KB" },
    { key: "Operating voltage", placeholder: "e.g. 5 V" },
    { key: "I/O pins", placeholder: "e.g. 14 digital, 6 analog" },
    { key: "Interfaces", placeholder: "e.g. USB, UART, SPI, I2C" },
  ],
  "Semiconductors & ICs": [
    { key: "Package", placeholder: "e.g. QFN-32", required: true },
    { key: "Voltage range", placeholder: "e.g. 1.8 - 3.6 V" },
    { key: "Temperature range", placeholder: "e.g. -40 to 85 C" },
    { key: "Date code", placeholder: "e.g. 2441" },
    { key: "Packaging format", placeholder: "Reel / Tray / Tube / Cut tape" },
  ],
  "Sensors & IMUs": [
    { key: "Interface", placeholder: "e.g. I2C, SPI", required: true },
    { key: "Supply voltage", placeholder: "e.g. 3.3 V" },
    { key: "Form", placeholder: "Bare chip / Breakout module" },
  ],
  "PCBs & assemblies": [
    { key: "Layers", placeholder: "e.g. 2", required: true },
    { key: "Board size", placeholder: "e.g. 100 x 100 mm" },
    { key: "Thickness", placeholder: "e.g. 1.6 mm" },
    { key: "Copper weight", placeholder: "e.g. 1 oz" },
    { key: "Surface finish", placeholder: "e.g. HASL, ENIG" },
    { key: "Material", placeholder: "e.g. FR-4" },
  ],
  "Motors & propulsion": [{ key: "Application", placeholder: "e.g. 5-inch FPV drone" }],
  Power: [
    { key: "Voltage", placeholder: "e.g. 14.8 V (4S)" },
    { key: "Capacity / current", placeholder: "e.g. 1500 mAh" },
    { key: "Connector", placeholder: "e.g. XT60" },
  ],
  "Connectors, cables & passives": [
    { key: "Type", placeholder: "e.g. JST-XH" },
    { key: "Rating", placeholder: "e.g. 3 A / 250 V" },
  ],
  Mechanical: [
    { key: "Material", placeholder: "e.g. Stainless steel" },
    { key: "Size", placeholder: "e.g. M3 x 10 mm" },
    { key: "Grade / standard", placeholder: "e.g. A2, ISO 4762" },
  ],
  "Tools & test equipment": [
    { key: "Type", placeholder: "e.g. Multimeter" },
    { key: "Range / accuracy", placeholder: "" },
  ],
};

const BY_SUBCATEGORY: Record<string, SpecField[]> = {
  Propellers: [
    { key: "Diameter", placeholder: 'e.g. 5"', required: true },
    { key: "Pitch", placeholder: 'e.g. 4.3"', required: true },
    { key: "Blades", placeholder: "e.g. 3" },
    { key: "Material", placeholder: "e.g. Polycarbonate, carbon fibre" },
    { key: "Rotation", placeholder: "CW / CCW" },
    { key: "Bore size", placeholder: "e.g. 5 mm" },
    { key: "Max RPM", placeholder: "" },
  ],
  "BLDC motors": [
    { key: "KV rating", placeholder: "e.g. 2300 KV", required: true },
    { key: "Voltage", placeholder: "e.g. 3-4S" },
    { key: "Max current", placeholder: "e.g. 30 A" },
    { key: "Max thrust", placeholder: "e.g. 1.2 kg" },
    { key: "Weight", placeholder: "e.g. 32 g" },
  ],
  ESCs: [
    { key: "Max current", placeholder: "e.g. 35 A", required: true },
    { key: "Voltage", placeholder: "e.g. 3-6S" },
    { key: "Protocol", placeholder: "e.g. DShot600" },
    { key: "Firmware", placeholder: "e.g. BLHeli_S" },
  ],
  "IMUs (accelerometer / gyro)": [
    { key: "Axes", placeholder: "6-DoF / 9-DoF", required: true },
    { key: "Interface", placeholder: "I2C / SPI", required: true },
    { key: "Gyro range", placeholder: "e.g. +/-2000 dps" },
    { key: "Accel range", placeholder: "e.g. +/-16 g" },
    { key: "Sample rate", placeholder: "e.g. 8 kHz" },
    { key: "Supply voltage", placeholder: "e.g. 1.8 - 3.6 V" },
    { key: "Form", placeholder: "Bare chip / Breakout module" },
  ],
  "Arduino & compatible": [
    { key: "Board model", placeholder: "e.g. Uno R3, Nano", required: true },
    { key: "MCU / chip", placeholder: "e.g. ATmega328P" },
    { key: "Authenticity", placeholder: "Genuine / Compatible / Clone", required: true },
  ],
  "Bare PCBs": [
    { key: "Layers", placeholder: "e.g. 2", required: true },
    { key: "Board size", placeholder: "e.g. 100 x 100 mm" },
    { key: "Thickness", placeholder: "e.g. 1.6 mm" },
    { key: "Copper weight", placeholder: "e.g. 1 oz" },
    { key: "Surface finish", placeholder: "e.g. HASL, ENIG" },
    { key: "Solder mask colour", placeholder: "e.g. Green" },
    { key: "Min trace / space", placeholder: "e.g. 5 / 5 mil" },
    { key: "Material", placeholder: "e.g. FR-4" },
  ],
  Memory: [
    { key: "Capacity", placeholder: "e.g. 64 GB", required: true },
    { key: "Speed class", placeholder: "e.g. UHS-I, Class 10" },
    { key: "Form factor", placeholder: "e.g. microSDXC" },
  ],
};

// Used when a category has no template. Brand, part number and warranty are NOT here on purpose:
// they have their own fields in the form.
const DEFAULT_SPECS: SpecField[] = [
  { key: "Model", placeholder: "" },
  { key: "Material / type", placeholder: "" },
  { key: "Size / rating", placeholder: "" },
];

/** Suggested spec rows for a category, using the subcategory's template when there is one. */
export function getSpecTemplate(category?: string | null, subcategory?: string | null): SpecField[] {
  if (subcategory && BY_SUBCATEGORY[subcategory]) return BY_SUBCATEGORY[subcategory];
  if (category && BY_CATEGORY[category]) return BY_CATEGORY[category];
  return DEFAULT_SPECS;
}