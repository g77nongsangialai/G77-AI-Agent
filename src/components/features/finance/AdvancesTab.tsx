import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  UserCheck,
  Users,
  Wallet,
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
import { formatDateVN, formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import {
  financeService,
  type StaffAdvanceSummary,
} from "@/services/local/financeService";

type SettleDirection = "shop_repay_staff" | "staff_return_shop";

export function AdvancesTab() {
  const queryClient = useQueryClient();
  const [settling, setSettling] = useState<{
    person: StaffAdvanceSummary;
    direction: SettleDirection;
  } | null>(null);
  const [reimburseAmount, setReimburseAmount] = useState("");
  const [accountId, setAccountId] = useState("");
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

  const summaries = debtOverview?.staffSummaries ?? [];
  const debtCustomers = debtOverview?.debtCustomers ?? [];
  const selectedAccountId = accountId || accounts[0]?.id || "";

  const settleMutation = useMutation({
    mutationFn: () => {
      if (!settling) throw new Error("Chưa chọn nhân viên.");
      const isShopRepay = settling.direction === "shop_repay_staff";
      return financeService.createTransaction({
        type: "reimbursement",
        account_id: selectedAccountId,
        category: isShopRepay
          ? "Shop trả tiền chi hộ cho nhân viên"
          : "Nhân viên hoàn ứng về quỹ",
        amount: Number(reimburseAmount),
        related_person: settling.person.related_person,
        reference_type: settling.direction,
        tx_date: todayLocalYmd(),
        note: isShopRepay
          ? `Shop trả lại tiền chi hộ cho ${settling.person.related_person}`
          : `Nhân viên ${settling.person.related_person} nộp hoàn ứng về quỹ`,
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
        message:
          settling?.direction === "shop_repay_staff"
            ? `Đã trả ${formatVND(tx.amount)} cho ${tx.related_person} (phiếu ${tx.tx_code}).`
            : `Đã thu hồi hoàn ứng ${formatVND(tx.amount)} từ ${tx.related_person} (phiếu ${tx.tx_code}).`,
      });
      setSettling(null);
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
            Tiền nhân viên / thành viên đã tự bỏ túi chi hộ cho shop
          </CardContent>
        </Card>

        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-semibold text-amber-800">
              <Wallet className="h-4 w-4" />
              Nhân viên đang giữ tiền shop
            </CardDescription>
            <div className="text-2xl font-bold text-[#B45309] tabular-nums">
              {formatVND(debtOverview?.totalStaffOwesShop ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            Tiền nhân viên ứng từ quỹ shop chưa nộp / quyết toán lại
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

      {/* Form quyết toán nhanh */}
      {settling && (
        <Card className="border-amber-300 bg-amber-50/50">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm text-[#B45309]">
              {settling.direction === "shop_repay_staff"
                ? `Trả tiền chi hộ cho: ${settling.person.related_person}`
                : `Thu tiền hoàn ứng từ: ${settling.person.related_person}`}
            </CardTitle>
            <CardDescription className="tabular-nums">
              {settling.direction === "shop_repay_staff" ? (
                <>
                  Shop đang thiếu:{" "}
                  <strong className="text-[#DC2626]">
                    {formatVND(settling.person.shop_owes_staff)}
                  </strong>
                </>
              ) : (
                <>
                  Nhân viên đang giữ của shop:{" "}
                  <strong className="text-[#B45309]">
                    {formatVND(settling.person.staff_owes_shop)}
                  </strong>
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Số tiền quyết toán (VNĐ)
              </label>
              <CurrencyInput
                value={reimburseAmount}
                onValueChange={setReimburseAmount}
                placeholder="VD: 40.000"
                className="w-44 bg-white font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                {settling.direction === "shop_repay_staff"
                  ? "Tài khoản chi trả"
                  : "Tài khoản nhận tiền"}
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatVND(acc.current_balance)})
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => settleMutation.mutate()}
              disabled={settleMutation.isPending}
            >
              {settling.direction === "shop_repay_staff"
                ? "Xác nhận đã trả tiền"
                : "Xác nhận đã nộp về quỹ"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSettling(null)}
            >
              Hủy
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Bảng 1: Công nợ với Nhân viên / Thành viên */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#DC2626]" />
            Công nợ Nhân viên &amp; Thành viên (Chi hộ / Tạm ứng)
          </CardTitle>
          <CardDescription>
            Tách rõ 2 chiều: Shop đang thiếu ai (chi hộ) và ai đang giữ tiền của shop (tạm ứng).
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Nhân viên</th>
                <th className="px-4 py-3 font-semibold text-right">
                  Shop đang thiếu NV
                </th>
                <th className="px-4 py-3 font-semibold text-right">
                  NV đang giữ của shop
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
                    colSpan={5}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    Chưa phát sinh khoản chi hộ hoặc tạm ứng nào.
                  </td>
                </tr>
              ) : (
                summaries.map((item) => (
                  <tr key={item.related_person} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {item.related_person}
                      </div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {item.tx_count} phiếu • Gần nhất:{" "}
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
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {item.staff_owes_shop > 0 ? (
                        <span className="text-[#B45309]">
                          {formatVND(item.staff_owes_shop)}
                        </span>
                      ) : (
                        <span className="text-slate-400">0 đ</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.shop_owes_staff > 0 ? (
                        <Badge variant="danger">Cần trả cho NV</Badge>
                      ) : item.staff_owes_shop > 0 ? (
                        <Badge variant="pending">NV cần nộp lại</Badge>
                      ) : (
                        <Badge variant="default">Đã tất toán</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        {item.shop_owes_staff > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              setSettling({
                                person: item,
                                direction: "shop_repay_staff",
                              });
                              setReimburseAmount(String(item.shop_owes_staff));
                            }}
                          >
                            Trả tiền
                          </Button>
                        )}
                        {item.staff_owes_shop > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSettling({
                                person: item,
                                direction: "staff_return_shop",
                              });
                              setReimburseAmount(String(item.staff_owes_shop));
                            }}
                          >
                            Đã nộp đủ
                          </Button>
                        )}
                      </div>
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
