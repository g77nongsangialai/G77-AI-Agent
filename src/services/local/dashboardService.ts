import { getInMemorySeedStore, getSqliteClient, isTauriRuntime } from "@/db/client";
import type {
  Account,
  FinancialTransaction,
  Order,
  PackagingInventory,
  ProductSKU,
  RiceBatch,
} from "@/types/domain";

export interface FoundationOverviewSummary {
  runtimeMode: "tauri-sqlite" | "browser-seed";
  totalAccountBalance: number;
  recognizedRevenue: number; // Doanh thu ghi nhận (tổng giá trị đơn hàng)
  cashCollected: number; // Tiền thực tế đã thu (type = 'income')
  cashDisbursed: number; // Tiền thực tế đã chi (type = 'expense')
  internalTransferTotal: number; // Chuyển tiền nội bộ (không tính thu/chi)
  staffAdvanceOutstanding: number; // Nhân viên ứng trước chưa hoàn ứng
  totalReceivables: number; // Công nợ khách hàng phải thu
  rawRiceRemainingKg: number;
  totalLossWeightKg: number;
  finishedBagsCount: number;
  lowStockPackaging: PackagingInventory[];
  lowStockSkus: ProductSKU[];
  accounts: Account[];
  recentOrders: Order[];
  recentTransactions: FinancialTransaction[];
  riceBatches: RiceBatch[];
}

export const dashboardService = {
  async getOverviewSummary(): Promise<FoundationOverviewSummary> {
    const db = await getSqliteClient();

    if (!db) {
      const store = getInMemorySeedStore();
      const totalAccountBalance = store.accounts.reduce(
        (sum, acc) => sum + acc.current_balance,
        0
      );
      const recognizedRevenue = store.orders
        .filter((o) => o.delivery_status !== "cancelled")
        .reduce((sum, o) => sum + o.total_amount, 0);
      const cashCollected = store.financialTransactions
        .filter((tx) => tx.type === "income" && tx.is_confirmed === 1)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const cashDisbursed = store.financialTransactions
        .filter((tx) => tx.type === "expense" && tx.is_confirmed === 1)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const internalTransferTotal = store.financialTransactions
        .filter((tx) => tx.type === "transfer" && tx.is_confirmed === 1)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const advanceTotal = store.financialTransactions
        .filter((tx) => tx.type === "advance" && tx.is_confirmed === 1)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const reimbursementTotal = store.financialTransactions
        .filter((tx) => tx.type === "reimbursement" && tx.is_confirmed === 1)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const totalReceivables = store.orders
        .filter((o) => o.delivery_status !== "cancelled")
        .reduce((sum, o) => sum + o.debt_amount, 0);
      const rawRiceRemainingKg = store.riceBatches.reduce(
        (sum, b) => sum + b.remaining_weight_kg,
        0
      );
      const totalLossWeightKg = store.packagingLogs.reduce(
        (sum, l) => sum + l.loss_weight_kg,
        0
      );
      const finishedBagsCount = store.productSkus.reduce(
        (sum, s) => sum + s.stock_quantity,
        0
      );

      return {
        runtimeMode: isTauriRuntime() ? "tauri-sqlite" : "browser-seed",
        totalAccountBalance,
        recognizedRevenue,
        cashCollected,
        cashDisbursed,
        internalTransferTotal,
        staffAdvanceOutstanding: Math.max(0, advanceTotal - reimbursementTotal),
        totalReceivables,
        rawRiceRemainingKg,
        totalLossWeightKg,
        finishedBagsCount,
        lowStockPackaging: store.packagingInventory.filter(
          (p) => p.quantity_on_hand < p.min_threshold
        ),
        lowStockSkus: store.productSkus.filter(
          (s) => s.stock_quantity < s.min_threshold
        ),
        accounts: store.accounts,
        recentOrders: [...store.orders].sort((a, b) =>
          b.order_date.localeCompare(a.order_date)
        ),
        recentTransactions: [...store.financialTransactions].sort((a, b) =>
          b.tx_date.localeCompare(a.tx_date)
        ),
        riceBatches: store.riceBatches,
      };
    }

    const [
      accounts,
      riceBatches,
      packaging,
      skus,
      recentOrders,
      recentTransactions,
      lossRow,
      orderTotalsRow,
      txTotalsRow,
    ] = await Promise.all([
      db.select<Account[]>(
        "SELECT * FROM accounts WHERE is_active = 1 ORDER BY code ASC"
      ),
      db.select<RiceBatch[]>(
        "SELECT * FROM rice_batches ORDER BY import_date DESC"
      ),
      db.select<PackagingInventory[]>(
        "SELECT * FROM packaging_inventory ORDER BY size_kg ASC"
      ),
      db.select<ProductSKU[]>(
        "SELECT * FROM product_skus WHERE is_active = 1 ORDER BY weight_kg ASC"
      ),
      db.select<Order[]>(
        "SELECT * FROM orders ORDER BY order_date DESC LIMIT 10"
      ),
      db.select<FinancialTransaction[]>(
        "SELECT * FROM financial_transactions ORDER BY tx_date DESC LIMIT 10"
      ),
      db.select<Array<{ total_loss: number | null }>>(
        "SELECT COALESCE(SUM(loss_weight_kg), 0) as total_loss FROM packaging_logs"
      ),
      db.select<
        Array<{
          recognized_revenue: number | null;
          total_receivables: number | null;
        }>
      >(
        `SELECT
          COALESCE(SUM(CASE WHEN delivery_status != 'cancelled' THEN total_amount ELSE 0 END), 0) as recognized_revenue,
          COALESCE(SUM(CASE WHEN delivery_status != 'cancelled' THEN debt_amount ELSE 0 END), 0) as total_receivables
         FROM orders`
      ),
      db.select<
        Array<{
          cash_collected: number | null;
          cash_disbursed: number | null;
          internal_transfer: number | null;
          advance_total: number | null;
          reimbursement_total: number | null;
        }>
      >(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'income' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as cash_collected,
          COALESCE(SUM(CASE WHEN type = 'expense' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as cash_disbursed,
          COALESCE(SUM(CASE WHEN type = 'transfer' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as internal_transfer,
          COALESCE(SUM(CASE WHEN type = 'advance' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as advance_total,
          COALESCE(SUM(CASE WHEN type = 'reimbursement' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as reimbursement_total
         FROM financial_transactions`
      ),
    ]);

    const totalAccountBalance = accounts.reduce(
      (sum, a) => sum + a.current_balance,
      0
    );
    const recognizedRevenue = Number(orderTotalsRow[0]?.recognized_revenue ?? 0);
    const totalReceivables = Number(orderTotalsRow[0]?.total_receivables ?? 0);
    const cashCollected = Number(txTotalsRow[0]?.cash_collected ?? 0);
    const cashDisbursed = Number(txTotalsRow[0]?.cash_disbursed ?? 0);
    const internalTransferTotal = Number(txTotalsRow[0]?.internal_transfer ?? 0);
    const advanceTotal = Number(txTotalsRow[0]?.advance_total ?? 0);
    const reimbursementTotal = Number(txTotalsRow[0]?.reimbursement_total ?? 0);

    return {
      runtimeMode: "tauri-sqlite",
      totalAccountBalance,
      recognizedRevenue,
      cashCollected,
      cashDisbursed,
      internalTransferTotal,
      staffAdvanceOutstanding: Math.max(0, advanceTotal - reimbursementTotal),
      totalReceivables,
      rawRiceRemainingKg: riceBatches.reduce(
        (sum, b) => sum + b.remaining_weight_kg,
        0
      ),
      totalLossWeightKg: lossRow[0]?.total_loss ?? 0,
      finishedBagsCount: skus.reduce((sum, s) => sum + s.stock_quantity, 0),
      lowStockPackaging: packaging.filter(
        (p) => p.quantity_on_hand < p.min_threshold
      ),
      lowStockSkus: skus.filter((s) => s.stock_quantity < s.min_threshold),
      accounts,
      recentOrders,
      recentTransactions,
      riceBatches,
    };
  },
};
