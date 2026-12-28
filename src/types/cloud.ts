import type { AuditFields, UUID } from "./common";

export type PendingEntryType = "income" | "expense" | "advance" | "order";
export type PendingEntryStatus = "pending" | "imported" | "rejected";
export type PendingEntrySource = "mobile_web";

export interface PendingEntryPayload {
  amount?: number;
  title: string;
  related_person?: string;
  customer_name?: string;
  customer_phone?: string;
  note?: string;
  captured_at?: string;
  /** Metadata ghi nhận sau khi Admin duyệt để hỗ trợ hiển thị, sửa hoặc hủy duyệt */
  imported_tx_id?: string;
  imported_tx_code?: string;
  imported_account_id?: string;
  imported_tx_date?: string;
  imported_order_id?: string;
  imported_order_code?: string;
  imported_customer_id?: string;
  imported_customer_code?: string;
}

export interface PendingEntry extends AuditFields {
  entry_type: PendingEntryType;
  payload: PendingEntryPayload;
  source: PendingEntrySource;
  status: PendingEntryStatus;
  remote_created_at: string;
}

export interface SnapshotTransactionItem {
  id: UUID;
  tx_code: string;
  type: "income" | "expense" | "transfer" | "advance" | "reimbursement";
  amount: number;
  category: string;
  account_name: string;
  related_person?: string | null;
  tx_date: string;
  note?: string | null;
}

export interface DashboardSnapshot {
  id: UUID;
  snapshot_date: string;
  period_label: string;
  recognized_revenue: number;
  cash_collected: number;
  cash_disbursed: number;
  total_receivables: number;
  raw_rice_remaining_kg: number;
  finished_bags_count: number;
  low_stock_alerts: number;
  payload_json: Record<string, unknown>;
  created_at: string;
  created_by: string;
}

export type ConnectionState = "online" | "offline" | "syncing";
