import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Plus,
  UserCheck,
  Users,
  Wallet,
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
import { formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { financeService } from "@/services/local/financeService";
import type { FinancialTxType } from "@/types/domain";

type CashflowFormMode =
  | "income"
  | "expense"
  | "transfer"
  | "staff_paid_for_shop"
  | "shop_repay_staff"
  | "shop_advance_staff"
  | "staff_return_shop";

function resolveModeToTx(mode: CashflowFormMode): {
  type: FinancialTxType;
  reference_type: string | null;
  needsPerson: boolean;
} {
  switch (mode) {
    case "income":
      return { type: "income", reference_type: null, needsPerson: false };
    case "expense":
      return { type: "expense", reference_type: null, needsPerson: false };
    case "transfer":
      return { type: "transfer", reference_type: null, needsPerson: false };
    case "staff_paid_for_shop":
      return {
        type: "advance",
        reference_type: "staff_paid_for_shop",
        needsPerson: true,
      };
    case "shop_repay_staff":
      return {
        type: "reimbursement",
        reference_type: "shop_repay_staff",
        needsPerson: true,
      };
    case "shop_advance_staff":
      return {
        type: "advance",
        reference_type: "shop_advance_staff",
        needsPerson: true,
      };
    case "staff_return_shop":
      return {
        type: "reimbursement",
        reference_type: "staff_return_shop",
        needsPerson: true,
      };
  }
}

export function CashflowTab() {
  const queryClient = useQueryClient();
  const [formMode, setFormMode] = useState<CashflowFormMode>("expense");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [relatedPerson, setRelatedPerson] = useState("");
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
  const selectedAccountId = accountId || activeAccounts[0]?.id || "";
  const selectedToAccountId =
    toAccountId ||
    activeAccounts.find((a) => a.id !== selectedAccountId)?.id ||
    "";

  const matchingCategories = categories.filter((c) => {
    if (resolved.type === "income") return c.flow_type === "income";
    if (resolved.type === "expense") return c.flow_type === "expense";
    return c.flow_type === "internal";
  });
  const selectedCategoryId =
    matchingCategories.some((c) => c.id === categoryId)
      ? categoryId
      : matchingCategories[0]?.id || "";
  const selectedCategory = matchingCategories.find(
    (c) => c.id === selectedCategoryId
  );

  const createMutation = useMutation({
    mutationFn: () =>
      financeService.createTransaction({
        type: resolved.type,
        account_id: selectedAccountId,
        to_account_id:
          resolved.type === "transfer" ? selectedToAccountId : null,
        category_id: selectedCategory?.id ?? null,
        category: selectedCategory?.name ?? "Giao dịch tài chính",
        amount: Number(amount),
        related_person: resolved.needsPerson ? relatedPerson : null,
        reference_type: resolved.reference_type,
        tx_date: txDate,
        note,
      }),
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
            ? `Đã ghi nhận phiếu ${created.tx_code} (${formatVND(created.amount)}) — Shop đang thiếu ${created.related_person}. Quỹ shop chưa bị trừ.`
            : `Đã ghi nhận phiếu ${created.tx_code} (${formatVND(created.amount)}) và cập nhật số dư tài khoản.`,
      });
      setAmount("");
      setNote("");
      setRelatedPerson("");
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

  // Tách bạch tuyệt đối: Chuyển nội bộ & Ứng tiền không tính vào Tổng Thực thu / Thực chi
  const totalIncome = transactions
    .filter((t) => t.type === "income" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);
  const totalExpense = transactions
    .filter((t) => t.type === "expense" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);
  const totalTransfer = transactions
    .filter((t) => t.type === "transfer" && t.is_confirmed === 1)
    .reduce((s, t) => s + t.amount, 0);

  const shopOwesList = (debtOverview?.staffSummaries ?? []).filter(
    (s) => s.shop_owes_staff > 0
  );
  const staffOwesList = (debtOverview?.staffSummaries ?? []).filter(
    (s) => s.staff_owes_shop > 0
  );
  const debtCustomers = debtOverview?.debtCustomers ?? [];

  return (
    <div className="space-y-6">
      {/* Tóm tắt nhanh: Ai đang thiếu tiền */}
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

        <Card className="border-amber-200/80 bg-amber-50/30">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-sm font-medium text-amber-800">
              <Wallet className="h-4 w-4" />
              Nhân viên đang giữ tiền shop
            </CardDescription>
            <div className="text-2xl font-bold text-[#B45309] tabular-nums">
              {formatVND(debtOverview?.totalStaffOwesShop ?? 0)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            {staffOwesList.length === 0
              ? "Không có nhân viên nào đang giữ tiền ứng"
              : staffOwesList
                  .slice(0, 3)
                  .map(
                    (s) => `${s.related_person}: ${formatVND(s.staff_owes_shop)}`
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
            Không bao gồm chuyển khoản nội bộ &amp; hoàn ứng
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
            Không bao gồm chuyển khoản nội bộ &amp; tạm ứng NV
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
            Luân chuyển giữa quỹ tiền mặt &amp; ngân hàng
          </CardContent>
        </Card>
      </div>

      {/* Form ghi nhận giao dịch tài chính */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Tạo phiếu Thu / Chi / Chi hộ / Ứng &amp; Hoàn ứng
          </CardTitle>
          <CardDescription>
            Cho phép ghi chi bình thường kể cả khi số dư quỹ đang 0 đ (tài khoản sẽ hiển thị số âm để theo dõi phần thâm hụt).
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {activeAccounts.length === 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Chưa có tài khoản tiền mặt hoặc ngân hàng nào. Vui lòng chuyển sang tab{" "}
                <strong>Tài khoản &amp; Danh mục</strong> để tạo tài khoản trước khi ghi sổ.
              </span>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
                  <option value="shop_advance_staff">
                    Nhân viên ứng tiền từ quỹ shop
                  </option>
                  <option value="staff_return_shop">
                    Nhân viên nộp hoàn ứng về quỹ
                  </option>
                  <option value="transfer">Chuyển tiền nội bộ</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  {resolved.type === "transfer"
                    ? "Tài khoản nguồn *"
                    : formMode === "staff_paid_for_shop"
                      ? "Quỹ theo dõi (không trừ ngay) *"
                      : "Tài khoản *"}
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatVND(acc.current_balance)})
                    </option>
                  ))}
                </select>
                {formMode === "staff_paid_for_shop" && (
                  <p className="text-[11px] text-amber-700">
                    Nhân viên tự bỏ tiền túi — không trừ số dư tài khoản này ngay.
                  </p>
                )}
              </div>

              {resolved.type === "transfer" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Tài khoản đích *
                  </label>
                  <select
                    value={selectedToAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                  >
                    {activeAccounts
                      .filter((a) => a.id !== selectedAccountId)
                      .map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({formatVND(acc.current_balance)})
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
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

              {resolved.needsPerson && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Tên nhân viên / Thành viên *
                  </label>
                  <Input
                    value={relatedPerson}
                    onChange={(e) => setRelatedPerson(e.target.value)}
                    placeholder="VD: Minh, Bảo..."
                    required
                  />
                </div>
              )}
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
                  {createMutation.isPending ? "Đang ghi sổ..." : "Xác nhận & Ghi sổ"}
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
