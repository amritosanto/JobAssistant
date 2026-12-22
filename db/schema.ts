import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
export const feeds = sqliteTable("feeds", {
  board: text("board").primaryKey(),
  attempt: text("attempt").notNull(),
  updated: text("updated"),
  issue: text("issue"),
  total: integer("total").notNull().default(0),
  items: text("items").notNull().default("[]"),
  highlights: text("highlights").notNull().default("[]"),
  arrivals: text("arrivals").notNull().default("[]"),
});
