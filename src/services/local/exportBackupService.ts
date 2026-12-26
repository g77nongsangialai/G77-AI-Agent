import * as XLSX from "xlsx";
import { getInMemorySeedStore, getSqliteClient } from "@/db/client";
import { SQLITE_MIGRATIONS } from "@/db/migrations";
import { TABLES } from "@/db/schema";
import type { AnalyticsReport } from "./analyticsService";

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface FileSystemWritable {
  write: (data: Blob | Uint8Array | string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemHandle {
  name: string;
  createWritable: () => Promise<FileSystemWritable>;
}

type WindowWithFilePicker = Window & {
  showSaveFilePicker?: (
    options?: SaveFilePickerOptions
  ) => Promise<FileSystemHandle>;
};

export function buildExcelWorkbook(report: AnalyticsReport): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const kpiRows = [
    {
      "Chỉ tiêu": "Kỳ báo cáo",
      "Giá trị": report.range.label,
      "Ghi chú": `${report.range.fromDate} → ${report.range.toDate}`,
    },
    {
      "Chỉ tiêu": "Doanh thu ghi nhận (VNĐ)",
      "Giá trị": report.kpis.recognizedRevenue,
      "Ghi chú": `${report.kpis.ordersCount} đơn hàng (${report.kpis.bagsSoldCount} túi)`,
    },
    {
      "Chỉ tiêu": "Tiền thực tế đã thu (VNĐ)",
      "Giá trị": report.kpis.cashCollected,
      "Ghi chú": "Tổng phiếu thu đã xác nhận trong kỳ",
    },
    {
      "Chỉ tiêu": "Tiền thực tế đã chi (VNĐ)",
      "Giá trị": report.kpis.cashDisbursed,
      "Ghi chú": "Không bao gồm chuyển tiền nội bộ & tạm ứng",
    },
    {
      "Chỉ tiêu": "Giá vốn hàng bán - COGS (VNĐ)",
      "Giá trị": report.kpis.cogs,
      "Ghi chú": `Gạo: ${report.kpis.cogsRiceComponent} | Hao hụt: ${report.kpis.cogsLossComponent} | Túi PA/PE: ${report.kpis.cogsPackagingComponent}`,
    },
    {
      "Chỉ tiêu": "Lợi nhuận gộp (VNĐ)",
      "Giá trị": report.kpis.grossProfit,
      "Ghi chú": "Doanh thu ghi nhận - Giá vốn hàng bán",
    },
    {
      "Chỉ tiêu": "Biên lợi nhuận gộp (%)",
      "Giá trị": report.kpis.grossMarginPercent,
      "Ghi chú": "Lợi nhuận gộp / Doanh thu ghi nhận",
    },
    {
      "Chỉ tiêu": "Dòng tiền ròng (VNĐ)",
      "Giá trị": report.kpis.netCashFlow,
      "Ghi chú": "Tiền thực thu - Tiền thực chi",
    },
    {
      "Chỉ tiêu": "Điểm hòa vốn ước tính (VNĐ)",
      "Giá trị": report.kpis.breakEvenRevenue,
      "Ghi chú": `Chi phí vận hành ngoài giá vốn: ${report.kpis.operatingExpense}đ`,
    },
    {
      "Chỉ tiêu": "Công nợ phát sinh trong kỳ (VNĐ)",
      "Giá trị": report.kpis.totalReceivablesInPeriod,
      "Ghi chú": "Số tiền khách hàng chưa thanh toán",
    },
  ];
  const wsKpi = XLSX.utils.json_to_sheet(kpiRows);
  XLSX.utils.book_append_sheet(wb, wsKpi, "Tong_Quan_KPI");

  const PAYMENT_LABEL: Record<string, string> = {
    paid: "Đã thu đủ",
    partial: "Thu một phần",
    pending: "Ghi nợ",
  };
  const TX_TYPE_LABEL: Record<string, string> = {
    income: "Thực thu",
    expense: "Thực chi",
    transfer: "Chuyển nội bộ",
    advance: "Chi hộ / Tạm ứng",
    reimbursement: "Hoàn ứng / Trả chi hộ",
  };

  const orderRows = report.sourceOrders.map((o) => ({
    "Mã đơn": o.order_code,
    "Ngày": o.order_date,
    "Khách hàng": o.customer_name,
    "Doanh thu (VNĐ)": o.total_amount,
    "Thực thu (VNĐ)": o.paid_amount,
    "Công nợ (VNĐ)": o.debt_amount,
    "Giá vốn COGS (VNĐ)": o.cogs,
    "Lãi gộp (VNĐ)": o.gross_profit,
    "Trạng thái TT": PAYMENT_LABEL[o.payment_status] ?? o.payment_status,
    "Ghi chú": o.note ?? "",
  }));
  const wsOrders = XLSX.utils.json_to_sheet(
    orderRows.length > 0 ? orderRows : [{ "Thông báo": "Không có đơn hàng trong kỳ" }]
  );
  XLSX.utils.book_append_sheet(wb, wsOrders, "Don_Hang_Nguon");

  const skuRows = report.skuPerformance.map((s) => ({
    "Mã SKU": s.skuCode,
    "Tên thành phẩm": s.name,
    "Quy cách (kg)": s.weightKg,
    "SL bán (túi)": s.quantitySold,
    "Doanh thu (VNĐ)": s.revenue,
    "Giá vốn COGS (VNĐ)": s.cogs,
    "Lãi gộp (VNĐ)": s.grossProfit,
    "Biên LN (%)": s.marginPercent,
    "Tỷ trọng DT (%)": s.revenueSharePercent,
  }));
  const wsSku = XLSX.utils.json_to_sheet(
    skuRows.length > 0 ? skuRows : [{ "Thông báo": "Chưa có dữ liệu SKU trong kỳ" }]
  );
  XLSX.utils.book_append_sheet(wb, wsSku, "Hieu_Qua_SKU");

  const txRows = report.sourceTransactions.map((tx) => ({
    "Mã phiếu": tx.tx_code,
    "Ngày": tx.tx_date,
    "Loại": TX_TYPE_LABEL[tx.type] ?? tx.type,
    "Danh mục": tx.category,
    "Số tiền (VNĐ)": tx.amount,
    "Nhân viên": tx.related_person ?? "",
    "Ghi chú": tx.note ?? "",
  }));
  const wsTx = XLSX.utils.json_to_sheet(
    txRows.length > 0 ? txRows : [{ "Thông báo": "Không có giao dịch tài chính trong kỳ" }]
  );
  XLSX.utils.book_append_sheet(wb, wsTx, "So_Giao_Dich");

  return wb;
}

export function exportReportToExcel(report: AnalyticsReport): string {
  const wb = buildExcelWorkbook(report);
  const filename = `G77_Bao_Cao_${report.range.fromDate}_${report.range.toDate}.xlsx`;
  const arrayBuf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([arrayBuf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerBrowserDownload(blob, filename);
  return filename;
}

export function exportReportToCsv(report: AnalyticsReport): string {
  const headers = [
    "Ma_Don",
    "Ngay",
    "Khach_Hang",
    "Doanh_Thu_VND",
    "Thuc_Thu_VND",
    "Cong_No_VND",
    "Gia_Von_COGS_VND",
    "Lai_Gop_VND",
    "Trang_Thai_TT",
  ];
  const lines = [
    headers.join(","),
    ...report.sourceOrders.map((o) =>
      [
        escapeCsv(o.order_code),
        escapeCsv(o.order_date),
        escapeCsv(o.customer_name),
        o.total_amount,
        o.paid_amount,
        o.debt_amount,
        o.cogs,
        o.gross_profit,
        escapeCsv(o.payment_status),
      ].join(",")
    ),
  ];
  // UTF-8 BOM để Microsoft Excel trên Windows mở tiếng Việt không bị lỗi font
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const filename = `G77_Bao_Cao_${report.range.fromDate}_${report.range.toDate}.csv`;
  triggerBrowserDownload(blob, filename);
  return filename;
}

function escapeCsv(val: string): string {
  if (val.includes(",") || val.includes('"') || val.includes("\n")) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "object") {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'`;
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

function buildInsertStatements(
  tableName: string,
  rows: Array<Record<string, unknown>>
): string {
  if (!rows.length) return `-- Bảng ${tableName}: 0 bản ghi\n`;
  const lines = rows.map((row) => {
    const cols = Object.keys(row);
    const vals = cols.map((c) => sqlLiteral(row[c]));
    return `INSERT OR REPLACE INTO ${tableName} (${cols.join(", ")}) VALUES (${vals.join(", ")});`;
  });
  return `-- Bảng ${tableName}: ${rows.length} bản ghi\n${lines.join("\n")}\n`;
}

/**
 * Tạo bản sao lưu SQLite (.sql dump đầy đủ schema + toàn bộ 12 bảng)
 * và mở hộp thoại chọn thư mục tùy chọn trên máy Windows.
 */
export async function backupSqliteToFolder(): Promise<{
  filename: string;
  savedVia: "windows-picker" | "download";
  totalRows: number;
}> {
  const db = await getSqliteClient();
  const tableNames = Object.values(TABLES);
  let totalRows = 0;

  const cleanMigrationSql = SQLITE_MIGRATIONS.map((m) => m.sql)
    .join("\n\n")
    .replace(/^\s*PRAGMA\s+foreign_keys\s*=\s*ON\s*;\s*$/gim, "");

  const chunks: string[] = [
    `-- ============================================================================`,
    `-- G77 Business AI — SQLite Local Backup`,
    `-- Thời điểm sao lưu (UTC): ${new Date().toISOString()}`,
    `-- Nguồn: ${db ? "SQLite Native (g77_business.db)" : "Local Seed Store"}`,
    `-- ============================================================================`,
    "",
    "PRAGMA foreign_keys = OFF;",
    "BEGIN TRANSACTION;",
    "",
    cleanMigrationSql,
    "",
  ];

  if (db) {
    for (const table of tableNames) {
      const rows = await db.select<Array<Record<string, unknown>>>(
        `SELECT * FROM ${table}`
      );
      totalRows += rows.length;
      chunks.push(buildInsertStatements(table, rows));
    }
  } else {
    const store = getInMemorySeedStore();
    const map: Record<string, Array<Record<string, unknown>>> = {
      [TABLES.ACCOUNTS]: store.accounts as unknown as Array<Record<string, unknown>>,
      [TABLES.TRANSACTION_CATEGORIES]:
        store.transactionCategories as unknown as Array<Record<string, unknown>>,
      [TABLES.RICE_BATCHES]:
        store.riceBatches as unknown as Array<Record<string, unknown>>,
      [TABLES.PACKAGING_INVENTORY]:
        store.packagingInventory as unknown as Array<Record<string, unknown>>,
      [TABLES.PRODUCT_SKUS]:
        store.productSkus as unknown as Array<Record<string, unknown>>,
      [TABLES.PACKAGING_LOGS]:
        store.packagingLogs as unknown as Array<Record<string, unknown>>,
      [TABLES.CUSTOMERS]:
        store.customers as unknown as Array<Record<string, unknown>>,
      [TABLES.ORDERS]: store.orders as unknown as Array<Record<string, unknown>>,
      [TABLES.ORDER_ITEMS]:
        store.orderItems as unknown as Array<Record<string, unknown>>,
      [TABLES.FINANCIAL_TRANSACTIONS]:
        store.financialTransactions as unknown as Array<Record<string, unknown>>,
      [TABLES.AUDIT_LOG]:
        store.auditLogs as unknown as Array<Record<string, unknown>>,
      [TABLES.PENDING_ENTRIES_CACHE]: store.pendingEntries.map((p) => ({
        ...p,
        payload: JSON.stringify(p.payload),
      })),
    };

    for (const table of tableNames) {
      const rows = map[table] ?? [];
      totalRows += rows.length;
      chunks.push(buildInsertStatements(table, rows));
    }
  }

  chunks.push("COMMIT;", "PRAGMA foreign_keys = ON;", "");
  const sqlDump = chunks.join("\n");

  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .slice(0, 13);
  const suggestedName = `g77_business_backup_${stamp}.sql`;

  const win = window as WindowWithFilePicker;
  if (typeof win.showSaveFilePicker === "function") {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: "SQLite Backup Dump (.sql)",
            accept: { "application/sql": [".sql"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(sqlDump);
      await writable.close();
      return {
        filename: handle.name || suggestedName,
        savedVia: "windows-picker",
        totalRows,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        const cancelErr = new Error("Đã hủy lưu file sao lưu.");
        cancelErr.name = "AbortError";
        throw cancelErr;
      }
      // Fallback sang download nếu picker không khả dụng trên WebView2
    }
  }

  const blob = new Blob([sqlDump], { type: "application/sql;charset=utf-8" });
  triggerBrowserDownload(blob, suggestedName);
  return {
    filename: suggestedName,
    savedVia: "download",
    totalRows,
  };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
