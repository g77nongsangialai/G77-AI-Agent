import { getInMemorySeedStore, getSqliteClient } from "@/db/client";
import type {
  Account,
  AuditLog,
  Customer,
  PackagingInventory,
  ProductSKU,
  RiceBatch,
  TransactionCategory,
} from "@/types/domain";

export { dashboardService } from "./dashboardService";
export type { FoundationOverviewSummary } from "./dashboardService";
export { inventoryService } from "./inventoryService";
export type {
  CreateProductSkuInput,
  CreateRiceBatchInput,
  RestockPackagingInput,
} from "./inventoryService";
export { packagingService } from "./packagingService";
export type {
  CreatePackagingLogInput,
  PackagingLogView,
} from "./packagingService";
export { orderService } from "./orderService";
export type {
  CreateCustomerInput,
  CreateOrderInput,
  CreateOrderLineInput,
  OrderItemView,
  OrderView,
  RecordOrderPaymentInput,
} from "./orderService";
export { analyticsService, resolveDateRange } from "./analyticsService";
export type {
  AnalyticsDateRange,
  AnalyticsPeriodPreset,
  AnalyticsReport,
  ExpenseCategoryRow,
  OrderSourceRecord,
  SkuPerformanceRow,
  TimeSeriesPoint,
  WeightGroupShare,
} from "./analyticsService";
export {
  backupSqliteToFolder,
  buildExcelWorkbook,
  exportReportToCsv,
  exportReportToExcel,
} from "./exportBackupService";
export { aiDraftCommitService } from "./aiDraftCommitService";
export type { CommitAiDraftInput } from "./aiDraftCommitService";
export { clearAllSeedData } from "@/db/client";
export { updaterService } from "./updaterService";
export type {
  UpdateCheckResult,
  UpdateCheckStatus,
  UpdateProgress,
} from "./updaterService";
export { authService } from "./authService";
export type { AdminSession } from "./authService";
export { financeService } from "./financeService";
export type {
  AccountReconciliationRow,
  CreateAccountInput,
  CreateAdjustmentInput,
  CreateCategoryInput,
  CreateFinanceTxInput,
  StaffAdvanceSummary,
  TransactionFilter,
  UpdateAccountInput,
} from "./financeService";

/**
 * Các Repository chuẩn bị sẵn cho toàn hệ thống.
 * Đảm bảo nguyên tắc: React Component KHÔNG BAO GIỜ viết SQL trực tiếp.
 */
export const localCatalogService = {
  async listAccounts(): Promise<Account[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().accounts;
    return db.select<Account[]>("SELECT * FROM accounts ORDER BY code ASC");
  },

  async listCategories(): Promise<TransactionCategory[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().transactionCategories;
    return db.select<TransactionCategory[]>(
      "SELECT * FROM transaction_categories ORDER BY flow_type, code ASC"
    );
  },

  async listRiceBatches(): Promise<RiceBatch[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().riceBatches;
    return db.select<RiceBatch[]>(
      "SELECT * FROM rice_batches ORDER BY import_date DESC"
    );
  },

  async listPackagingInventory(): Promise<PackagingInventory[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().packagingInventory;
    return db.select<PackagingInventory[]>(
      "SELECT * FROM packaging_inventory ORDER BY size_kg ASC"
    );
  },

  async listProductSkus(): Promise<ProductSKU[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().productSkus;
    return db.select<ProductSKU[]>(
      "SELECT * FROM product_skus ORDER BY weight_kg ASC"
    );
  },

  async listCustomers(): Promise<Customer[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().customers;
    return db.select<Customer[]>(
      "SELECT * FROM customers ORDER BY customer_code ASC"
    );
  },

  async listAuditLogs(): Promise<AuditLog[]> {
    const db = await getSqliteClient();
    if (!db) return getInMemorySeedStore().auditLogs;
    return db.select<AuditLog[]>(
      "SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 50"
    );
  },
};
