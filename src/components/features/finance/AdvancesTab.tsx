import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Landmark,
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
  type StaffAdvanceSummary,
} from "@/services/local/financeService";

export function AdvancesTab() {
  const queryClient = useQueryClient();
  const [settlingPerson, setSettlingPerson] =
    useState<StaffAdvanceSummary | null>(null);
  const [reimburseAmount, setReimburseAmount] = useState("");
  const [sourceCompanyAccountId, setSourceCompanyAccountId] = useState("");
  const [destStaffAccountId, setDestStaffAccountId] = useState("");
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
            Tổng hợp trực tiếp từ các tài khoản được phân loại là &quot;Tài khoản nhân viên&quot;.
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
                summaries.map((item) => (
                  <tr
                    key={item.staff_account_id || item.related_person}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 text-right">
                      {item.shop_owes_staff > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setSettlingPerson(item);
                            setReimburseAmount(String(item.shop_owes_staff));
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
                ))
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
