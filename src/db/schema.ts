export const DB_FILE_URI = "sqlite:g77_business.db";

export const TABLES = {
  ACCOUNTS: "accounts",
  TRANSACTION_CATEGORIES: "transaction_categories",
  RICE_BATCHES: "rice_batches",
  PACKAGING_INVENTORY: "packaging_inventory",
  PRODUCT_SKUS: "product_skus",
  PACKAGING_LOGS: "packaging_logs",
  CUSTOMERS: "customers",
  ORDERS: "orders",
  ORDER_ITEMS: "order_items",
  FINANCIAL_TRANSACTIONS: "financial_transactions",
  AUDIT_LOG: "audit_log",
  PENDING_ENTRIES_CACHE: "pending_entries_cache",
} as const;
