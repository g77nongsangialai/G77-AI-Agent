import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Landmark,
  ReceiptText,
  UserCheck,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { SEED_IDS } from "@/db/seed";
import { formatDateVN, formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import {
  financeService,
  hasDestinationCredit,
  type StaffAdvanceSummary,
} from "@/services/local/financeService";
import { cn } from "@/lib/utils";
import type { FinancialTransaction } from "@/types/domain";

export function AdvancesTab() {
  const queryClient = useQueryClient();
  const [settlingPerson, setSettlingPerson] =
    useState<StaffAdvanceSummary | null>(null);
  const [reimburseAmount, setReimburseAmount] = useState("");
  const [sourceCompanyAccountId, setSourceCompanyAccountId] = useState("");
  const [destStaffAccountId, setDestStaffAccountId] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const { data: debtOverview } = useQuery({
    queryKey: ["finance", "debt-overview"],
    queryFn: () => financeService.getDebtOverview(),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });

  const { data: allTransactions = [] } = useQuery({
    queryKey: ["finance", "transactions"],
    queryFn: () => financeService.listTransactions(),
  });

  const getTransactionsForStaff = (
    item: StaffAdvanceSummary
  ): FinancialTransaction[] => {
    if (item.staff_account_id) {
      return allTransactions.filter(
        (tx) =>
          tx.is_confirmed === 1 &&
          (tx.account_id === item.staff_account_id ||
            tx.to_account_id === item.staff_account_id)
      );
    }
    const targetName = item.related_person.trim().toLowerCase();
    return allTransactions.filter(
      (tx) =>
        tx.is_confirmed === 1 &&
        (tx.type === "advance" || tx.type === "reimbursement") &&
        (tx.related_person ?? "").trim().toLowerCase() === targetName
    );
  };

  const activeAccounts = accounts.filter((a) => a.is_active === 1);
  const companyAccounts = activeAccounts.filter(
    (a) => a.owner_type !== "staff"
  );
  const staffAccounts = activeAccounts.filter(
    (a) => a.owner_type === "staff"
  );
  const totalCompanyBalance = companyAccounts.reduce(
    (s, a) => s + a.current_balance,
    0
  );

  const summaries = debtOverview?.staffSummaries ?? [];
  const debtCustomers = debtOverview?.debtCustomers ?? [];

  const selectedSourceId = companyAccounts.some(
    (a) => a.id === sourceCompanyAccountId
  )
    ? sourceCompanyAccountId
    : companyAccounts[0]?.id || "";

  const selectedDestId = staffAccounts.some((a) => a.id === destStaffAccountId)
    ? destStaffAccountId
    : settlingPerson?.staff_account_id || staffAccounts[0]?.id || "";

  const settleMutation = useMutation({
    mutationFn: () => {
      if (!settlingPerson) throw new Error("Chưa chọn nhân viên.");
      return financeService.createTransaction({
        type: "reimbursement",
        account_id: selectedSourceId,
        to_account_id: selectedDestId,
        category_id: SEED_IDS.CAT_STAFF_ADVANCE,
        category: "Shop trả lại tiền chi hộ",
        amount: Number(reimburseAmount),
        related_person: settlingPerson.related_person,
        reference_type: "shop_repay_staff",
        tx_date: todayLocalYmd(),
        note: `Shop trả lại tiền chi hộ cho ${settlingPerson.related_person}`,
      });
    },
    onSuccess: (tx) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setFeedback({
        type: "success",
        message: `Đã chuyển trả ${formatVND(tx.amount)} cho ${tx.related_person} (phiếu ${tx.tx_code}).`,
      });
      setSettlingPerson(null);
      setReimburseAmount("");
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  return (
    <div className="space-y-6">
      {/* 3 thẻ tổng quan: Nhìn vào biết ngay ai đang thiếu tiền */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border-red-200 bg-red-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-red-700">
              <UserCheck className="h-4 w-4" />
              Shop đang thiếu nhân viên
            </CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              {formatVND(debtOverview?.totalShopOwesStaff ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            Tổng số tiền âm trên các Tài khoản nhân viên đã chi hộ
          </CardContent>
        </Card>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
              <Users className="h-4 w-4" />
              Khách hàng còn nợ tiền gạo
            </CardDescription>
            <div className="text-2xl font-bold text-[#15803D] tabular-nums">
              {formatVND(debtOverview?.totalCustomersOweShop ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            Tổng công nợ từ {debtCustomers.length} khách hàng chưa thanh toán đủ
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-slate-50/60">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Landmark className="h-4 w-4 text-[#15803D]" />
              Số dư Tài khoản công ty
            </CardDescription>
            <div
              className={`text-2xl font-bold tabular-nums ${
                totalCompanyBalance < 0 ? "text-[#DC2626]" : "text-slate-900"
              }`}
            >
              {formatVND(totalCompanyBalance)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            Nguồn quỹ công ty dùng để hoàn trả chi hộ cho nhân viên
          </CardContent>
        </Card>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
              : "border-red-200 bg-red-50 text-[#DC2626]"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Form hoàn trả chi hộ 2 tài khoản: Nguồn (Công ty) -> Đích (Nhân viên) */}
      {settlingPerson && (
        <Card className="border-amber-300 bg-amber-50/50">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm text-[#B45309]">
              Shop trả lại tiền chi hộ cho: {settlingPerson.related_person}
            </CardTitle>
            <CardDescription className="tabular-nums">
              Shop đang thiếu:{" "}
              <strong className="text-[#DC2626]">
                {formatVND(settlingPerson.shop_owes_staff)}
              </strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Số tiền hoàn trả (VNĐ) *
              </label>
              <CurrencyInput
                value={reimburseAmount}
                onValueChange={setReimburseAmount}
                placeholder="VD: 40.000"
                className="w-40 bg-white font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Tài khoản nguồn (Công ty) *
              </label>
              <select
                value={selectedSourceId}
                onChange={(e) => setSourceCompanyAccountId(e.target.value)}
                className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                {companyAccounts.length === 0 ? (
                  <option value="">-- Chưa có TK Công ty --</option>
                ) : (
                  companyAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Tài khoản đích (Nhân viên) *
              </label>
              <select
                value={selectedDestId}
                onChange={(e) => setDestStaffAccountId(e.target.value)}
                className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                {staffAccounts.length === 0 ? (
                  <option value="">-- Chưa có TK Nhân viên --</option>
                ) : (
                  staffAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                    </option>
                  ))
                )}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => settleMutation.mutate()}
              disabled={
                settleMutation.isPending ||
                !selectedSourceId ||
                !selectedDestId
              }
            >
              Xác nhận đã trả tiền
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSettlingPerson(null)}
            >
              Hủy
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Bảng 1: Nhân viên chi hộ / Tài khoản nhân viên đang thiếu tiền */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#DC2626]" />
            Theo dõi Nhân viên chi hộ (Shop đang thiếu ai)
          </CardTitle>
          <CardDescription>
            Tổng hợp trực tiếp từ các tài khoản phân loại &quot;Tài khoản nhân viên&quot;. Bấm vào từng nhân viên để xem chi tiết giao dịch đối soát.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Tài khoản nhân viên</th>
                <th className="px-4 py-3 font-semibold text-right">
                  Shop đang thiếu NV
                </th>
                <th className="px-4 py-3 font-semibold text-right">
                  Trạng thái
                </th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {summaries.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    Chưa có tài khoản nhân viên hoặc khoản chi hộ nào. Hãy phân loại &quot;Tài khoản nhân viên&quot; ở tab Tài khoản &amp; Danh mục.
                  </td>
                </tr>
              ) : (
                summaries.map((item) => {
                  const rowKey = item.staff_account_id || item.related_person;
                  const isExpanded = expandedKey === rowKey;
                  const staffTxs = getTransactionsForStaff(item);

                  return (
                    <Fragment key={rowKey}>
                      <tr
                        onClick={() =>
                          setExpandedKey((prev) =>
                            prev === rowKey ? null : rowKey
                          )
                        }
                        className={cn(
                          "cursor-pointer select-none transition-colors duration-200",
                          isExpanded
                            ? "bg-emerald-50/50"
                            : "hover:bg-slate-50/80"
                        )}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={cn(
                                "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors duration-200",
                                isExpanded
                                  ? "border-[#15803D]/30 bg-[#15803D]/10 text-[#15803D]"
                                  : "border-[#E2E8F0] bg-[#F8FAFC] text-slate-400"
                              )}
                            >
                              <ChevronDown
                                className={cn(
                                  "h-3.5 w-3.5 transition-transform duration-300 ease-out",
                                  isExpanded && "rotate-180"
                                )}
                              />
                            </span>
                            <div>
                              <div className="font-semibold text-slate-900">
                                {item.related_person}
                              </div>
                              <div className="text-xs text-slate-400 tabular-nums">
                                {item.staff_account_code
                                  ? `${item.staff_account_code} • `
                                  : ""}
                                {item.tx_count} giao dịch • Gần nhất:{" "}
                                {formatDateVN(item.last_tx_date)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          {item.shop_owes_staff > 0 ? (
                            <span className="text-[#DC2626]">
                              {formatVND(item.shop_owes_staff)}
                            </span>
                          ) : (
                            <span className="text-slate-400">0 đ</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {item.shop_owes_staff > 0 ? (
                            <Badge variant="danger">Cần trả cho NV</Badge>
                          ) : (
                            <Badge variant="default">Đã tất toán</Badge>
                          )}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {item.shop_owes_staff > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setSettlingPerson(item);
                                setReimburseAmount(
                                  String(item.shop_owes_staff)
                                );
                                if (item.staff_account_id) {
                                  setDestStaffAccountId(item.staff_account_id);
                                }
                              }}
                            >
                              Trả tiền
                            </Button>
                          )}
                        </td>
                      </tr>

                      {/* Hàng mở rộng danh sách giao dịch với animation mượt */}
                      <tr className="bg-[#F8FAFC]/80">
                        <td colSpan={4} className="p-0 border-0">
                          <div
                            className={cn(
                              "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
                              isExpanded
                                ? "grid-rows-[1fr] opacity-100"
                                : "grid-rows-[0fr] opacity-0"
                            )}
                          >
                            <div className="overflow-hidden">
                              <div className="border-t border-[#E2E8F0] px-6 py-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                                    <ReceiptText className="h-3.5 w-3.5 text-[#15803D]" />
                                    <span>
                                      Chi tiết giao dịch của {item.related_person} ({staffTxs.length} phiếu)
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                                    <span className="text-slate-500">
                                      Đã chi hộ:{" "}
                                      <strong className="text-[#DC2626]">
                                        {formatVND(item.total_staff_paid)}
                                      </strong>
                                    </span>
                                    <span className="text-slate-500">
                                      Shop đã trả:{" "}
                                      <strong className="text-[#15803D]">
                                        {formatVND(item.total_shop_repaid)}
                                      </strong>
                                    </span>
                                  </div>
                                </div>

                                {staffTxs.length === 0 ? (
                                  <div className="rounded-lg border border-dashed border-[#E2E8F0] bg-white px-4 py-5 text-center text-xs text-slate-400">
                                    Tài khoản nhân viên này chưa phát sinh giao dịch nào.
                                  </div>
                                ) : (
                                  <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
                                    <table className="w-full text-left text-xs">
                                      <thead className="border-b border-[#E2E8F0] bg-slate-50 text-slate-500">
                                        <tr>
                                          <th className="px-3.5 py-2.5 font-semibold">
                                            Ngày &amp; Mã phiếu
                                          </th>
                                          <th className="px-3.5 py-2.5 font-semibold">
                                            Loại giao dịch
                                          </th>
                                          <th className="px-3.5 py-2.5 font-semibold">
                                            Nội dung / Ghi chú
                                          </th>
                                          <th className="px-3.5 py-2.5 font-semibold text-right">
                                            Biến động TK
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[#E2E8F0]">
                                        {staffTxs.map((tx) => {
                                          const isCreditToStaff =
                                            (item.staff_account_id &&
                                              tx.to_account_id ===
                                                item.staff_account_id &&
                                              hasDestinationCredit(
                                                tx.type,
                                                tx.reference_type
                                              )) ||
                                            (item.staff_account_id &&
                                              tx.account_id ===
                                                item.staff_account_id &&
                                              tx.type === "income") ||
                                            (!item.staff_account_id &&
                                              tx.type === "reimbursement");

                                          const typeLabel =
                                            tx.type === "reimbursement" &&
                                            tx.reference_type ===
                                              "shop_repay_staff"
                                              ? "Shop trả chi hộ"
                                              : tx.type === "advance"
                                                ? "NV chi hộ"
                                                : tx.type === "expense"
                                                  ? "Thực chi"
                                                  : tx.type === "income"
                                                    ? "Thực thu"
                                                    : tx.type === "transfer"
                                                      ? isCreditToStaff
                                                        ? "Nhận chuyển khoản"
                                                        : "Chuyển đi"
                                                      : "Hoàn ứng";

                                          const sourceAccName = accounts.find(
                                            (a) => a.id === tx.account_id
                                          )?.code;

                                          return (
                                            <tr
                                              key={tx.id}
                                              className="hover:bg-slate-50/70"
                                            >
                                              <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums">
                                                <div className="font-medium text-slate-800">
                                                  {formatDateVN(tx.tx_date)}
                                                </div>
                                                <div className="font-mono text-[11px] text-slate-400">
                                                  {tx.tx_code}
                                                </div>
                                              </td>
                                              <td className="whitespace-nowrap px-3.5 py-2.5">
                                                <Badge
                                                  variant={
                                                    isCreditToStaff
                                                      ? "default"
                                                      : tx.type === "advance"
                                                        ? "pending"
                                                        : "danger"
                                                  }
                                                >
                                                  {typeLabel}
                                                </Badge>
                                              </td>
                                              <td className="px-3.5 py-2.5 text-slate-700">
                                                <div className="font-medium">
                                                  {tx.note || tx.category}
                                                </div>
                                                {isCreditToStaff &&
                                                  sourceAccName &&
                                                  tx.account_id !==
                                                    item.staff_account_id && (
                                                    <div className="text-[11px] text-slate-400">
                                                      Từ quỹ: {sourceAccName}
                                                    </div>
                                                  )}
                                              </td>
                                              <td
                                                className={cn(
                                                  "whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums",
                                                  isCreditToStaff
                                                    ? "text-[#15803D]"
                                                    : "text-[#DC2626]"
                                                )}
                                              >
                                                {isCreditToStaff ? "+" : "-"}
                                                {formatVND(tx.amount)}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Bảng 2: Khách hàng còn nợ tiền gạo */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#15803D]" />
            Khách hàng còn nợ tiền gạo
          </CardTitle>
          <CardDescription>
            Tự động tổng hợp từ các đơn hàng chưa thanh toán đủ. Vào mục Đơn hàng để ghi nhận thu nợ từng đơn.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Khách hàng</th>
                <th className="px-4 py-3 font-semibold">Phân loại</th>
                <th className="px-4 py-3 font-semibold">Số điện thoại</th>
                <th className="px-4 py-3 font-semibold text-right">
                  Còn thiếu shop
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {debtCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    Hiện không có khách hàng nào còn nợ tiền gạo.
                  </td>
                </tr>
              ) : (
                debtCustomers.map((cust) => (
                  <tr key={cust.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {cust.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {cust.customer_code}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline">
                        {cust.customer_type === "wholesale"
                          ? "Khách sỉ"
                          : "Khách lẻ"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600 tabular-nums">
                      {cust.phone || "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#DC2626] tabular-nums">
                      {formatVND(cust.receivable_balance)}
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
