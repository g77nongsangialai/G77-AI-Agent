import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Landmark,
  Plus,
  UserCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { SEED_IDS } from "@/db/seed";
import { formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { financeService } from "@/services/local/financeService";
import type { FinancialTxType } from "@/types/domain";

type CashflowFormMode =
  | "expense"
  | "income"
  | "staff_paid_for_shop"
  | "shop_repay_staff"
  | "transfer";

function resolveModeToTx(mode: CashflowFormMode): {
  type: FinancialTxType;
  reference_type: string | null;
  showCategory: boolean;
} {
  switch (mode) {
    case "income":
      return { type: "income", reference_type: null, showCategory: true };
    case "expense":
      return { type: "expense", reference_type: null, showCategory: true };
    case "staff_paid_for_shop":
      return {
        type: "advance",
        reference_type: "staff_paid_for_shop",
        showCategory: false,
      };
    case "shop_repay_staff":
      return {
        type: "reimbursement",
        reference_type: "shop_repay_staff",
        showCategory: false,
      };
    case "transfer":
      return { type: "transfer", reference_type: null, showCategory: false };
  }
}

export function CashflowTab() {
  const queryClient = useQueryClient();
  const [formMode, setFormMode] = useState<CashflowFormMode>("expense");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [txDate, setTxDate] = useState(todayLocalYmd());
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ["finance", "categories"],
    queryFn: () => financeService.listCategories(),
  });
  const { data: transactions = [] } = useQuery({
    queryKey: ["finance", "transactions"],
    queryFn: () => financeService.listTransactions(),
  });
  const { data: debtOverview } = useQuery({
    queryKey: ["finance", "debt-overview"],
    queryFn: () => financeService.getDebtOverview(),
  });

  const resolved = resolveModeToTx(formMode);
  const activeAccounts = accounts.filter((a) => a.is_active === 1);
  const companyAccounts = activeAccounts.filter(
    (a) => a.owner_type !== "staff"
  );
  const staffAccounts = activeAccounts.filter(
    (a) => a.owner_type === "staff"
  );

  // Danh sách tài khoản nguồn theo từng chế độ:
  // - Nhân viên chi hộ: CHỈ hiện Tài khoản nhân viên
  // - Shop trả lại tiền chi hộ: CHỈ hiện Tài khoản công ty
  // - Thực thu / Thực chi / Chuyển nội bộ: ưu tiên Tài khoản công ty trước
  const sourcePool =
    formMode === "staff_paid_for_shop"
      ? staffAccounts
      : formMode === "shop_repay_staff"
        ? companyAccounts
        : activeAccounts;

  const selectedAccountId = sourcePool.some((a) => a.id === accountId)
    ? accountId
    : sourcePool[0]?.id || "";
  const selectedSourceAccount = sourcePool.find(
    (a) => a.id === selectedAccountId
  );

  // Danh sách tài khoản đích:
  // - Shop trả lại tiền chi hộ: CHỈ hiện Tài khoản nhân viên
  // - Chuyển nội bộ: hiện mọi tài khoản khác tài khoản nguồn
  const destPool =
    formMode === "shop_repay_staff"
      ? staffAccounts
      : formMode === "transfer"
        ? activeAccounts.filter((a) => a.id !== selectedAccountId)
        : [];

  const selectedToAccountId = destPool.some((a) => a.id === toAccountId)
    ? toAccountId
    : destPool[0]?.id || "";
  const selectedDestAccount = destPool.find(
    (a) => a.id === selectedToAccountId
  );

  const matchingCategories = categories.filter((c) => {
    if (resolved.type === "income") return c.flow_type === "income";
    if (resolved.type === "expense") return c.flow_type === "expense";
    return c.flow_type === "internal";
  });
  const selectedCategoryId = matchingCategories.some((c) => c.id === categoryId)
    ? categoryId
    : matchingCategories[0]?.id || "";
  const selectedCategory = matchingCategories.find(
    (c) => c.id === selectedCategoryId
  );

  const createMutation = useMutation({
    mutationFn: () => {
      const isStaffPaid = formMode === "staff_paid_for_shop";
      const isShopRepay = formMode === "shop_repay_staff";
      const needsDest = isShopRepay || formMode === "transfer";

      const autoCategoryId = resolved.showCategory
        ? selectedCategory?.id ?? null
        : isStaffPaid || isShopRepay
          ? SEED_IDS.CAT_STAFF_ADVANCE
          : SEED_IDS.CAT_INTERNAL_TRANSFER;

      const autoCategoryName = resolved.showCategory
        ? selectedCategory?.name ?? "Giao dịch tài chính"
        : isStaffPaid
          ? "Nhân viên chi hộ"
          : isShopRepay
            ? "Shop trả lại tiền chi hộ"
            : "Chuyển tiền nội bộ";

      const autoRelatedPerson = isStaffPaid
        ? selectedSourceAccount?.name ?? null
        : isShopRepay
          ? selectedDestAccount?.name ?? null
          : null;

      return financeService.createTransaction({
        type: resolved.type,
        account_id: selectedAccountId,
        to_account_id: needsDest ? selectedToAccountId : null,
        category_id: autoCategoryId,
        category: autoCategoryName,
        amount: Number(amount),
        related_person: autoRelatedPerson,
        reference_type: resolved.reference_type,
        tx_date: txDate,
        note,
      });
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setFeedback({
        type: "success",
        message:
          formMode === "staff_paid_for_shop"
            ? `Đã ghi nhận phiếu chi hộ ${created.tx_code} (${formatVND(created.amount)}) trên tài khoản nhân viên ${created.related_person}.`
            : formMode === "shop_repay_staff"
              ? `Đã hoàn trả ${formatVND(created.amount)} cho nhân viên ${created.related_person} (phiếu ${created.tx_code}).`
              : `Đã ghi nhận phiếu ${created.tx_code} (${formatVND(created.amount)}) và cập nhật số dư tài khoản.`,
      });
      setAmount("");
      setNote("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    createMutation.mutate();
  };

  // Tách bạch tuyệt đối: Chuyển nội bộ & Chi hộ không tính vào Tổng Thực thu / Thực chi
  const totalIncome = transactions
    .filter((t) => t.type === "income" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);
  const totalExpense = transactions
    .filter((t) => t.type === "expense" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);
  const totalTransfer = transactions
    .filter((t) => t.type === "transfer" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);

  const totalCompanyBalance = companyAccounts.reduce(
    (s, a) => s + a.current_balance,
    0
  );
  const shopOwesList = (debtOverview?.staffSummaries ?? []).filter(
    (s) => s.shop_owes_staff > 0
  );
  const debtCustomers = debtOverview?.debtCustomers ?? [];

  return (
    <div className="space-y-6">
      {/* Tóm tắt nhanh: Ai đang thiếu tiền & Quỹ công ty */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border-red-200/80 bg-red-50/30">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-medium text-red-700">
              <UserCheck className="h-4 w-4" />
              Shop đang thiếu nhân viên
            </CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              {formatVND(debtOverview?.totalShopOwesStaff ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            {shopOwesList.length === 0
              ? "Không có khoản chi hộ nào chưa trả"
              : shopOwesList
                  .slice(0, 3)
                  .map(
                    (s) => `${s.related_person}: ${formatVND(s.shop_owes_staff)}`
                  )
                  .join(" • ")}
          </CardContent>
        </Card>

        <Card className="border-emerald-200/80 bg-emerald-50/30">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-medium text-emerald-800">
              <Users className="h-4 w-4" />
              Khách hàng còn nợ tiền gạo
            </CardDescription>
            <div className="text-2xl font-bold text-[#15803D] tabular-nums">
              {formatVND(debtOverview?.totalCustomersOweShop ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            {debtCustomers.length === 0
              ? "Tất cả khách hàng đã thanh toán đủ"
              : debtCustomers
                  .slice(0, 3)
                  .map(
                    (c) => `${c.name}: ${formatVND(c.receivable_balance)}`
                  )
                  .join(" • ")}
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-slate-50/50">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Landmark className="h-4 w-4 text-[#15803D]" />
              Tổng số dư Tài khoản công ty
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
            {companyAccounts.length} tài khoản công ty • {staffAccounts.length} tài khoản nhân viên
          </CardContent>
        </Card>
      </div>

      {/* Tổng thu / chi / chuyển nội bộ */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Tổng tiền thực thu</CardDescription>
            <div className="text-2xl font-bold text-[#15803D] tabular-nums">
              {formatVND(totalIncome)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Không bao gồm chuyển khoản nội bộ &amp; hoàn trả chi hộ
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Tổng tiền thực chi</CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              {formatVND(totalExpense)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Chi phí vận hành trực tiếp từ quỹ
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm">
              <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
              Chuyển tiền nội bộ
            </CardDescription>
            <div className="text-2xl font-bold text-slate-800 tabular-nums">
              {formatVND(totalTransfer)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Luân chuyển giữa các tài khoản
          </CardContent>
        </Card>
      </div>

      {/* Form ghi nhận giao dịch tài chính */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Tạo phiếu Thu / Chi / Chi hộ &amp; Hoàn trả
          </CardTitle>
          <CardDescription>
            Cho phép ghi chi bình thường kể cả khi số dư quỹ đang 0 đ (tài khoản sẽ hiển thị số âm để theo dõi phần thiếu tiền).
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {activeAccounts.length === 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Chưa có tài khoản nào. Vui lòng chuyển sang tab{" "}
                <strong>Tài khoản &amp; Danh mục</strong> để tạo tài khoản công ty và tài khoản nhân viên trước.
              </span>
            </div>
          )}

          {(formMode === "staff_paid_for_shop" ||
            formMode === "shop_repay_staff") &&
            staffAccounts.length === 0 &&
            activeAccounts.length > 0 && (
              <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  Chưa có tài khoản nào được gắn phân loại{" "}
                  <strong>Tài khoản nhân viên</strong>. Hãy sang tab{" "}
                  <strong>Tài khoản &amp; Danh mục</strong> → bấm{" "}
                  <strong>Sửa</strong> trên tài khoản của nhân viên để chuyển sang
                  &quot;Tài khoản nhân viên&quot;.
                </span>
              </div>
            )}

          {formMode === "shop_repay_staff" &&
            companyAccounts.length === 0 &&
            activeAccounts.length > 0 && (
              <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  Chưa có tài khoản nào được gắn phân loại{" "}
                  <strong>Tài khoản công ty</strong> để làm tài khoản nguồn chi trả.
                </span>
              </div>
            )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {/* 1. Loại giao dịch */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Loại giao dịch *
                </label>
                <select
                  value={formMode}
                  onChange={(e) =>
                    setFormMode(e.target.value as CashflowFormMode)
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value="expense">Thực chi (Chi phí vận hành)</option>
                  <option value="income">Thực thu (Thu tiền vào quỹ)</option>
                  <option value="staff_paid_for_shop">
                    Nhân viên chi hộ (Shop nợ nhân viên)
                  </option>
                  <option value="shop_repay_staff">
                    Shop trả lại tiền chi hộ cho nhân viên
                  </option>
                  <option value="transfer">Chuyển tiền nội bộ</option>
                </select>
              </div>

              {/* 2. Tài khoản nguồn / Tài khoản nhân viên */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  {formMode === "staff_paid_for_shop"
                    ? "Tài khoản nhân viên *"
                    : formMode === "shop_repay_staff"
                      ? "Tài khoản nguồn (Công ty) *"
                      : formMode === "transfer"
                        ? "Tài khoản nguồn *"
                        : "Tài khoản *"}
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {sourcePool.length === 0 ? (
                    <option value="">
                      {formMode === "staff_paid_for_shop"
                        ? "-- Chưa có Tài khoản nhân viên --"
                        : "-- Chưa có Tài khoản công ty --"}
                    </option>
                  ) : formMode === "staff_paid_for_shop" ||
                    formMode === "shop_repay_staff" ? (
                    sourcePool.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                      </option>
                    ))
                  ) : (
                    <>
                      {companyAccounts.length > 0 && (
                        <optgroup label="Tài khoản công ty">
                          {companyAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {staffAccounts.length > 0 && (
                        <optgroup label="Tài khoản nhân viên">
                          {staffAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </>
                  )}
                </select>
              </div>

              {/* 3. Tài khoản đích (cho Shop trả lại tiền chi hộ & Chuyển nội bộ) HOẶC Danh mục (chỉ cho Thực thu / Thực chi) */}
              {(formMode === "shop_repay_staff" || formMode === "transfer") && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    {formMode === "shop_repay_staff"
                      ? "Tài khoản đích (Nhân viên) *"
                      : "Tài khoản đích *"}
                  </label>
                  <select
                    value={selectedToAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                  >
                    {destPool.length === 0 ? (
                      <option value="">
                        {formMode === "shop_repay_staff"
                          ? "-- Chưa có Tài khoản nhân viên --"
                          : "-- Chưa có tài khoản đích --"}
                      </option>
                    ) : (
                      destPool.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {resolved.showCategory && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Danh mục *
                  </label>
                  <select
                    value={selectedCategoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                  >
                    {matchingCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 4. Số tiền */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Số tiền (VNĐ) *
                </label>
                <CurrencyInput
                  value={amount}
                  onValueChange={setAmount}
                  placeholder="VD: 40.000"
                  className="font-semibold"
                  required
                />
              </div>

              {/* 5. Ngày giao dịch */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Ngày giao dịch *
                </label>
                <Input
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú chi tiết (VD: Ship nhập gạo đợt 1...)"
                className="max-w-lg"
              />
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus className="h-4 w-4" />
                <span>
                  {createMutation.isPending
                    ? "Đang ghi sổ..."
                    : "Xác nhận & Ghi sổ"}
                </span>
              </Button>
            </div>

            {feedback && (
              <div
                className={`flex items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-medium ${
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
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
