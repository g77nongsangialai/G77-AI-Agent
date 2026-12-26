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

function computeStaffOutstandingFromTxs(
  txs: Array<Pick<FinancialTransaction, "type" | "amount" | "related_person" | "reference_type" | "is_confirmed">>
): number {
  const map = new Map<
    string,
    { staffPaid: number; shopRepaid: number; advanced: number; reimbursed: number }
  >();
  for (const tx of txs) {
    if (tx.is_confirmed !== 1) continue;
    if (tx.type !== "advance" && tx.type !== "reimbursement") continue;
    const person = (tx.related_person || "Chưa rõ tên").trim();
    const row = map.get(person) ?? {
      staffPaid: 0,
      shopRepaid: 0,
      advanced: 0,
      reimbursed: 0,
    };
    if (tx.type === "advance") {
      if (tx.reference_type === "staff_paid_for_shop") row.staffPaid += tx.amount;
      else row.advanced += tx.amount;
    } else {
      if (tx.reference_type === "shop_repay_staff") row.shopRepaid += tx.amount;
      else row.reimbursed += tx.amount;
    }
    map.set(person, row);
  }
  let total = 0;
  for (const row of map.values()) {
    total +=
      Math.max(0, row.staffPaid - row.shopRepaid) +
      Math.max(0, row.advanced - row.reimbursed);
  }
  return total;
}

export const dashboardService = {
  async getOverviewSummary(): Promise<FoundationOverviewSummary> {
    const db = await getSqliteClient();

    if (!db) {
      const store = getInMemorySeedStore();
      const activeAccounts = store.accounts.filter((a) => a.is_active === 1);
      const companyAccounts = activeAccounts.filter(
        (a) => a.owner_type !== "staff"
      );
      const staffAccounts = activeAccounts.filter(
        (a) => a.owner_type === "staff"
      );
      const activeSkus = store.productSkus.filter((s) => s.is_active === 1);
      const totalAccountBalance = companyAccounts.reduce(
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
      const staffAccountDeficit = staffAccounts.reduce(
        (sum, acc) => sum + (acc.current_balance < 0 ? Math.abs(acc.current_balance) : 0),
        0
      );
      const staffAdvanceOutstanding =
        staffAccounts.length > 0
          ? staffAccountDeficit
          : computeStaffOutstandingFromTxs(store.financialTransactions);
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
      const finishedBagsCount = activeSkus.reduce(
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
        staffAdvanceOutstanding,
        totalReceivables,
        rawRiceRemainingKg,
        totalLossWeightKg,
        finishedBagsCount,
        lowStockPackaging: store.packagingInventory.filter(
          (p) => p.quantity_on_hand < p.min_threshold
        ),
        lowStockSkus: activeSkus.filter(
          (s) => s.stock_quantity < s.min_threshold
        ),
        accounts: activeAccounts,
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
      advanceTxRows,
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
        }>
      >(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'income' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as cash_collected,
          COALESCE(SUM(CASE WHEN type = 'expense' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as cash_disbursed,
          COALESCE(SUM(CASE WHEN type = 'transfer' AND is_confirmed = 1 THEN amount ELSE 0 END), 0) as internal_transfer
         FROM financial_transactions`
      ),
      db.select<
        Array<
          Pick<
            FinancialTransaction,
            "type" | "amount" | "related_person" | "reference_type" | "is_confirmed"
          >
        >
      >(
        "SELECT type, amount, related_person, reference_type, is_confirmed FROM financial_transactions WHERE is_confirmed = 1 AND type IN ('advance', 'reimbursement')"
      ),
    ]);

    const companyAccounts = accounts.filter((a) => a.owner_type !== "staff");
    const staffAccounts = accounts.filter((a) => a.owner_type === "staff");
    const totalAccountBalance = companyAccounts.reduce(
      (sum, a) => sum + a.current_balance,
      0
    );
    const recognizedRevenue = Number(orderTotalsRow[0]?.recognized_revenue ?? 0);
    const totalReceivables = Number(orderTotalsRow[0]?.total_receivables ?? 0);
    const cashCollected = Number(txTotalsRow[0]?.cash_collected ?? 0);
    const cashDisbursed = Number(txTotalsRow[0]?.cash_disbursed ?? 0);
    const internalTransferTotal = Number(txTotalsRow[0]?.internal_transfer ?? 0);
    const staffAccountDeficit = staffAccounts.reduce(
      (sum, acc) => sum + (acc.current_balance < 0 ? Math.abs(acc.current_balance) : 0),
      0
    );
    const staffAdvanceOutstanding =
      staffAccounts.length > 0
        ? staffAccountDeficit
        : computeStaffOutstandingFromTxs(advanceTxRows);

    return {
      runtimeMode: "tauri-sqlite",
      totalAccountBalance,
      recognizedRevenue,
      cashCollected,
      cashDisbursed,
      internalTransferTotal,
      staffAdvanceOutstanding,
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
