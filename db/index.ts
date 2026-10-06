import { drizzle } from "drizzle-orm/libsql";
import { databaseClient } from "@/lib/runtime";
import * as schema from "./schema";
export const getDb = () => drizzle(databaseClient(), { schema });
