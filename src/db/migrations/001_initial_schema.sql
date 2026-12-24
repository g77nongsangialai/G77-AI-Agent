-- ============================================================================
-- G77 Business AI (Gạo Sát Dối) — SQLite Initial Migration (001)
-- Ràng buộc bắt buộc:
-- 1. Toàn bộ bảng dùng UUID (TEXT PRIMARY KEY).
-- 2. Mọi bảng đều có created_at, updated_at (ISO 8601 UTC), created_by, sync_status.
-- 3. Không xóa giao dịch tài chính đã xác nhận (dùng adjustment_of_id + audit_log).
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Tài khoản tiền mặt / ngân hàng
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank', 'ewallet')),
  bank_name TEXT,
  account_number TEXT,
  opening_balance INTEGER NOT NULL DEFAULT 0,
  current_balance INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 2. Danh mục thu chi / luân chuyển nội bộ
CREATE TABLE IF NOT EXISTS transaction_categories (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  flow_type TEXT NOT NULL CHECK (flow_type IN ('income', 'expense', 'internal')),
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 3. Lô gạo xá nhập kho (RiceBatch)
CREATE TABLE IF NOT EXISTS rice_batches (
  id TEXT PRIMARY KEY NOT NULL,
  batch_code TEXT NOT NULL UNIQUE,
  rice_type TEXT NOT NULL,
  import_date TEXT NOT NULL,
  initial_weight_kg REAL NOT NULL CHECK (initial_weight_kg >= 0),
  remaining_weight_kg REAL NOT NULL CHECK (remaining_weight_kg >= 0),
  cost_per_kg INTEGER NOT NULL CHECK (cost_per_kg >= 0),
  supplier TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'payable' CHECK (payment_status IN ('paid', 'partial', 'payable')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 4. Vật tư bao bì hút chân không PA/PE (1kg, 2kg, 5kg)
CREATE TABLE IF NOT EXISTS packaging_inventory (
  id TEXT PRIMARY KEY NOT NULL,
  sku_code TEXT NOT NULL UNIQUE,
  bag_type TEXT NOT NULL,
  size_kg INTEGER NOT NULL CHECK (size_kg IN (1, 2, 5)),
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  min_threshold INTEGER NOT NULL DEFAULT 100,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  supplier TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 5. Thành phẩm đóng túi (ProductSKU: 1kg, 2kg, 5kg)
CREATE TABLE IF NOT EXISTS product_skus (
  id TEXT PRIMARY KEY NOT NULL,
  sku_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  rice_type TEXT NOT NULL,
  weight_kg INTEGER NOT NULL CHECK (weight_kg IN (1, 2, 5)),
  retail_price INTEGER NOT NULL CHECK (retail_price >= 0),
  wholesale_price INTEGER NOT NULL CHECK (wholesale_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  min_threshold INTEGER NOT NULL DEFAULT 20,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 6. Nhật ký đóng gói & hao hụt thực tế (PackagingLog)
CREATE TABLE IF NOT EXISTS packaging_logs (
  id TEXT PRIMARY KEY NOT NULL,
  log_code TEXT NOT NULL UNIQUE,
  rice_batch_id TEXT NOT NULL REFERENCES rice_batches(id),
  packaging_inventory_id TEXT NOT NULL REFERENCES packaging_inventory(id),
  product_sku_id TEXT NOT NULL REFERENCES product_skus(id),
  packed_date TEXT NOT NULL,
  input_weight_kg REAL NOT NULL CHECK (input_weight_kg > 0),
  bags_produced INTEGER NOT NULL CHECK (bags_produced > 0),
  output_weight_kg REAL NOT NULL CHECK (output_weight_kg > 0),
  loss_weight_kg REAL NOT NULL CHECK (loss_weight_kg >= 0),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 7. Khách hàng lẻ / sỉ (Customer)
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY NOT NULL,
  customer_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  customer_type TEXT NOT NULL CHECK (customer_type IN ('retail', 'wholesale')),
  phone TEXT,
  address TEXT,
  receivable_balance INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 8. Đơn bán hàng (Order — tách bạch doanh thu ghi nhận và thực thu / công nợ)
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_code TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  order_date TEXT NOT NULL,
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  debt_amount INTEGER NOT NULL DEFAULT 0 CHECK (debt_amount >= 0),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('paid', 'partial', 'pending')),
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('pending', 'shipping', 'delivered', 'cancelled')),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 9. Chi tiết mặt hàng trong đơn (OrderItem)
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_sku_id TEXT NOT NULL REFERENCES product_skus(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  line_total INTEGER NOT NULL CHECK (line_total >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 10. Giao dịch tài chính (FinancialTransaction — Thu/Chi/Chuyển khoản/Ứng/Hoàn ứng)
CREATE TABLE IF NOT EXISTS financial_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  tx_code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'advance', 'reimbursement')),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  category_id TEXT REFERENCES transaction_categories(id),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  related_person TEXT,
  reference_type TEXT,
  reference_id TEXT,
  tx_date TEXT NOT NULL,
  is_confirmed INTEGER NOT NULL DEFAULT 1,
  adjustment_of_id TEXT REFERENCES financial_transactions(id),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 11. Nhật ký kiểm toán & bút toán điều chỉnh (AuditLog)
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'adjust', 'import_inbox', 'status_change')),
  reason TEXT NOT NULL,
  before_snapshot TEXT,
  after_snapshot TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

-- 12. Cache cục bộ Hộp thư từ xa (Cloud Inbox pending_entries)
CREATE TABLE IF NOT EXISTS pending_entries_cache (
  id TEXT PRIMARY KEY NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense', 'advance', 'order')),
  payload TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'mobile_web',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'imported', 'rejected')),
  remote_created_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'mobile_admin',
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

CREATE INDEX IF NOT EXISTS idx_rice_batches_import_date ON rice_batches(import_date);
CREATE INDEX IF NOT EXISTS idx_orders_order_date ON orders(order_date);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);
CREATE INDEX IF NOT EXISTS idx_financial_tx_date ON financial_transactions(tx_date);
CREATE INDEX IF NOT EXISTS idx_financial_tx_type ON financial_transactions(type);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_pending_cache_status ON pending_entries_cache(status);
