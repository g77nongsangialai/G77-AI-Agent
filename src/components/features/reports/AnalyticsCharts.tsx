import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCount, formatVND } from "@/lib/format";
import type {
  TimeSeriesPoint,
  WeightGroupShare,
} from "@/services/local/analyticsService";

const WEIGHT_COLORS: Record<number, string> = {
  5: "#15803D", // Xanh lá nông sản G77 (dòng chủ lực 5kg)
  2: "#B45309", // Vàng lúa chín (túi 2kg)
  1: "#0284C7", // Xanh dương nhã nhặn (túi 1kg)
};

function compactVndAxis(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}tr`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(value);
}

interface AnalyticsChartsProps {
  timeSeries: TimeSeriesPoint[];
  weightGroupShares: WeightGroupShare[];
}

export function AnalyticsCharts({
  timeSeries,
  weightGroupShares,
}: AnalyticsChartsProps) {
  const nonZeroWeights = weightGroupShares.filter((w) => w.revenue > 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Biểu đồ 1: Doanh thu vs Chi phí theo thời gian */}
      <Card className="lg:col-span-7">
        <CardHeader className="pb-2">
          <CardTitle>Doanh thu ghi nhận vs Chi phí thực chi theo thời gian</CardTitle>
          <CardDescription>
            Đối chiếu song song Doanh thu ghi nhận, Tiền thực thu và Tiền thực chi từng ngày trong kỳ
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-2">
          {timeSeries.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-xs text-slate-400">
              Chưa có dữ liệu đơn hàng hoặc giao dịch trong khoảng thời gian đã chọn.
            </div>
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={timeSeries}
                  margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    axisLine={{ stroke: "#E2E8F0" }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={compactVndAxis}
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      formatVND(Number(Array.isArray(value) ? value[0] : (value ?? 0))),
                      String(name ?? ""),
                    ]}
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#E2E8F0",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="revenue"
                    name="Doanh thu ghi nhận"
                    fill="#15803D"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="cashCollected"
                    name="Tiền thực thu"
                    fill="#0284C7"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="expense"
                    name="Tiền thực chi"
                    fill="#DC2626"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Biểu đồ 2: Tỷ trọng SKU bán chạy theo quy cách 1kg / 2kg / 5kg */}
      <Card className="lg:col-span-5">
        <CardHeader className="pb-2">
          <CardTitle>Tỷ trọng doanh thu theo quy cách (1kg / 2kg / 5kg)</CardTitle>
          <CardDescription>
            Cơ cấu bán hàng giữa các quy cách túi hút chân không PA/PE
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-2">
          {nonZeroWeights.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-xs text-slate-400">
              Chưa có đơn bán thành phẩm trong kỳ này.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroWeights}
                      dataKey="revenue"
                      nameKey="weightLabel"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {nonZeroWeights.map((entry) => (
                        <Cell
                          key={entry.weightKg}
                          fill={WEIGHT_COLORS[entry.weightKg] ?? "#15803D"}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) =>
                        formatVND(Number(Array.isArray(value) ? value[0] : (value ?? 0)))
                      }
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        borderColor: "#E2E8F0",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5 text-xs">
                {weightGroupShares.map((item) => (
                  <div
                    key={item.weightKg}
                    className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-semibold text-slate-800">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              WEIGHT_COLORS[item.weightKg] ?? "#15803D",
                          }}
                        />
                        {item.weightLabel}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {item.sharePercent}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>{formatCount(item.quantitySold, "túi")}</span>
                      <span className="font-medium text-slate-700">
                        {formatVND(item.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
