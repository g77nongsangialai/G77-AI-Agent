import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  Printer,
  TrendingUp,
} from "lucide-react";
import {
  AnalyticsCharts,
  SourceDrilldownPanel,
  type DrilldownSelection,
} from "@/components/features/reports";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCount, formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import {
  analyticsService,
  backupSqliteToFolder,
  exportReportToCsv,
  exportReportToExcel,
  resolveDateRange,
  type AnalyticsPeriodPreset,
} from "@/services/local";
import { cn } from "@/lib/utils";

const PERIOD_PRESETS: Array<{ key: AnalyticsPeriodPreset; label: string }> = [
  { key: "day", label: "Ngày" },
  { key: "week", label: "Tuần" },
  { key: "month", label: "Tháng" },
  { key: "quarter", label: "Quý" },
  { key: "year", label: "Năm" },
  { key: "custom", label: "Tùy chọn" },
];

export function ReportsPage() {
  const todayStr = todayLocalYmd();
  const firstOfMonthStr = `${todayStr.slice(0, 7)}-01`;
  const [preset, setPreset] = useState<AnalyticsPeriodPreset>("month");
  const [customFrom, setCustomFrom] = useState(firstOfMonthStr);
  const [customTo, setCustomTo] = useState(todayStr);
  const [drilldown, setDrilldown] = useState<DrilldownSelection | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);

  const dateRange = useMemo(
    () => resolveDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const { data: report, isLoading } = useQuery({
    queryKey: ["analytics-report", dateRange.fromDate, dateRange.toDate],
    queryFn: () => analyticsService.getReport(dateRange),
  });

  const handleExportExcel = () => {
    if (!report) return;
    const filename = exportReportToExcel(report);
    setActionNotice({
      type: "success",
      message: `Đã xuất báo cáo Excel thành công: ${filename}`,
    });
  };

  const handleExportCsv = () => {
    if (!report) return;
    const filename = exportReportToCsv(report);
    setActionNotice({
      type: "success",
      message: `Đã xuất file CSV (UTF-8 BOM) thành công: ${filename}`,
    });
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleBackupSqlite = async () => {
    setIsBackingUp(true);
    setActionNotice(null);
    try {
      const result = await backupSqliteToFolder();
      setActionNotice({
        type: "success",
        message: `Đã sao lưu toàn bộ sổ dữ liệu (${result.totalRows} bản ghi) ra file: ${result.filename}`,
      });
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setActionNotice({
          type: "error",
          message: `Sao lưu thất bại: ${getErrorMessage(err)}`,
        });
      }
    } finally {
      setIsBackingUp(false);
    }
  };

  if (isLoading || !report) {
    return (
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="h-10 w-72 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-lg border border-[#E2E8F0] bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  const { kpis } = report;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Header & Cụm nút Xuất Excel / PDF / Backup */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Báo cáo &amp; Lãi lỗ
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Kỳ báo cáo: <strong className="text-slate-700">{report.range.label}</strong>{" "}
            • Bấm vào từng chỉ số hoặc dòng bảng để xem giao dịch nguồn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button type="button" variant="outline" size="sm" onClick={handleExportExcel}>
            <FileSpreadsheet className="h-4 w-4 text-[#15803D]" />
            <span>Xuất Excel (.xlsx)</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4 text-slate-600" />
            <span>Xuất CSV</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handlePrintPdf}>
            <Printer className="h-4 w-4 text-slate-600" />
            <span>In / Xuất PDF</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleBackupSqlite}
            disabled={isBackingUp}
          >
            <HardDriveDownload className="h-4 w-4" />
            <span>{isBackingUp ? "Đang sao lưu..." : "Sao lưu dữ liệu"}</span>
          </Button>
        </div>
      </div>

      {/* Bộ lọc thời gian linh hoạt */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3 shadow-sm print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="mr-1 h-4 w-4 text-slate-400" />
          {PERIOD_PRESETS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setPreset(item.key);
                setDrilldown(null);
              }}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                preset === item.key
                  ? "bg-[#15803D] text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === "custom" ? (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Từ</span>
            <Input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            <span className="text-slate-500">đến</span>
            <Input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-8 w-36 text-xs"
            />
          </div>
        ) : (
          <Badge variant="outline" className="tabular-nums">
            {report.range.fromDate} → {report.range.toDate}
          </Badge>
        )}
      </div>

      {actionNotice && (
        <div
          className={`flex items-center gap-2 rounded-md border px-4 py-2.5 text-xs font-medium print:hidden ${
            actionNotice.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
              : "border-red-200 bg-red-50 text-[#DC2626]"
          }`}
        >
          {actionNotice.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{actionNotice.message}</span>
        </div>
      )}

      {/* 8 Thẻ KPI tài chính — Click để truy ngược nguồn */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiClickableCard
          title="Doanh thu ghi nhận"
          value={formatVND(kpis.recognizedRevenue)}
          valueClass="text-[#15803D]"
          subtext={`${kpis.ordersCount} đơn hàng • ${formatCount(kpis.bagsSoldCount, "túi")}`}
          onClick={() =>
            setDrilldown({
              kind: "orders",
              title: "Truy ngược nguồn: Doanh thu ghi nhận",
              subtitle: `Tổng cộng ${formatVND(kpis.recognizedRevenue)} từ ${report.sourceOrders.length} đơn hàng`,
              records: report.sourceOrders,
            })
          }
        />

        <KpiClickableCard
          title="Tiền thực thu trong kỳ"
          value={formatVND(kpis.cashCollected)}
          valueClass="text-slate-900"
          subtext={`Công nợ phát sinh: ${formatVND(kpis.totalReceivablesInPeriod)}`}
          onClick={() =>
            setDrilldown({
              kind: "transactions",
              title: "Truy ngược nguồn: Tiền thực thu",
              subtitle: `Tổng thực thu ${formatVND(kpis.cashCollected)}`,
              records: report.sourceTransactions.filter(
                (t) => t.type === "income"
              ),
            })
          }
        />

        <KpiClickableCard
          title="Giá vốn hàng bán (COGS)"
          value={formatVND(kpis.cogs)}
          valueClass="text-[#B45309]"
          subtext={`Gạo: ${formatVND(kpis.cogsRiceComponent)} | Hao hụt: ${formatVND(kpis.cogsLossComponent)} | Túi: ${formatVND(kpis.cogsPackagingComponent)}`}
          onClick={() =>
            setDrilldown({
              kind: "orders",
              title: "Truy ngược nguồn: Giá vốn hàng bán (COGS)",
              subtitle: `Tính theo giá vốn lô gạo + bao bì PA/PE + hao hụt thực tế = ${formatVND(kpis.cogs)}`,
              records: report.sourceOrders,
            })
          }
        />

        <KpiClickableCard
          title="Lợi nhuận gộp & Biên LN"
          value={formatVND(kpis.grossProfit)}
          valueClass={kpis.grossProfit >= 0 ? "text-[#15803D]" : "text-[#DC2626]"}
          badge={`Biên ${kpis.grossMarginPercent}%`}
          subtext="Doanh thu ghi nhận − Giá vốn (COGS)"
          onClick={() =>
            setDrilldown({
              kind: "orders",
              title: "Truy ngược nguồn: Lợi nhuận gộp từng đơn",
              subtitle: `Lợi nhuận gộp ${formatVND(kpis.grossProfit)} (${kpis.grossMarginPercent}%)`,
              records: report.sourceOrders,
            })
          }
        />

        <KpiClickableCard
          title="Dòng tiền ròng (Net Cash Flow)"
          value={`${kpis.netCashFlow >= 0 ? "+" : ""}${formatVND(kpis.netCashFlow)}`}
          valueClass={kpis.netCashFlow >= 0 ? "text-[#15803D]" : "text-[#DC2626]"}
          subtext={`Thực thu ${formatVND(kpis.cashCollected)} − Thực chi ${formatVND(kpis.cashDisbursed)}`}
          onClick={() =>
            setDrilldown({
              kind: "transactions",
              title: "Truy ngược nguồn: Dòng tiền Thu & Chi",
              subtitle: "Loại trừ chuyển khoản nội bộ & tạm ứng",
              records: report.sourceTransactions.filter(
                (t) => t.type === "income" || t.type === "expense"
              ),
            })
          }
        />

        <KpiClickableCard
          title="Điểm hòa vốn ước tính"
          value={
            kpis.breakEvenRevenue > 0
              ? formatVND(kpis.breakEvenRevenue)
              : "0 ₫ (Chưa có CP cố định)"
          }
          valueClass="text-slate-900"
          badge={
            kpis.breakEvenRevenue > 0
              ? `Đạt ${kpis.breakEvenProgressPercent}%`
              : "An toàn"
          }
          subtext={`CP vận hành ngoài giá vốn: ${formatVND(kpis.operatingExpense)}`}
          onClick={() =>
            setDrilldown({
              kind: "transactions",
              title: "Truy ngược nguồn: Chi phí thực chi trong kỳ",
              subtitle: `Tổng thực chi ${formatVND(kpis.cashDisbursed)}`,
              records: report.sourceTransactions.filter(
                (t) => t.type === "expense"
              ),
            })
          }
        />

        <KpiClickableCard
          title="Tổng tiền thực chi"
          value={formatVND(kpis.cashDisbursed)}
          valueClass="text-[#DC2626]"
          subtext={`${report.expenseBreakdown.length} nhóm danh mục chi phí`}
          onClick={() =>
            setDrilldown({
              kind: "transactions",
              title: "Truy ngược nguồn: Toàn bộ phiếu Thực chi",
              subtitle: `Tổng cộng ${formatVND(kpis.cashDisbursed)}`,
              records: report.sourceTransactions.filter(
                (t) => t.type === "expense"
              ),
            })
          }
        />

        <KpiClickableCard
          title="Công nợ phải thu trong kỳ"
          value={formatVND(kpis.totalReceivablesInPeriod)}
          valueClass={
            kpis.totalReceivablesInPeriod > 0
              ? "text-[#DC2626]"
              : "text-[#15803D]"
          }
          subtext="Các đơn thu 1 phần hoặc đang ghi nợ"
          onClick={() =>
            setDrilldown({
              kind: "orders",
              title: "Truy ngược nguồn: Đơn hàng còn công nợ trong kỳ",
              subtitle: `Tổng phải thu ${formatVND(kpis.totalReceivablesInPeriod)}`,
              records: report.sourceOrders.filter((o) => o.debt_amount > 0),
            })
          }
        />
      </div>

      {/* Panel Truy ngược nguồn (hiện ra ngay khi click KPI hoặc dòng bảng) */}
      <SourceDrilldownPanel
        selection={drilldown}
        onClose={() => setDrilldown(null)}
      />

      {/* Biểu đồ Recharts */}
      <AnalyticsCharts
        timeSeries={report.timeSeries}
        weightGroupShares={report.weightGroupShares}
      />

      {/* Bảng hiệu quả SKU & Cơ cấu chi phí */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#15803D]" />
              Hiệu quả &amp; Giá vốn thực tế theo SKU (Click dòng để xem đơn nguồn)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">SKU &amp; Quy cách</th>
                  <th className="px-4 py-3 font-semibold text-right">SL bán</th>
                  <th className="px-4 py-3 font-semibold text-right">Doanh thu</th>
                  <th className="px-4 py-3 font-semibold text-right">Giá vốn/túi</th>
                  <th className="px-4 py-3 font-semibold text-right">Lãi gộp</th>
                  <th className="px-4 py-3 font-semibold text-right">Biên %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {report.skuPerformance.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-6 text-center text-slate-400"
                    >
                      Chưa có SKU phát sinh doanh thu trong kỳ.
                    </td>
                  </tr>
                ) : (
                  report.skuPerformance.map((row) => (
                    <tr
                      key={row.skuId}
                      onClick={() =>
                        setDrilldown({
                          kind: "orders",
                          title: `Truy ngược đơn hàng chứa ${row.skuCode}`,
                          subtitle: `Giá vốn thực tế/túi = ${formatVND(row.unitCost.totalUnitCost)} (Gạo ${formatVND(row.unitCost.riceCostPerBag)} + Hao hụt ${formatVND(row.unitCost.lossCostPerBag)} + Túi PA/PE ${formatVND(row.unitCost.packagingCostPerBag)})`,
                          records: report.sourceOrders.filter((o) =>
                            row.orderIds.includes(o.id)
                          ),
                        })
                      }
                      className="cursor-pointer hover:bg-emerald-50/50 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-800">
                          {row.skuCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.name}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatCount(row.quantitySold, "túi")}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                        {formatVND(row.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {formatVND(row.unitCost.totalUnitCost)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#15803D] tabular-nums">
                        {formatVND(row.grossProfit)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <Badge variant="secondary">{row.marginPercent}%</Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
            <CardTitle>Cơ cấu chi phí thực chi (Click để truy ngược)</CardTitle>
            <CardDescription>
              Tổng thực chi: <strong className="tabular-nums">{formatVND(kpis.cashDisbursed)}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {report.expenseBreakdown.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Chưa phát sinh phiếu chi trong kỳ này.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {report.expenseBreakdown.map((item) => (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        kind: "transactions",
                        title: `Truy ngược chi phí: ${item.category}`,
                        subtitle: `${item.txCount} phiếu chi • Tổng ${formatVND(item.amount)} (${item.sharePercent}%)`,
                        records: report.sourceTransactions.filter((t) =>
                          item.txIds.includes(t.id)
                        ),
                      })
                    }
                    className="w-full px-5 py-3.5 text-left transition-colors hover:bg-red-50/40"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        {item.category}
                      </span>
                      <span className="font-bold text-[#DC2626] tabular-nums">
                        {formatVND(item.amount)}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#DC2626]"
                        style={{ width: `${Math.min(100, item.sharePercent)}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>{item.txCount} giao dịch</span>
                      <span>{item.sharePercent}% tổng chi</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function KpiClickableCard({
  title,
  value,
  valueClass,
  subtext,
  badge,
  onClick,
}: {
  title: string;
  value: string;
  valueClass?: string;
  subtext: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group rounded-lg border border-[#E2E8F0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-[#15803D]/50 hover:shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{title}</span>
        {badge && <Badge variant="secondary">{badge}</Badge>}
      </div>
      <div
        className={cn(
          "mt-2 text-xl font-bold tracking-tight tabular-nums",
          valueClass
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 truncate text-[11px] text-slate-500 tabular-nums">
        {subtext}
      </div>
    </button>
  );
}
