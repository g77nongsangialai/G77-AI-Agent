import initialSchemaSql from "./001_initial_schema.sql?raw";
import accountOwnerTypeSql from "./002_account_owner_type.sql?raw";

export interface SqliteMigration {
  version: number;
  name: string;
  sql: string;
}

export const SQLITE_MIGRATIONS: SqliteMigration[] = [
  {
    version: 1,
    name: "001_initial_schema",
    sql: initialSchemaSql,
  },
  {
    version: 2,
    name: "002_account_owner_type",
    sql: accountOwnerTypeSql,
  },
];
