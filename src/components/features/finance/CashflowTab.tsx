import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatVND } from "@/lib/format";
import { financeService } from "@/services/local/financeService";
import type { FinancialTxType } from "@/types/domain";

export function CashflowTab() {
  const queryClient = useQueryClient();
  const [txType, setTxType] = useState<FinancialTxType>("expense");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [relatedPerson, setRelatedPerson] = useState("");
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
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

  const activeAccounts = accounts.filter((a) => a.is_active === 1);
  const selectedAccountId = accountId || activeAccounts[0]?.id || "";
  const selectedToAccountId =
    toAccountId ||
    activeAccounts.find((a) => a.id !== selectedAccountId)?.id ||
    "";

  const matchingCategories = categories.filter((c) => {
    if (txType === "income") return c.flow_type === "income";
    if (txType === "expense") return c.flow_type === "expense";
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
        type: txType,
        account_id: selectedAccountId,
        to_account_id: txType === "transfer" ? selectedToAccountId : null,
        category_id: selectedCategory?.id ?? null,
        category: selectedCategory?.name ?? "Giao dịch tài chính",
        amount: Number(amount),
        related_person:
          txType === "advance" || txType === "reimbursement"
            ? relatedPerson
            : null,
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
        message: `Đã ghi nhận phiếu ${created.tx_code} (${formatVND(created.amount)}) và cập nhật số dư tài khoản + AuditLog.`,
      });
      setAmount("");
      setNote("");
      setRelatedPerson("");
    },
    onError: (err: Error) => {
      setFeedback({ type: "error", message: err.message });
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

  return (
    <div className="space-y-6">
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
            Luân chuyển giữa quỹ tiền mặt &amp; ngân hàng (trung lập thu/chi)
          </CardContent>
        </Card>
      </div>

      {/* Form ghi nhận giao dịch tài chính */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Tạo phiếu Thu / Chi / Chuyển nội bộ / Ứng &amp; Hoàn ứng
          </CardTitle>
          <CardDescription>
            Mọi giao dịch đã xác nhận không thể xóa — nếu cần sửa sau này hãy dùng &quot;Bút toán điều chỉnh&quot; ở tab Lịch sử.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Loại giao dịch *
                </label>
                <select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value as FinancialTxType)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value="income">Thực thu (`income`)</option>
                  <option value="expense">Thực chi (`expense`)</option>
                  <option value="transfer">Chuyển tiền nội bộ (`transfer`)</option>
                  <option value="advance">Nhân viên ứng trước (`advance`)</option>
                  <option value="reimbursement">Hoàn ứng về quỹ (`reimbursement`)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  {txType === "transfer" ? "Tài khoản nguồn *" : "Tài khoản *"}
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
              </div>

              {txType === "transfer" ? (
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
                <Input
                  type="number"
                  min="1000"
                  step="1000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="VD: 150000"
                  className="tabular-nums font-semibold"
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

              {(txType === "advance" || txType === "reimbursement") && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Nhân viên (`related_person`) *
                  </label>
                  <Input
                    value={relatedPerson}
                    onChange={(e) => setRelatedPerson(e.target.value)}
                    placeholder="VD: Bảo"
                    required
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú chi tiết chứng từ, người nhận/gửi..."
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
