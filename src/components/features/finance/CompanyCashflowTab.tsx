import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  Landmark,
  Search,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateVN, formatVND, todayLocalYmd } from "@/lib/format";
import {
  financeService,
  getSourceAccountDelta,
  hasDestinationCredit,
} from "@/services/local/financeService";
import { cn } from "@/lib/utils";
import type { FinancialTransaction } from "@/types/domain";

type TimePreset = "all" | "today" | "7d" | "30d" | "this_month" | "last_month" | "custom";
type FlowFilter = "all" | "in" | "out";

function shiftDaysYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getPresetRange(preset: TimePreset): { from: string; to: string } {
  const today = todayLocalYmd();
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: shiftDaysYmd(today, -6), to: today };
  if (preset === "30d") return { from: shiftDaysYmd(today, -29), to: today };
  if (preset === "this_month") {
    const [y, m] = today.split("-");
    return { from: `${y}-${m}-01`, to: today };
  }
  if (preset === "last_month") {
    const [y, m] = today.split("-").map(Number);
    const firstOfLastMonth = new Date(y, m - 2, 1);
    const lastOfLastMonth = new Date(y, m - 1, 0);
    const fmt = (dt: Date) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    return { from: fmt(firstOfLastMonth), to: fmt(lastOfLastMonth) };
  }
  return { from: "", to: "" };
}

interface CompanyLedgerRow {
  tx: FinancialTransaction;
  accountLabel: string;
  direction: "in" | "out" | "internal";
  delta: number;
  typeLabel: string;
  subDetail: string | null;
}

const TIME_PRESETS: Array<{ key: TimePreset; label: string }> = [
  { key: "today", label: "Hôm nay" },
  { key: "7d", label: "7 ngày" },
  { key: "30d", label: "30 ngày" },
  { key: "this_month", label: "Tháng này" },
  { key: "last_month", label: "Tháng trước" },
  { key: "all", label: "Tất cả" },
];

export function CompanyCashflowTab() {
  const [timePreset, setTimePreset] = useState<TimePreset>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState<string>("all");
  const [flowFilter, setFlowFilter] = useState<FlowFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });

  const { data: allTransactions = [] } = useQuery({
    queryKey: ["finance", "transactions"],
    queryFn: () => financeService.listTransactions(),
  });

  const companyAccounts = useMemo(
    () => accounts.filter((a) => a.owner_type !== "staff"),
    [accounts]
  );

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const targetAccountIds = useMemo(() => {
    if (selectedAccountId === "all") {
      return new Set(companyAccounts.map((a) => a.id));
    }
    return new Set([selectedAccountId]);
  }, [companyAccounts, selectedAccountId]);

  const currentCompanyBalance = useMemo(() => {
    if (selectedAccountId === "all") {
      return companyAccounts.reduce((sum, a) => sum + a.current_balance, 0);
    }
    return accountById.get(selectedAccountId)?.current_balance ?? 0;
  }, [companyAccounts, selectedAccountId, accountById]);

  const applyPreset = (preset: TimePreset) => {
    setTimePreset(preset);
    const range = getPresetRange(preset);
    setFromDate(range.from);
    setToDate(range.to);
  };

  // Tổng hợp tất cả giao dịch liên quan tới Tài khoản công ty đang chọn
  const ledgerRows = useMemo<CompanyLedgerRow[]>(() => {
    const q = searchTerm.trim().toLowerCase();
    const rows: CompanyLedgerRow[] = [];

    for (const tx of allTransactions) {
      if (tx.is_confirmed !== 1) continue;
      if (fromDate && tx.tx_date < fromDate) continue;
      if (toDate && tx.tx_date > toDate) continue;

      const srcInScope = targetAccountIds.has(tx.account_id);
      const destCredit = hasDestinationCredit(tx.type, tx.reference_type);
      const destInScope =
        destCredit && Boolean(tx.to_account_id) && targetAccountIds.has(tx.to_account_id!);

      if (!srcInScope && !destInScope) continue;

      const srcAcc = accountById.get(tx.account_id);
      const destAcc = tx.to_account_id ? accountById.get(tx.to_account_id) : undefined;

      let delta = 0;
      if (srcInScope) {
        delta += getSourceAccountDelta(tx.type, tx.amount, tx.reference_type);
      }
      if (destInScope) {
        delta += tx.amount;
      }

      let direction: "in" | "out" | "internal";
      let accountLabel = "";
      let typeLabel = "";
      let subDetail: string | null = null;

      if (srcInScope && destInScope && tx.type === "transfer") {
        direction = "internal";
        accountLabel = `${srcAcc?.code ?? "—"} → ${destAcc?.code ?? "—"}`;
        typeLabel = "Chuyển nội bộ công ty";
        subDetail = `Chuyển giữa 2 TK công ty (${srcAcc?.name ?? ""} → ${destAcc?.name ?? ""})`;
      } else if (delta > 0) {
        direction = "in";
        const activeAcc = destInScope ? destAcc : srcAcc;
        accountLabel = activeAcc ? `${activeAcc.code} — ${activeAcc.name}` : "TK công ty";
        if (tx.type === "income") {
          typeLabel = "Thực thu";
        } else if (tx.type === "transfer") {
          typeLabel = "Nhận chuyển khoản";
          if (srcAcc) subDetail = `Từ TK: ${srcAcc.code} — ${srcAcc.name}`;
        } else {
          typeLabel = "Hoàn ứng về quỹ";
          if (tx.related_person) subDetail = `Người nộp: ${tx.related_person}`;
        }
      } else {
        direction = "out";
        accountLabel = srcAcc ? `${srcAcc.code} — ${srcAcc.name}` : "TK công ty";
        if (tx.type === "expense") {
          typeLabel = "Thực chi";
        } else if (
          tx.type === "reimbursement" &&
          tx.reference_type === "shop_repay_staff"
        ) {
          typeLabel = "Trả chi hộ NV";
          subDetail = destAcc
            ? `Chuyển trả sang TK NV: ${destAcc.name}`
            : tx.related_person
              ? `Trả cho: ${tx.related_person}`
              : null;
        } else if (tx.type === "transfer") {
          typeLabel = "Chuyển ra ngoài";
          if (destAcc) subDetail = `Sang TK: ${destAcc.code} — ${destAcc.name}`;
        } else {
          typeLabel = "Chi tạm ứng";
          if (tx.related_person) subDetail = `Nhân viên: ${tx.related_person}`;
        }
      }

      if (flowFilter === "in" && direction !== "in") continue;
      if (flowFilter === "out" && direction !== "out") continue;

      if (q) {
        const haystack = [
          tx.tx_code,
          tx.category,
          tx.note ?? "",
          tx.related_person ?? "",
          accountLabel,
          typeLabel,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) continue;
      }

      rows.push({
        tx,
        accountLabel,
        direction,
        delta,
        typeLabel,
        subDetail,
      });
    }

    return rows;
  }, [
    allTransactions,
    fromDate,
    toDate,
    targetAccountIds,
    accountById,
    flowFilter,
    searchTerm,
  ]);

  const summary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let countIn = 0;
    let countOut = 0;

    for (const row of ledgerRows) {
      if (row.direction === "in") {
        totalIn += row.delta;
        countIn += 1;
      } else if (row.direction === "out") {
        totalOut += Math.abs(row.delta);
        countOut += 1;
      }
    }

    return {
      totalIn,
      totalOut,
      net: totalIn - totalOut,
      countIn,
      countOut,
    };
  }, [ledgerRows]);

  return (
    <div className="space-y-6">
      {/* 3 thẻ tổng quan Thu / Chi / Chênh lệch của Tài khoản công ty */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
              <ArrowDownLeft className="h-4 w-4 text-[#15803D]" />
              Tổng thu vào TK công ty
            </CardDescription>
            <div className="text-2xl font-bold text-[#15803D] tabular-nums">
              +{formatVND(summary.totalIn)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 tabular-nums">
            {summary.countIn} khoản thu trong khoảng thời gian đã chọn
          </CardContent>
        </Card>

        <Card className="border-red-200 bg-red-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-red-700">
              <ArrowUpRight className="h-4 w-4 text-[#DC2626]" />
              Tổng chi từ TK công ty
            </CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              -{formatVND(summary.totalOut)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 tabular-nums">
            {summary.countOut} khoản chi / trả chi hộ trong kỳ
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-slate-50/60">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Wallet className="h-4 w-4 text-[#15803D]" />
              Chênh lệch Thu - Chi trong kỳ
            </CardDescription>
            <div
              className={cn(
                "text-2xl font-bold tabular-nums",
                summary.net >= 0 ? "text-[#15803D]" : "text-[#DC2626]"
              )}
            >
              {summary.net >= 0 ? "+" : ""}
              {formatVND(summary.net)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 tabular-nums">
            Số dư hiện tại:{" "}
            <strong
              className={
                currentCompanyBalance < 0 ? "text-[#DC2626]" : "text-slate-900"
              }
            >
              {formatVND(currentCompanyBalance)}
            </strong>
          </CardContent>
        </Card>
      </div>

      {/* Bộ lọc mốc thời gian, chọn TK công ty, loại Thu/Chi & tìm kiếm */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                <Calendar className="h-3.5 w-3.5 text-[#15803D]" />
                Mốc thời gian:
              </span>
              {TIME_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyPreset(p.key)}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                    timePreset === p.key
                      ? "border-[#15803D] bg-[#15803D] text-white"
                      : "border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFlowFilter("all")}
                className={cn(
                  "rounded px-2.5 py-1.5 font-semibold transition-colors",
                  flowFilter === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => setFlowFilter("in")}
                className={cn(
                  "rounded px-2.5 py-1.5 font-semibold transition-colors",
                  flowFilter === "in"
                    ? "bg-[#15803D] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Khoản Thu
              </button>
              <button
                type="button"
                onClick={() => setFlowFilter("out")}
                className={cn(
                  "rounded px-2.5 py-1.5 font-semibold transition-colors",
                  flowFilter === "out"
                    ? "bg-[#DC2626] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Khoản Chi
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Tài khoản công ty
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-xs text-slate-900"
              >
                <option value="all">
                  Tất cả TK công ty ({companyAccounts.length})
                </option>
                {companyAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Từ ngày
              </label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setTimePreset("custom");
                }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Đến ngày
              </label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setTimePreset("custom");
                }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Tìm kiếm khoản thu chi
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Mã phiếu, danh mục, nội dung..."
                  className="pl-8 text-xs"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bảng chi tiết thu chi Tài khoản công ty */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="h-4 w-4 text-[#15803D]" />
                Sổ thu chi Tài khoản công ty ({ledgerRows.length} giao dịch)
              </CardTitle>
              <CardDescription className="text-xs">
                Chỉ hiển thị các khoản thu, chi, chuyển khoản và hoàn trả chi hộ phát sinh trên tài khoản phân loại &quot;Tài khoản công ty&quot;.
              </CardDescription>
            </div>
            {companyAccounts.length === 0 && (
              <Badge variant="danger">
                Chưa có tài khoản công ty nào
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Ngày &amp; Mã phiếu</th>
                <th className="px-4 py-3 font-semibold">Tài khoản công ty</th>
                <th className="px-4 py-3 font-semibold">Loại giao dịch</th>
                <th className="px-4 py-3 font-semibold">Danh mục &amp; Nội dung</th>
                <th className="px-4 py-3 font-semibold text-right">Số tiền</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {ledgerRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center text-sm text-slate-400"
                  >
                    Không có khoản thu chi nào của tài khoản công ty trong mốc thời gian này.
                  </td>
                </tr>
              ) : (
                ledgerRows.map((row) => (
                  <tr
                    key={row.tx.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                      <div className="font-medium text-slate-800">
                        {formatDateVN(row.tx.tx_date)}
                      </div>
                      <div className="font-mono text-xs text-slate-400">
                        {row.tx.tx_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div className="inline-flex items-center gap-1.5 font-medium">
                        <Landmark className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{row.accountLabel}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge
                        variant={
                          row.direction === "in"
                            ? "default"
                            : row.direction === "out"
                              ? "danger"
                              : "secondary"
                        }
                      >
                        {row.typeLabel}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">
                        {row.tx.note || row.tx.category}
                      </div>
                      <div className="text-xs text-slate-400">
                        {row.tx.note ? row.tx.category : null}
                        {row.tx.note && row.subDetail ? " • " : null}
                        {row.subDetail}
                      </div>
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums",
                        row.direction === "in"
                          ? "text-[#15803D]"
                          : row.direction === "out"
                            ? "text-[#DC2626]"
                            : "text-slate-500"
                      )}
                    >
                      {row.direction === "in"
                        ? `+${formatVND(row.delta)}`
                        : row.direction === "out"
                          ? `-${formatVND(Math.abs(row.delta))}`
                          : formatVND(row.tx.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
