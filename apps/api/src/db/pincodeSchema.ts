import { pgTable, char, text, index } from "drizzle-orm/pg-core";

export const pincodeDirectory = pgTable(
  "pincode_directory",
  {
    pincode: char("pincode", { length: 6 }).primaryKey(),
    district: text("district").notNull(),
    state: text("state").notNull(),
  },
  (t) => ({
    stateDistrictIdx: index("pincode_state_district_idx").on(t.state, t.district),
  })
);