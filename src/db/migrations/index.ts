import initialSchemaSql from "./001_initial_schema.sql?raw";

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
];
