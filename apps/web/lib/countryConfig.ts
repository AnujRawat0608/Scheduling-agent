import { COUNTRIES } from "./countries";

/* ------------------------------------------------------------------ */
/* Country-specific form configuration, shared by the supplier and     */
/* procurer register pages. India + US first, generic fallback.        */
/* ------------------------------------------------------------------ */

export const INDIA_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
  "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
  "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

export const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware",
  "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
  "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
  "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey",
  "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon",
  "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah",
  "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
];

// GSTIN: 15 chars, last char is a checksum over the first 14.
const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function isValidGstin(value: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GST_CHARS.indexOf(value[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  const check = GST_CHARS[(36 - (sum % 36)) % 36];
  return check === value[14];
}

export function isValidEin(value: string): boolean {
  return /^\d{2}-?\d{7}$/.test(value);
}

export interface CountryConfig {
  taxLabel: string;
  taxPlaceholder: string;
  taxHint?: string;
  taxError?: string;
  validateTax?: (v: string) => boolean;
  normalizeTax: (v: string) => string;
  postalLabel: string;
  postalPlaceholder: string;
  postalError?: string;
  validatePostal?: (v: string) => boolean;
  stateLabel: string;
  statePlaceholder: string;
  states?: string[];
  phoneCode?: string;
  phonePlaceholder: string;
}

export const COUNTRY_CONFIG: Record<string, CountryConfig> = {
  India: {
    taxLabel: "GSTIN",
    taxPlaceholder: "e.g. 27AAPFU0939F1ZV",
    taxHint: "Adding your GSTIN helps us verify you faster.",
    taxError: "That doesn't look like a valid 15-character GSTIN.",
    validateTax: isValidGstin,
    normalizeTax: (v) => v.trim().toUpperCase(),
    postalLabel: "PIN code",
    postalPlaceholder: "e.g. 411018",
    postalError: "PIN code must be 6 digits.",
    validatePostal: (v) => /^\d{6}$/.test(v),
    stateLabel: "State",
    statePlaceholder: "Select state",
    states: INDIA_STATES,
    phoneCode: "+91",
    phonePlaceholder: "98765 43210",
  },
  "United States": {
    taxLabel: "EIN",
    taxPlaceholder: "e.g. 12-3456789",
    taxHint: "Adding your EIN helps us verify you faster.",
    taxError: "EIN should look like 12-3456789.",
    validateTax: isValidEin,
    normalizeTax: (v) => v.trim(),
    postalLabel: "ZIP code",
    postalPlaceholder: "e.g. 94105",
    postalError: "ZIP code must be 5 digits (or ZIP+4).",
    validatePostal: (v) => /^\d{5}(-\d{4})?$/.test(v),
    stateLabel: "State",
    statePlaceholder: "Select state",
    states: US_STATES,
    phoneCode: "+1",
    phonePlaceholder: "415 555 0132",
  },
};

export const DEFAULT_CONFIG: CountryConfig = {
  taxLabel: "Tax / VAT / registration number",
  taxPlaceholder: "Business registration or tax ID",
  normalizeTax: (v) => v.trim(),
  postalLabel: "Postal code",
  postalPlaceholder: "Postal code",
  stateLabel: "State / Province",
  statePlaceholder: "State or province",
  phonePlaceholder: "Include country code",
};

export function getCountryConfig(country: string): CountryConfig {
  return COUNTRY_CONFIG[country] ?? DEFAULT_CONFIG;
}

// India and the US first, then everyone else.
export const PINNED_COUNTRIES = ["India", "United States"];
export const COUNTRY_OPTIONS = [
  ...PINNED_COUNTRIES,
  ...COUNTRIES.filter((c) => !PINNED_COUNTRIES.includes(c)),
];

const US_TIMEZONES = [
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Phoenix", "America/Anchorage", "America/Detroit", "America/Boise",
  "America/Indiana/Indianapolis", "America/Kentucky/Louisville", "Pacific/Honolulu",
];

/** Best-effort country guess from the browser timezone (India / US only). */
export function guessCountryFromTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    if (tz === "Asia/Calcutta" || tz === "Asia/Kolkata") return "India";
    if (US_TIMEZONES.includes(tz)) return "United States";
  } catch {
    // ignore
  }
  return "";
}