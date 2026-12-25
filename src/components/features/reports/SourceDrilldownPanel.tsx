import { FileSearch, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatVND } from "@/lib/format";
import type { OrderSourceRecord } from "@/services/local/analyticsService";
import type { FinancialTransaction, FinancialTxType } from "@/types/domain";

const TX_TYPE_LABELS: Record<FinancialTxType, string> = {
  income: "Thực thu",
  expense: "Thực chi",
  transfer: "Chuyển nội bộ",
  advance: "Chi hộ / Tạm ứng",
  reimbursement: "Hoàn ứng",
};

export type DrilldownSelection =
  | {
      kind: "orders";
      title: string;
      subtitle: string;
      records: OrderSourceRecord[];
    }
  | {
      kind: "transactions";
      title: string;
      subtitle: string;
      records: FinancialTransaction[];
    };

interface SourceDrilldownPanelProps {
  selection: DrilldownSelection | null;
  onClose: () => void;
}

export function SourceDrilldownPanel({
  selection,
  onClose,
}: SourceDrilldownPanelProps) {
  if (!selection) return null;

  return (
    <Card className="border-[#15803D]/40 bg-emerald-50/20">
      <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E2E8F0] pb-3.5">
        <div className="flex items-center gap-2">
          <FileSearch className="h-4 w-4 text-[#15803D]" />
          <div>
            <CardTitle>{selection.title}</CardTitle>
            <CardDescription className="mt-0.5">
              {selection.subtitle}
            </CardDescription>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          className="print:hidden"
        >
          <X className="h-3.5 w-3.5" />
          <span>Đóng truy ngược</span>
        </Button>
      </CardHeader>

      <CardContent className="p-0 overflow-x-auto">
        {selection.kind === "orders" ? (
          selection.records.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              Không có đơn hàng nguồn trong bộ lọc hiện tại.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Mã đơn &amp; Ngày</th>
                  <th className="px-4 py-2.5 font-semibold">Khách hàng</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Doanh thu</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Giá vốn COGS</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Lãi gộp</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Thực thu / Nợ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] bg-white">
                {selection.records.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-semibold text-slate-800">
                        {ord.order_code}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {ord.order_date}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      <div className="font-medium">{ord.customer_name}</div>
                      {ord.note && (
                        <div className="text-[11px] text-slate-400">
                          {ord.note}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatVND(ord.total_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                      {formatVND(ord.cogs)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#15803D] tabular-nums">
                      {formatVND(ord.gross_profit)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <div className="text-slate-700">
                        Thu: {formatVND(ord.paid_amount)}
                      </div>
                      {ord.debt_amount > 0 && (
                        <div className="font-semibold text-[#DC2626]">
                          Nợ: {formatVND(ord.debt_amount)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : selection.records.length === 0 ? (
          <div className="p-5 text-xs text-slate-500">
            Không có phiếu thu/chi nguồn trong bộ lọc hiện tại.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Mã phiếu &amp; Ngày</th>
                <th className="px-4 py-2.5 font-semibold">Loại</th>
                <th className="px-4 py-2.5 font-semibold">Danh mục &amp; Ghi chú</th>
                <th className="px-4 py-2.5 font-semibold text-right">Số tiền</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] bg-white">
              {selection.records.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-semibold text-slate-800">
                      {tx.tx_code}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {tx.tx_date}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge
                      variant={
                        tx.type === "income"
                          ? "default"
                          : tx.type === "expense"
                            ? "danger"
                            : "secondary"
                      }
                    >
                      {TX_TYPE_LABELS[tx.type] ?? tx.type}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    <div className="font-medium">{tx.category}</div>
                    {tx.note && (
                      <div className="text-[11px] text-slate-400">{tx.note}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                    {formatVND(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
