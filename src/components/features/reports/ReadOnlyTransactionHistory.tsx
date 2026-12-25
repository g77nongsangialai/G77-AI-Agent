import { useMemo, useState } from "react";
import { CalendarDays, ReceiptText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDateVN, formatVND } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SnapshotTransactionItem } from "@/types/cloud";

const DAY_MILESTONES = [1, 3, 7, 14, 30, 60, 90] as const;

type TypeFilterKey = "all" | "income" | "expense" | "advance_group" | "transfer";

const TYPE_META: Record<
  SnapshotTransactionItem["type"],
  { label: string; badgeClass: string; amountClass: string; sign: string }
> = {
  income: {
    label: "Thu tiền",
    badgeClass: "border-emerald-200 bg-emerald-50 text-[#15803D]",
    amountClass: "text-[#15803D]",
    sign: "+",
  },
  expense: {
    label: "Chi phí",
    badgeClass: "border-red-200 bg-red-50 text-[#DC2626]",
    amountClass: "text-[#DC2626]",
    sign: "-",
  },
  advance: {
    label: "Ứng tiền",
    badgeClass: "border-amber-200 bg-amber-50 text-[#B45309]",
    amountClass: "text-[#B45309]",
    sign: "-",
  },
  reimbursement: {
    label: "Hoàn ứng",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    amountClass: "text-sky-700",
    sign: "",
  },
  transfer: {
    label: "Chuyển nội bộ",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
    amountClass: "text-slate-600",
    sign: "",
  },
};

function subtractDaysIso(anchorDateIso: string, days: number): string {
  const base = new Date(`${anchorDateIso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() - Math.max(0, days - 1));
    const fy = fallback.getFullYear();
    const fm = String(fallback.getMonth() + 1).padStart(2, "0");
    const fd = String(fallback.getDate()).padStart(2, "0");
    return `${fy}-${fm}-${fd}`;
  }
  base.setDate(base.getDate() - Math.max(0, days - 1));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

interface ReadOnlyTransactionHistoryProps {
  transactions: SnapshotTransactionItem[];
  anchorDate: string;
}

export function ReadOnlyTransactionHistory({
  transactions,
  anchorDate,
}: ReadOnlyTransactionHistoryProps) {
  const [daysWindow, setDaysWindow] = useState<number>(7);
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>("all");

  const toDateIso = anchorDate.slice(0, 10);
  const fromDateIso = useMemo(
    () => subtractDaysIso(toDateIso, daysWindow),
    [toDateIso, daysWindow]
  );

  const filteredTransactions = useMemo(() => {
    return transactions
      .filter((tx) => {
        const txDay = tx.tx_date.slice(0, 10);
        if (txDay < fromDateIso || txDay > toDateIso) return false;
        if (typeFilter === "all") return true;
        if (typeFilter === "advance_group") {
          return tx.type === "advance" || tx.type === "reimbursement";
        }
        return tx.type === typeFilter;
      })
      .sort((a, b) => b.tx_date.localeCompare(a.tx_date));
  }, [transactions, fromDateIso, toDateIso, typeFilter]);

  const windowSummary = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === "income") totalIncome += tx.amount;
      if (tx.type === "expense") totalExpense += tx.amount;
    }
    return { totalIncome, totalExpense };
  }, [filteredTransactions]);

  return (
    <Card>
      <CardHeader className="border-b border-[#E2E8F0] pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ReceiptText className="h-4 w-4 text-[#15803D]" />
              <span>Lịch sử thu chi</span>
            </CardTitle>
            <CardDescription className="mt-1 flex items-center gap-1.5 tabular-nums">
              <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
              <span>
                {formatDateVN(fromDateIso)} – {formatDateVN(toDateIso)} ({daysWindow}{" "}
                ngày gần nhất)
              </span>
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div className="rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-1.5">
              <span className="text-slate-500">Tổng thu: </span>
              <strong className="text-[#15803D]">
                +{formatVND(windowSummary.totalIncome)}
              </strong>
            </div>
            <div className="rounded-md border border-red-200 bg-red-50/60 px-3 py-1.5">
              <span className="text-slate-500">Tổng chi: </span>
              <strong className="text-[#DC2626]">
                -{formatVND(windowSummary.totalExpense)}
              </strong>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        {/* Thanh trượt chọn mốc thời gian + các mốc bấm nhanh */}
        <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="readonly-tx-days-slider"
              className="text-xs font-semibold text-slate-700"
            >
              Khoảng thời gian xem
            </label>
            <span className="rounded-full bg-[#15803D]/10 px-2.5 py-0.5 text-xs font-bold text-[#15803D] tabular-nums">
              {daysWindow} ngày gần nhất
            </span>
          </div>

          <input
            id="readonly-tx-days-slider"
            type="range"
            min={1}
            max={90}
            step={1}
            value={daysWindow}
            onChange={(e) => setDaysWindow(Number(e.target.value))}
            className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#15803D]"
          />

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap gap-1.5">
              {DAY_MILESTONES.map((day) => {
                const active = daysWindow === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setDaysWindow(day)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors",
                      active
                        ? "border-[#15803D] bg-[#15803D] text-white"
                        : "border-[#E2E8F0] bg-white text-slate-600 hover:border-[#15803D] hover:text-[#15803D]"
                    )}
                  >
                    {day} ngày
                  </button>
                );
              })}
            </div>

            {/* Lọc nhanh theo loại giao dịch */}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { key: "all", label: "Tất cả" },
                  { key: "income", label: "Thu" },
                  { key: "expense", label: "Chi" },
                  { key: "advance_group", label: "Ứng / Hoàn" },
                  { key: "transfer", label: "Chuyển nội bộ" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTypeFilter(tab.key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    typeFilter === tab.key
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-200/70"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bảng lịch sử chỉ đọc */}
        {filteredTransactions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E2E8F0] px-4 py-10 text-center text-sm text-slate-500">
            Không có giao dịch nào trong {daysWindow} ngày gần nhất. Hãy kéo thanh trượt sang mốc rộng hơn hoặc bấm đồng bộ mới từ máy chủ ở nhà.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ngày</th>
                  <th className="px-4 py-3">Loại</th>
                  <th className="px-4 py-3">Danh mục &amp; Nội dung</th>
                  <th className="px-4 py-3">Tài khoản</th>
                  <th className="px-4 py-3 text-right">Số tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] bg-white">
                {filteredTransactions.map((tx) => {
                  const meta = TYPE_META[tx.type] ?? TYPE_META.expense;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600 tabular-nums">
                        <div>{formatDateVN(tx.tx_date)}</div>
                        <div className="text-xs text-slate-400">{tx.tx_code}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge
                          variant="outline"
                          className={cn("font-medium", meta.badgeClass)}
                        >
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {tx.category}
                        </div>
                        {(tx.note || tx.related_person) && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            {tx.related_person ? `${tx.related_person} • ` : ""}
                            {tx.note ?? ""}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {tx.account_name}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums",
                          meta.amountClass
                        )}
                      >
                        {meta.sign}
                        {formatVND(tx.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
