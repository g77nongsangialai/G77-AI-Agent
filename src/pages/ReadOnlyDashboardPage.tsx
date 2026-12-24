import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  RefreshCw,
  Sprout,
} from "lucide-react";
import { AnalyticsCharts } from "@/components/features/reports";
import { ReadOnlyTransactionHistory } from "@/components/features/reports/ReadOnlyTransactionHistory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { formatCount, formatDateTimeVN, formatKg, formatVND } from "@/lib/format";
import { snapshotService } from "@/services/cloud/snapshotService";
import type { SnapshotTransactionItem } from "@/types/cloud";
import type {
  TimeSeriesPoint,
  WeightGroupShare,
} from "@/services/local/analyticsService";

interface ReadOnlyDashboardPageProps {
  onExitStandalone?: () => void;
}

export function ReadOnlyDashboardPage({
  onExitStandalone,
}: ReadOnlyDashboardPageProps) {
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["readonly-dashboard-snapshot"],
    queryFn: () => snapshotService.fetchLatestSnapshot(),
  });

  if (isLoading || !data) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] p-6">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-10 w-64 animate-pulse rounded bg-slate-200" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-lg border border-[#E2E8F0] bg-white"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const { snapshot, source } = data;
  const payload = snapshot.payload_json ?? {};
  const grossProfit = Number(payload.grossProfit ?? 0);
  const grossMarginPercent = Number(payload.grossMarginPercent ?? 0);
  const totalAccountBalance = Number(payload.totalAccountBalance ?? 0);
  const timeSeries = Array.isArray(payload.timeSeries)
    ? (payload.timeSeries as TimeSeriesPoint[])
    : [];
  const weightGroupShares = Array.isArray(payload.weightGroupShares)
    ? (payload.weightGroupShares as WeightGroupShare[])
    : [];
  const recentTransactions = Array.isArray(payload.recentTransactions)
    ? (payload.recentTransactions as SnapshotTransactionItem[])
    : [];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Header Read-only */}
      <header className="border-b border-[#E2E8F0] bg-white px-6 py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#15803D] text-white">
              <Sprout className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  G77 Business — Web Dashboard Tổng Quan
                </h1>
                <Badge variant="outline" className="gap-1">
                  <Eye className="h-3 w-3 text-[#15803D]" />
                  Chỉ đọc (RLS Read-only)
                </Badge>
              </div>
              <p className="text-xs text-slate-500 tabular-nums">
                Kỳ: <strong>{snapshot.period_label}</strong> • Cập nhật lần cuối:{" "}
                {formatDateTimeVN(snapshot.created_at)} • Nguồn:{" "}
                {source === "supabase"
                  ? "Supabase Cloud"
                  : source === "local-cache"
                    ? "Bản đẩy gần nhất"
                    : "Bản xem trước cục bộ"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
              />
              <span>Làm mới</span>
            </Button>
            {onExitStandalone && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExitStandalone}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Về App Desktop</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content — Tuyệt đối không có nút thêm/sửa/xóa */}
      <main className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Doanh thu ghi nhận ({snapshot.period_label})</CardDescription>
              <div className="text-2xl font-bold text-[#15803D] tabular-nums">
                {formatVND(snapshot.recognized_revenue)}
              </div>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 tabular-nums">
              Lãi gộp: <strong>{formatVND(grossProfit)}</strong> ({grossMarginPercent}%)
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tiền thực thu vs Thực chi</CardDescription>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatVND(snapshot.cash_collected)}
              </div>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 tabular-nums">
              Thực chi: <strong className="text-[#DC2626]">{formatVND(snapshot.cash_disbursed)}</strong>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tổng quỹ khả dụng &amp; Công nợ</CardDescription>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatVND(totalAccountBalance)}
              </div>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 tabular-nums">
              Công nợ phải thu:{" "}
              <strong className="text-[#DC2626]">
                {formatVND(snapshot.total_receivables)}
              </strong>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tồn kho gạo xá &amp; Thành phẩm</CardDescription>
              <div className="text-2xl font-bold text-[#15803D] tabular-nums">
                {formatKg(snapshot.raw_rice_remaining_kg)}
              </div>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
              <span>Thành phẩm: {formatCount(snapshot.finished_bags_count, "túi")}</span>
              {snapshot.low_stock_alerts > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#DC2626]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {snapshot.low_stock_alerts} cảnh báo
                </span>
              )}
            </CardContent>
          </Card>
        </div>

        <AnalyticsCharts
          timeSeries={timeSeries}
          weightGroupShares={weightGroupShares}
        />

        <ReadOnlyTransactionHistory
          transactions={recentTransactions}
          anchorDate={snapshot.snapshot_date}
        />

        <div className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-3 text-center text-xs text-slate-500">
          Bảng tổng hợp chỉ đọc được đồng bộ một chiều từ máy chủ sổ gốc Windows của Admin G77.
        </div>
      </main>
    </div>
  );
}
