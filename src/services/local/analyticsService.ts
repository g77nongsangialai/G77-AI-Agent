import { getInMemorySeedStore, getSqliteClient, roundWeightKg } from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import type {
  FinancialTransaction,
  Order,
  OrderItem,
  PackagingInventory,
  PackagingLog,
  ProductSKU,
  RiceBatch,
} from "@/types/domain";
import type { UUID } from "@/types/common";

export type AnalyticsPeriodPreset =
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year"
  | "custom";

export interface AnalyticsDateRange {
  preset: AnalyticsPeriodPreset;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  label: string;
}

export interface SkuUnitCostBreakdown {
  skuId: UUID;
  skuCode: string;
  weightKg: number;
  riceCostPerBag: number;
  lossCostPerBag: number;
  packagingCostPerBag: number;
  totalUnitCost: number;
  sourceMethod: "packaging_logs" | "batch_estimate";
}

export interface TimeSeriesPoint {
  date: string;
  label: string;
  revenue: number;
  cashCollected: number;
  expense: number;
  cogs: number;
  grossProfit: number;
}

export interface SkuPerformanceRow {
  skuId: UUID;
  skuCode: string;
  name: string;
  weightKg: 1 | 2 | 5;
  quantitySold: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number;
  revenueSharePercent: number;
  unitCost: SkuUnitCostBreakdown;
  orderIds: UUID[];
}

export interface WeightGroupShare {
  weightLabel: string;
  weightKg: 1 | 2 | 5;
  quantitySold: number;
  revenue: number;
  sharePercent: number;
}

export interface ExpenseCategoryRow {
  category: string;
  amount: number;
  sharePercent: number;
  txCount: number;
  txIds: UUID[];
}

export interface OrderSourceRecord {
  id: UUID;
  order_code: string;
  order_date: string;
  customer_name: string;
  total_amount: number;
  paid_amount: number;
  debt_amount: number;
  payment_status: Order["payment_status"];
  cogs: number;
  gross_profit: number;
  note: string | null;
}

export interface AnalyticsReport {
  range: AnalyticsDateRange;
  kpis: {
    recognizedRevenue: number;
    cashCollected: number;
    cashDisbursed: number;
    cogs: number;
    cogsRiceComponent: number;
    cogsLossComponent: number;
    cogsPackagingComponent: number;
    grossProfit: number;
    grossMarginPercent: number;
    operatingExpense: number;
    netCashFlow: number;
    breakEvenRevenue: number;
    breakEvenProgressPercent: number;
    totalReceivablesInPeriod: number;
    ordersCount: number;
    bagsSoldCount: number;
  };
  timeSeries: TimeSeriesPoint[];
  skuPerformance: SkuPerformanceRow[];
  weightGroupShares: WeightGroupShare[];
  expenseBreakdown: ExpenseCategoryRow[];
  sourceOrders: OrderSourceRecord[];
  sourceTransactions: FinancialTransaction[];
}

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveDateRange(
  preset: AnalyticsPeriodPreset,
  customFrom?: string,
  customTo?: string,
  referenceDate = new Date()
): AnalyticsDateRange {
  const ref = new Date(referenceDate);
  const today = formatDateYmd(ref);

  if (preset === "custom") {
    const rawFrom = customFrom || customTo || today;
    const rawTo = customTo || customFrom || today;
    const fromDate = rawFrom <= rawTo ? rawFrom : rawTo;
    const toDate = rawFrom <= rawTo ? rawTo : rawFrom;
    return {
      preset: "custom",
      fromDate,
      toDate,
      label: `Từ ${fromDate} đến ${toDate}`,
    };
  }

  if (preset === "day") {
    return {
      preset: "day",
      fromDate: today,
      toDate: today,
      label: `Ngày ${today}`,
    };
  }

  if (preset === "week") {
    const start = new Date(ref);
    const dayOfWeek = start.getDay();
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    start.setDate(start.getDate() - diffToMonday);
    return {
      preset: "week",
      fromDate: formatDateYmd(start),
      toDate: today,
      label: `Tuần này (${formatDateYmd(start)} → ${today})`,
    };
  }

  if (preset === "month") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    return {
      preset: "month",
      fromDate: formatDateYmd(start),
      toDate: formatDateYmd(end),
      label: `Tháng ${ref.getMonth() + 1}/${ref.getFullYear()}`,
    };
  }

  if (preset === "quarter") {
    const q = Math.floor(ref.getMonth() / 3);
    const start = new Date(ref.getFullYear(), q * 3, 1);
    const end = new Date(ref.getFullYear(), q * 3 + 3, 0);
    return {
      preset: "quarter",
      fromDate: formatDateYmd(start),
      toDate: formatDateYmd(end),
      label: `Quý ${q + 1}/${ref.getFullYear()}`,
    };
  }

  // year
  const start = new Date(ref.getFullYear(), 0, 1);
  const end = new Date(ref.getFullYear(), 11, 31);
  return {
    preset: "year",
    fromDate: formatDateYmd(start),
    toDate: formatDateYmd(end),
    label: `Năm ${ref.getFullYear()}`,
  };
}

/**
 * Tính giá vốn thực tế trên 1 túi SKU:
 * - Ưu tiên tính từ `packaging_logs` thực tế (gạo xá + hao hụt `loss_weight_kg` + túi PA/PE).
 * - Nếu SKU chưa có nhật ký đóng gói, ước tính từ giá vốn bình quân lô gạo cùng giống + tỷ lệ hao hụt trung bình + giá túi PA/PE cùng quy cách.
 */
function computeSkuUnitCostMap(
  skus: ProductSKU[],
  batches: RiceBatch[],
  packaging: PackagingInventory[],
  logs: PackagingLog[]
): Map<UUID, SkuUnitCostBreakdown> {
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const bagById = new Map(packaging.map((p) => [p.id, p]));

  const totalInputAll = logs.reduce((s, l) => s + l.input_weight_kg, 0);
  const totalLossAll = logs.reduce((s, l) => s + l.loss_weight_kg, 0);
  const globalAvgLossRate =
    totalInputAll > 0 ? totalLossAll / totalInputAll : 0.01;

  const result = new Map<UUID, SkuUnitCostBreakdown>();

  for (const sku of skus) {
    const skuLogs = logs.filter((l) => l.product_sku_id === sku.id);
    if (skuLogs.length > 0) {
      let totalBags = 0;
      let totalRiceNetCost = 0;
      let totalLossCost = 0;
      let totalBagCost = 0;

      for (const log of skuLogs) {
        const batch = batchById.get(log.rice_batch_id);
        const bag = bagById.get(log.packaging_inventory_id);
        const costPerKg = batch?.cost_per_kg ?? 0;
        const bagUnitCost = bag?.unit_cost ?? 0;

        totalBags += log.bags_produced;
        totalRiceNetCost += log.output_weight_kg * costPerKg;
        totalLossCost += log.loss_weight_kg * costPerKg;
        totalBagCost += log.bags_produced * bagUnitCost;
      }

      if (totalBags > 0) {
        const riceCostPerBag = Math.round(totalRiceNetCost / totalBags);
        const lossCostPerBag = Math.round(totalLossCost / totalBags);
        const packagingCostPerBag = Math.round(totalBagCost / totalBags);
        result.set(sku.id, {
          skuId: sku.id,
          skuCode: sku.sku_code,
          weightKg: sku.weight_kg,
          riceCostPerBag,
          lossCostPerBag,
          packagingCostPerBag,
          totalUnitCost: riceCostPerBag + lossCostPerBag + packagingCostPerBag,
          sourceMethod: "packaging_logs",
        });
        continue;
      }
    }

    // Fallback: bình quân giá vốn lô gạo cùng loại + tỷ lệ hao hụt chung + giá túi PA/PE cùng size_kg
    const matchingBatches = batches.filter((b) =>
      b.rice_type.toLowerCase().includes(sku.rice_type.toLowerCase().split(" ")[0])
    );
    const pool = matchingBatches.length > 0 ? matchingBatches : batches;
    const totalWeight = pool.reduce((s, b) => s + b.initial_weight_kg, 0);
    const avgCostPerKg =
      totalWeight > 0
        ? pool.reduce((s, b) => s + b.initial_weight_kg * b.cost_per_kg, 0) /
          totalWeight
        : 0;
    const matchingBag = packaging.find((p) => p.size_kg === sku.weight_kg);

    const riceCostPerBag = Math.round(sku.weight_kg * avgCostPerKg);
    const lossKgPerBag = roundWeightKg(sku.weight_kg * globalAvgLossRate);
    const lossCostPerBag = Math.round(lossKgPerBag * avgCostPerKg);
    const packagingCostPerBag = matchingBag?.unit_cost ?? 0;

    result.set(sku.id, {
      skuId: sku.id,
      skuCode: sku.sku_code,
      weightKg: sku.weight_kg,
      riceCostPerBag,
      lossCostPerBag,
      packagingCostPerBag,
      totalUnitCost: riceCostPerBag + lossCostPerBag + packagingCostPerBag,
      sourceMethod: "batch_estimate",
    });
  }

  return result;
}

export const analyticsService = {
  async getReport(range: AnalyticsDateRange): Promise<AnalyticsReport> {
    const db = await getSqliteClient();

    let orders: Order[] = [];
    let orderItems: OrderItem[] = [];
    let transactions: FinancialTransaction[] = [];
    let batches: RiceBatch[] = [];
    let packaging: PackagingInventory[] = [];
    let skus: ProductSKU[] = [];
    let logs: PackagingLog[] = [];
    let customerNameById = new Map<UUID, string>();

    if (!db) {
      const store = getInMemorySeedStore();
      orders = store.orders;
      orderItems = store.orderItems;
      transactions = store.financialTransactions;
      batches = store.riceBatches;
      packaging = store.packagingInventory;
      skus = store.productSkus;
      logs = store.packagingLogs;
      customerNameById = new Map(store.customers.map((c) => [c.id, c.name]));
    } else {
      const [
        dbOrders,
        dbOrderItems,
        dbTxs,
        dbBatches,
        dbPackaging,
        dbSkus,
        dbLogs,
        dbCustomers,
      ] = await Promise.all([
        db.select<Order[]>("SELECT * FROM orders"),
        db.select<OrderItem[]>("SELECT * FROM order_items"),
        db.select<FinancialTransaction[]>("SELECT * FROM financial_transactions"),
        db.select<RiceBatch[]>("SELECT * FROM rice_batches"),
        db.select<PackagingInventory[]>("SELECT * FROM packaging_inventory"),
        db.select<ProductSKU[]>("SELECT * FROM product_skus"),
        db.select<PackagingLog[]>("SELECT * FROM packaging_logs"),
        db.select<Array<{ id: UUID; name: string }>>(
          "SELECT id, name FROM customers"
        ),
      ]);
      orders = dbOrders;
      orderItems = dbOrderItems;
      transactions = dbTxs;
      batches = dbBatches;
      packaging = dbPackaging;
      skus = dbSkus;
      logs = dbLogs;
      customerNameById = new Map(dbCustomers.map((c) => [c.id, c.name]));
    }

    const inRange = (dateStr: string) =>
      dateStr >= range.fromDate && dateStr <= range.toDate;

    const periodOrders = orders.filter(
      (o) => o.delivery_status !== "cancelled" && inRange(o.order_date)
    );
    const periodOrderIds = new Set(periodOrders.map((o) => o.id));
    const periodItems = orderItems.filter((i) => periodOrderIds.has(i.order_id));

    const periodTxs = transactions.filter(
      (tx) => tx.is_confirmed === 1 && inRange(tx.tx_date)
    );

    const skuUnitCostMap = computeSkuUnitCostMap(skus, batches, packaging, logs);
    const skuById = new Map(skus.map((s) => [s.id, s]));

    // 1. Tính Doanh thu, COGS theo từng đơn hàng & từng SKU
    let recognizedRevenue = 0;
    let totalReceivablesInPeriod = 0;
    let totalCogs = 0;
    let totalCogsRice = 0;
    let totalCogsLoss = 0;
    let totalCogsPackaging = 0;
    let bagsSoldCount = 0;

    const skuStatsMap = new Map<
      UUID,
      {
        quantitySold: number;
        revenue: number;
        cogs: number;
        orderIds: Set<UUID>;
      }
    >();

    const sourceOrders: OrderSourceRecord[] = [];
    const dailyMap = new Map<string, TimeSeriesPoint>();

    const ensureDay = (date: string): TimeSeriesPoint => {
      let pt = dailyMap.get(date);
      if (!pt) {
        pt = {
          date,
          label: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
          revenue: 0,
          cashCollected: 0,
          expense: 0,
          cogs: 0,
          grossProfit: 0,
        };
        dailyMap.set(date, pt);
      }
      return pt;
    };

    for (const ord of periodOrders) {
      recognizedRevenue += ord.total_amount;
      totalReceivablesInPeriod += ord.debt_amount;

      const itemsOfOrder = periodItems.filter((i) => i.order_id === ord.id);
      let orderCogs = 0;

      if (itemsOfOrder.length > 0) {
        for (const item of itemsOfOrder) {
          const unitCost = skuUnitCostMap.get(item.product_sku_id);
          const itemRice = (unitCost?.riceCostPerBag ?? 0) * item.quantity;
          const itemLoss = (unitCost?.lossCostPerBag ?? 0) * item.quantity;
          const itemPkg = (unitCost?.packagingCostPerBag ?? 0) * item.quantity;
          const itemTotalCogs = itemRice + itemLoss + itemPkg;

          orderCogs += itemTotalCogs;
          totalCogsRice += itemRice;
          totalCogsLoss += itemLoss;
          totalCogsPackaging += itemPkg;
          bagsSoldCount += item.quantity;

          let stat = skuStatsMap.get(item.product_sku_id);
          if (!stat) {
            stat = {
              quantitySold: 0,
              revenue: 0,
              cogs: 0,
              orderIds: new Set<UUID>(),
            };
            skuStatsMap.set(item.product_sku_id, stat);
          }
          stat.quantitySold += item.quantity;
          stat.revenue += item.line_total;
          stat.cogs += itemTotalCogs;
          stat.orderIds.add(ord.id);
        }
      } else {
        // Trường hợp đơn seed chưa có dòng order_items chi tiết (VD: DH-2612-003 10 túi Jasmine 5kg)
        // Ước tính từ tỷ lệ giá vốn bình quân các SKU để đảm bảo phản ánh đủ giá vốn đơn hàng
        const defaultSku = skus.find((s) => s.sku_code === "G77-JAS-5KG") ?? skus[0];
        if (defaultSku) {
          const unitCost = skuUnitCostMap.get(defaultSku.id);
          const estQty =
            defaultSku.wholesale_price > 0
              ? Math.max(1, Math.round(ord.total_amount / defaultSku.wholesale_price))
              : 1;
          const itemRice = (unitCost?.riceCostPerBag ?? 0) * estQty;
          const itemLoss = (unitCost?.lossCostPerBag ?? 0) * estQty;
          const itemPkg = (unitCost?.packagingCostPerBag ?? 0) * estQty;
          orderCogs = itemRice + itemLoss + itemPkg;
          totalCogsRice += itemRice;
          totalCogsLoss += itemLoss;
          totalCogsPackaging += itemPkg;
          bagsSoldCount += estQty;

          let stat = skuStatsMap.get(defaultSku.id);
          if (!stat) {
            stat = {
              quantitySold: 0,
              revenue: 0,
              cogs: 0,
              orderIds: new Set<UUID>(),
            };
            skuStatsMap.set(defaultSku.id, stat);
          }
          stat.quantitySold += estQty;
          stat.revenue += ord.total_amount;
          stat.cogs += orderCogs;
          stat.orderIds.add(ord.id);
        }
      }

      totalCogs += orderCogs;

      sourceOrders.push({
        id: ord.id,
        order_code: ord.order_code,
        order_date: ord.order_date,
        customer_name: customerNameById.get(ord.customer_id) ?? "Khách lẻ",
        total_amount: ord.total_amount,
        paid_amount: ord.paid_amount,
        debt_amount: ord.debt_amount,
        payment_status: ord.payment_status,
        cogs: orderCogs,
        gross_profit: ord.total_amount - orderCogs,
        note: ord.note,
      });

      const dayPt = ensureDay(ord.order_date);
      dayPt.revenue += ord.total_amount;
      dayPt.cogs += orderCogs;
      dayPt.grossProfit += ord.total_amount - orderCogs;
    }

    // 2. Tính Tiền thực thu, Thực chi, Cơ cấu chi phí & Dòng tiền ròng
    let cashCollected = 0;
    let cashDisbursed = 0;
    let operatingExpense = 0;
    const expenseCatMap = new Map<
      string,
      { amount: number; txIds: UUID[] }
    >();

    for (const tx of periodTxs) {
      if (tx.type === "income") {
        cashCollected += tx.amount;
        ensureDay(tx.tx_date).cashCollected += tx.amount;
      } else if (tx.type === "expense") {
        cashDisbursed += tx.amount;
        ensureDay(tx.tx_date).expense += tx.amount;

        if (
          tx.category_id !== SEED_IDS.CAT_BUY_RICE &&
          tx.category_id !== SEED_IDS.CAT_BUY_PACKAGING
        ) {
          operatingExpense += tx.amount;
        }

        const existing = expenseCatMap.get(tx.category) ?? {
          amount: 0,
          txIds: [],
        };
        existing.amount += tx.amount;
        existing.txIds.push(tx.id);
        expenseCatMap.set(tx.category, existing);
      }
      // Lưu ý: type === 'transfer' | 'advance' | 'reimbursement' KHÔNG tính vào thu/chi
    }

    const grossProfit = recognizedRevenue - totalCogs;
    const grossMarginPercent =
      recognizedRevenue > 0
        ? Number(((grossProfit / recognizedRevenue) * 100).toFixed(2))
        : 0;
    const netCashFlow = cashCollected - cashDisbursed;

    // Điểm hòa vốn ước tính = Chi phí vận hành / Biên lợi nhuận gộp
    const breakEvenRevenue =
      grossMarginPercent > 0 && operatingExpense > 0
        ? Math.round(operatingExpense / (grossMarginPercent / 100))
        : 0;
    const breakEvenProgressPercent =
      breakEvenRevenue > 0
        ? Number(((recognizedRevenue / breakEvenRevenue) * 100).toFixed(1))
        : recognizedRevenue > 0
          ? 100
          : 0;

    // 3. Xây dựng bảng hiệu quả SKU & tỷ trọng theo quy cách 1kg / 2kg / 5kg
    const skuPerformance: SkuPerformanceRow[] = Array.from(
      skuStatsMap.entries()
    )
      .map(([skuId, stat]) => {
        const sku = skuById.get(skuId)!;
        const unitCost = skuUnitCostMap.get(skuId)!;
        const gp = stat.revenue - stat.cogs;
        return {
          skuId,
          skuCode: sku.sku_code,
          name: sku.name,
          weightKg: sku.weight_kg,
          quantitySold: stat.quantitySold,
          revenue: stat.revenue,
          cogs: stat.cogs,
          grossProfit: gp,
          marginPercent:
            stat.revenue > 0
              ? Number(((gp / stat.revenue) * 100).toFixed(1))
              : 0,
          revenueSharePercent:
            recognizedRevenue > 0
              ? Number(((stat.revenue / recognizedRevenue) * 100).toFixed(1))
              : 0,
          unitCost,
          orderIds: Array.from(stat.orderIds),
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const weightBuckets = new Map<1 | 2 | 5, { qty: number; rev: number }>([
      [1, { qty: 0, rev: 0 }],
      [2, { qty: 0, rev: 0 }],
      [5, { qty: 0, rev: 0 }],
    ]);
    for (const row of skuPerformance) {
      const bucket = weightBuckets.get(row.weightKg)!;
      bucket.qty += row.quantitySold;
      bucket.rev += row.revenue;
    }

    const weightGroupShares: WeightGroupShare[] = ([1, 2, 5] as const).map(
      (kg) => {
        const b = weightBuckets.get(kg)!;
        return {
          weightLabel: `Túi ${kg}kg`,
          weightKg: kg,
          quantitySold: b.qty,
          revenue: b.rev,
          sharePercent:
            recognizedRevenue > 0
              ? Number(((b.rev / recognizedRevenue) * 100).toFixed(1))
              : 0,
        };
      }
    );

    const expenseBreakdown: ExpenseCategoryRow[] = Array.from(
      expenseCatMap.entries()
    )
      .map(([category, info]) => ({
        category,
        amount: info.amount,
        sharePercent:
          cashDisbursed > 0
            ? Number(((info.amount / cashDisbursed) * 100).toFixed(1))
            : 0,
        txCount: info.txIds.length,
        txIds: info.txIds,
      }))
      .sort((a, b) => b.amount - a.amount);

    const timeSeries = Array.from(dailyMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    sourceOrders.sort((a, b) => b.order_date.localeCompare(a.order_date));
    periodTxs.sort((a, b) => b.tx_date.localeCompare(a.tx_date));

    return {
      range,
      kpis: {
        recognizedRevenue,
        cashCollected,
        cashDisbursed,
        cogs: totalCogs,
        cogsRiceComponent: totalCogsRice,
        cogsLossComponent: totalCogsLoss,
        cogsPackagingComponent: totalCogsPackaging,
        grossProfit,
        grossMarginPercent,
        operatingExpense,
        netCashFlow,
        breakEvenRevenue,
        breakEvenProgressPercent,
        totalReceivablesInPeriod,
        ordersCount: periodOrders.length,
        bagsSoldCount,
      },
      timeSeries,
      skuPerformance,
      weightGroupShares,
      expenseBreakdown,
      sourceOrders,
      sourceTransactions: periodTxs,
    };
  },
};
