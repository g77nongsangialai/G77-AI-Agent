export type UUID = string;

export type SyncStatus = "local" | "synced" | "pending";

export interface AuditFields {
  id: UUID;
  created_at: string; // ISO 8601 UTC
  updated_at: string; // ISO 8601 UTC
  created_by: string;
  sync_status: SyncStatus;
}

export type AppRouteKey =
  | "dashboard"
  | "inbox"
  | "finance"
  | "inventory"
  | "sales"
  | "reports"
  | "ai-settings";
