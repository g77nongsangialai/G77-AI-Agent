import type { AuditFields, UUID } from "./common";

export type AccountType = "cash" | "bank" | "ewallet";
export type AccountOwnerType = "company" | "staff";

export interface Account extends AuditFields {
  code: string;
  name: string;
  account_type: AccountType;
  owner_type?: AccountOwnerType;
  bank_name: string | null;
  account_number: string | null;
  opening_balance: number;
  current_balance: number;
  is_active: number; // 1 | 0 in SQLite
}

export type CategoryFlowType = "income" | "expense" | "internal";

export interface TransactionCategory extends AuditFields {
  code: string;
  name: string;
  flow_type: CategoryFlowType;
  description: string | null;
  is_active: number;
}

export type BatchPaymentStatus = "paid" | "partial" | "payable";

export interface RiceBatch extends AuditFields {
  batch_code: string;
  rice_type: string;
  import_date: string;
  initial_weight_kg: number;
  remaining_weight_kg: number;
  cost_per_kg: number;
  supplier: string;
  payment_status: BatchPaymentStatus;
  notes: string | null;
}

export type BagSizeKg = 1 | 2 | 5;

export interface PackagingInventory extends AuditFields {
  sku_code: string;
  bag_type: string;
  size_kg: BagSizeKg;
  quantity_on_hand: number;
  min_threshold: number;
  unit_cost: number;
  supplier: string | null;
  notes: string | null;
}

export interface ProductSKU extends AuditFields {
  sku_code: string;
  name: string;
  rice_type: string;
  weight_kg: BagSizeKg;
  retail_price: number;
  wholesale_price: number;
  stock_quantity: number;
  min_threshold: number;
  is_active: number;
}

export interface PackagingLog extends AuditFields {
  log_code: string;
  rice_batch_id: UUID;
  packaging_inventory_id: UUID;
  product_sku_id: UUID;
  packed_date: string;
  input_weight_kg: number;
  bags_produced: number;
  output_weight_kg: number;
  loss_weight_kg: number; // Bắt buộc ghi nhận hao hụt thực tế
  note: string | null;
}

export type CustomerType = "retail" | "wholesale";

export interface Customer extends AuditFields {
  customer_code: string;
  name: string;
  customer_type: CustomerType;
  phone: string | null;
  address: string | null;
  receivable_balance: number;
  notes: string | null;
}

export type OrderPaymentStatus = "paid" | "partial" | "pending";
export type OrderDeliveryStatus =
  | "pending"
  | "shipping"
  | "delivered"
  | "cancelled";

export interface Order extends AuditFields {
  order_code: string;
  customer_id: UUID;
  order_date: string;
  total_amount: number;
  paid_amount: number;
  debt_amount: number;
  payment_status: OrderPaymentStatus;
  delivery_status: OrderDeliveryStatus;
  note: string | null;
}

export interface OrderItem extends AuditFields {
  order_id: UUID;
  product_sku_id: UUID;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export type FinancialTxType =
  | "income"
  | "expense"
  | "transfer"
  | "advance"
  | "reimbursement";

export interface FinancialTransaction extends AuditFields {
  tx_code: string;
  type: FinancialTxType;
  account_id: UUID;
  to_account_id: UUID | null;
  category_id: UUID | null;
  category: string;
  amount: number;
  related_person: string | null;
  reference_type: string | null;
  reference_id: UUID | null;
  tx_date: string;
  is_confirmed: number;
  adjustment_of_id: UUID | null;
  note: string | null;
}

export type AuditAction =
  | "create"
  | "adjust"
  | "import_inbox"
  | "status_change";

export interface AuditLog extends AuditFields {
  entity_type: string;
  entity_id: UUID;
  action: AuditAction;
  reason: string;
  before_snapshot: string | null;
  after_snapshot: string | null;
}
