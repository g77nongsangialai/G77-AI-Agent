import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Inbox,
  Landmark,
  PackageCheck,
  Scale,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCount, formatKg, formatVND } from "@/lib/format";
import { inboxService } from "@/services/cloud/inboxService";
import {
  analyticsService,
  dashboardService,
  resolveDateRange,
} from "@/services/local";
import { useAppStore } from "@/store/useAppStore";

export function DashboardOverview() {
  const quickSearch = useAppStore((s) => s.quickSearch);
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);

  const { data: summary, isLoading } = useQuery({
    queryKey: ["dashboard-overview"],
    queryFn: () => dashboardService.getOverviewSummary(),
  });

  const { data: pendingEntries = [] } = useQuery({
    queryKey: ["cloud-inbox", "pending"],
    queryFn: () => inboxService.listPendingEntries(),
  });

  const { data: monthAnalytics } = useQuery({
    queryKey: ["dashboard-mini-chart"],
    queryFn: () => analyticsService.getReport(resolveDateRange("month")),
  });

  if (isLoading || !summary) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-lg border border-[#E2E8F0] bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  const normalizedQuery = quickSearch.trim().toLowerCase();
  const filteredTransactions = summary.recentTransactions.filter((tx) => {
    if (!normalizedQuery) return true;
    return (
      tx.tx_code.toLowerCase().includes(normalizedQuery) ||
      tx.category.toLowerCase().includes(normalizedQuery) ||
      (tx.note ?? "").toLowerCase().includes(normalizedQuery) ||
      (tx.related_person ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  const filteredOrders = summary.recentOrders.filter((ord) => {
    if (!normalizedQuery) return true;
    return (
      ord.order_code.toLowerCase().includes(normalizedQuery) ||
      (ord.note ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  const filteredBatches = summary.riceBatches.filter((batch) => {
    if (!normalizedQuery) return true;
    return (
      batch.batch_code.toLowerCase().includes(normalizedQuery) ||
      batch.rice_type.toLowerCase().includes(normalizedQuery) ||
      batch.supplier.toLowerCase().includes(normalizedQuery)
    );
  });

  const totalAlerts =
    summary.lowStockPackaging.length + summary.lowStockSkus.length;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Header gọn gàng */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Tổng quan kinh doanh
        </h1>

        {pendingEntries.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveRoute("inbox")}
            className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-[#D97706] transition-colors hover:bg-amber-100/70"
          >
            <Inbox className="h-4 w-4" />
            <span>
              <strong className="tabular-nums">{pendingEntries.length}</strong>{" "}
              mục từ điện thoại chờ duyệt
            </span>
          </button>
        )}
      </div>

      {/* 4 KPI Cards tối giản: Tên chỉ số + 1 số chính + 1 dòng phụ ngắn */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        <Card className="p-6">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500">
            <span>Tổng quỹ hiện có</span>
            <Landmark className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {formatVND(summary.totalAccountBalance)}
          </div>
          <p className="mt-2 truncate text-sm text-slate-500 tabular-nums">
            {summary.accounts.length} tài khoản tiền mặt &amp; ngân hàng
          </p>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500">
            <span>Doanh thu ghi nhận</span>
            <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 text-2xl font-bold text-[#15803D] tabular-nums">
            {formatVND(summary.recognizedRevenue)}
          </div>
          <p className="mt-2 truncate text-sm text-slate-500 tabular-nums">
            Đã thu {formatVND(summary.cashCollected)} • Nợ{" "}
            <span className="font-semibold text-[#DC2626]">
              {formatVND(summary.totalReceivables)}
            </span>
          </p>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500">
            <span>Tổng tiền thực chi</span>
            <ArrowLeftRight className="h-4 w-4 text-[#B45309]" />
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {formatVND(summary.cashDisbursed)}
          </div>
          <p className="mt-2 truncate text-sm text-slate-500 tabular-nums">
            Nhân viên tạm ứng: {formatVND(summary.staffAdvanceOutstanding)}
          </p>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500">
            <span>Tồn kho gạo xá</span>
            <Scale className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {formatKg(summary.rawRiceRemainingKg)}
          </div>
          <p className="mt-2 truncate text-sm text-slate-500 tabular-nums">
            Thành phẩm sẵn bán: {formatCount(summary.finishedBagsCount, "túi")}
          </p>
        </Card>
      </div>

      {/* Cảnh báo tồn kho thấp */}
      {totalAlerts > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50/70 px-5 py-3.5 text-sm">
          <div className="flex items-center gap-2.5 text-[#DC2626]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <div>
              <span className="font-semibold">Sắp hết tồn kho: </span>
              {summary.lowStockPackaging.map((p) => (
                <span key={p.id} className="mr-3 tabular-nums">
                  {p.sku_code} còn <strong>{p.quantity_on_hand}</strong> túi
                </span>
              ))}
              {summary.lowStockSkus.map((s) => (
                <span key={s.id} className="mr-3 tabular-nums">
                  {s.sku_code} còn <strong>{s.stock_quantity}</strong> túi
                </span>
              ))}
            </div>
          </div>
          <Badge variant="danger">{totalAlerts} cảnh báo</Badge>
        </div>
      )}

      {/* Biểu đồ dòng tiền gọn nhẹ */}
      {monthAnalytics && monthAnalytics.timeSeries.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="text-base">
                Doanh thu &amp; Dòng tiền ({monthAnalytics.range.label})
              </CardTitle>
              <CardDescription className="mt-1 text-sm">
                So sánh doanh thu, tiền thực thu và tiền thực chi theo ngày
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute("reports")}
              className="text-sm font-semibold text-[#15803D] hover:underline"
            >
              Xem báo cáo chi tiết →
            </button>
          </CardHeader>
          <CardContent className="pt-3">
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthAnalytics.timeSeries}
                  margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: "#64748B" }}
                    axisLine={{ stroke: "#E2E8F0" }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) =>
                      Math.abs(v) >= 1_000_000
                        ? `${(v / 1_000_000).toFixed(1)}tr`
                        : `${Math.round(v / 1_000)}k`
                    }
                    tick={{ fontSize: 12, fill: "#64748B" }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      formatVND(
                        Number(Array.isArray(value) ? value[0] : (value ?? 0))
                      ),
                      String(name ?? ""),
                    ]}
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#E2E8F0",
                      borderRadius: "8px",
                      fontSize: "13px",
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    name="Doanh thu"
                    fill="#15803D"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="cashCollected"
                    name="Thực thu"
                    fill="#0284C7"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="expense"
                    name="Thực chi"
                    fill="#DC2626"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Bảng giao dịch gần đây & Đơn hàng + Lô gạo (cỡ chữ text-sm thoáng mắt) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E2E8F0] pb-4">
            <CardTitle className="text-base">Giao dịch gần đây</CardTitle>
            <button
              type="button"
              onClick={() => setActiveRoute("finance")}
              className="text-sm font-medium text-[#15803D] hover:underline"
            >
              Xem tất cả →
            </button>
          </CardHeader>
          <CardContent className="p-0">
            {filteredTransactions.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                Chưa có giao dịch nào.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {filteredTransactions.slice(0, 6).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-4 px-6 py-4 text-sm hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-800">
                          {tx.tx_code}
                        </span>
                        <TxTypeBadge type={tx.type} />
                        {tx.related_person && (
                          <Badge variant="outline">{tx.related_person}</Badge>
                        )}
                      </div>
                      <p className="mt-1 truncate text-slate-600">
                        {tx.note || tx.category}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-semibold text-slate-900">
                        {tx.type === "income"
                          ? "+"
                          : tx.type === "expense"
                            ? "-"
                            : ""}
                        {formatVND(tx.amount)}
                      </div>
                      <div className="text-xs text-slate-400">{tx.tx_date}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E2E8F0] pb-4">
              <CardTitle className="text-base">Đơn hàng gần đây</CardTitle>
              <button
                type="button"
                onClick={() => setActiveRoute("sales")}
                className="text-sm font-medium text-[#15803D] hover:underline"
              >
                Quản lý đơn →
              </button>
            </CardHeader>
            <CardContent className="p-0">
              {filteredOrders.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400">
                  Chưa có đơn hàng nào.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0]">
                  {filteredOrders.slice(0, 4).map((ord) => (
                    <div
                      key={ord.id}
                      className="flex items-center justify-between gap-3 px-6 py-3.5 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-800">
                            {ord.order_code}
                          </span>
                          <OrderStatusBadge status={ord.payment_status} />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {ord.note || ord.order_date}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatVND(ord.total_amount)}
                        </div>
                        {ord.debt_amount > 0 ? (
                          <div className="text-xs font-medium text-[#DC2626]">
                            Nợ: {formatVND(ord.debt_amount)}
                          </div>
                        ) : (
                          <div className="text-xs text-[#15803D]">Đã thu đủ</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E2E8F0] pb-4">
              <div className="flex items-center gap-2">
                <PackageCheck className="h-4 w-4 text-[#15803D]" />
                <CardTitle className="text-base">Lô gạo trong kho</CardTitle>
              </div>
              <button
                type="button"
                onClick={() => setActiveRoute("inventory")}
                className="text-sm font-medium text-[#15803D] hover:underline"
              >
                Mở kho →
              </button>
            </CardHeader>
            <CardContent className="p-0">
              {filteredBatches.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400">
                  Chưa có lô gạo trong kho.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0]">
                  {filteredBatches.slice(0, 4).map((batch) => (
                    <div key={batch.id} className="px-6 py-3.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {batch.rice_type}
                        </span>
                        <span className="font-semibold text-[#15803D] tabular-nums">
                          Còn {formatKg(batch.remaining_weight_kg)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                        <span>
                          {batch.batch_code} •{" "}
                          <strong className="tabular-nums">
                            {formatVND(batch.cost_per_kg)}/kg
                          </strong>
                        </span>
                        <span>
                          {batch.payment_status === "paid"
                            ? "Đã thanh toán"
                            : "Còn nợ NCC"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function TxTypeBadge({
  type,
}: {
  type: "income" | "expense" | "transfer" | "advance" | "reimbursement";
}) {
  switch (type) {
    case "income":
      return <Badge variant="default">Thực thu</Badge>;
    case "expense":
      return <Badge variant="danger">Thực chi</Badge>;
    case "transfer":
      return <Badge variant="secondary">Chuyển nội bộ</Badge>;
    case "advance":
      return <Badge variant="pending">Tạm ứng</Badge>;
    case "reimbursement":
      return <Badge variant="harvest">Hoàn ứng</Badge>;
  }
}

function OrderStatusBadge({
  status,
}: {
  status: "paid" | "partial" | "pending";
}) {
  switch (status) {
    case "paid":
      return <Badge variant="default">Đã thu đủ</Badge>;
    case "partial":
      return <Badge variant="pending">Thu 1 phần</Badge>;
    case "pending":
      return <Badge variant="danger">Chưa thu</Badge>;
  }
}
