import { customType, integer, text } from "drizzle-orm/sqlite-core";
import { newId } from "./id";

export const moment = customType<{ data: Date; driverData: string }>({
  dataType: () => "text",
  toDriver: (at) => at.toISOString(),
  fromDriver: (kept) => new Date(kept),
});
export const flag = (name: string) => integer(name, { mode: "boolean" });
export const id = () => text().primaryKey().notNull().$defaultFn(newId);
export const createdAt = () =>
  moment("created_at")
    .notNull()
    .$defaultFn(() => new Date());
