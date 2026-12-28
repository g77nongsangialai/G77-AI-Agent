import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Banknote, CheckCircle2, Pencil, Plus, Scale, Trash2, Wheat } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SideDrawer } from "@/components/ui/drawer";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatKg, formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { inventoryService } from "@/services/local";
import type { BatchPaymentStatus, RiceBatch } from "@/types/domain";

export function RiceBatchTab() {
  const queryClient = useQueryClient();
  const [riceType, setRiceType] = useState("");
  const [supplier, setSupplier] = useState("");
  const [importDate, setImportDate] = useState(todayLocalYmd());
  const [initialWeightKg, setInitialWeightKg] = useState("");
  const [costPerKg, setCostPerKg] = useState("");
  const [paymentStatus, setPaymentStatus] =
    useState<BatchPaymentStatus>("payable");
  const [paidAmount, setPaidAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Side Drawer sửa, Modal xóa & Trả nợ NCC
  const [editingBatch, setEditingBatch] = useState<RiceBatch | null>(null);
  const [deletingBatch, setDeletingBatch] = useState<RiceBatch | null>(null);
  const [payingBatch, setPayingBatch] = useState<RiceBatch | null>(null);
  const [payDebtAmount, setPayDebtAmount] = useState("");
  const [payDebtAccountId, setPayDebtAccountId] = useState("");
  const [markFullyPaid, setMarkFullyPaid] = useState(true);

  const payDebtMutation = useMutation({
    mutationFn: () => {
      if (!payingBatch) throw new Error("Chưa chọn lô gạo trả nợ.");
      return inventoryService.payRiceBatchDebt({
        batch_id: payingBatch.id,
        amount: Number(payDebtAmount),
        account_id: payDebtAccountId || accounts[0]?.id || "",
        tx_date: todayLocalYmd(),
        mark_as_paid: markFullyPaid,
      });
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setPayingBatch(null);
      setPayDebtAmount("");
      setFeedback({
        type: "success",
        message: `Đã ghi nhận trả nợ NCC cho lô ${updated.batch_code} và tự động sinh phiếu chi.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const updateMutation = useMutation({
    mutationFn: (b: RiceBatch) =>
      inventoryService.updateRiceBatch(b.id, {
        rice_type: b.rice_type,
        supplier: b.supplier,
        import_date: b.import_date,
        initial_weight_kg: b.initial_weight_kg,
        remaining_weight_kg: b.remaining_weight_kg,
        cost_per_kg: b.cost_per_kg,
        payment_status: b.payment_status,
        notes: b.notes,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setEditingBatch(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật lô gạo ${updated.batch_code} và lưu lịch sử kiểm toán.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => inventoryService.deleteRiceBatch(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setDeletingBatch(null);
      setFeedback({ type: "success", message: "Đã xóa lô gạo khỏi kho." });
    },
    onError: (err: unknown) => {
      setDeletingBatch(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const { data: batches = [] } = useQuery({
    queryKey: ["inventory", "rice-batches"],
    queryFn: () => inventoryService.listRiceBatches(),
  });

  const { data: batchPaidMap = {} } = useQuery({
    queryKey: ["inventory", "rice-batches-paid"],
    queryFn: () => inventoryService.getRiceBatchPaidAmounts(),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const companyAccounts = accounts.filter((a) => a.owner_type !== "staff");
  const staffAccounts = accounts.filter((a) => a.owner_type === "staff");

  const selectedAccountId =
    paymentStatus === "payable" ? "" : accountId || accounts[0]?.id || "";
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);
  const estimatedValue = Math.round(
    (Number(initialWeightKg) || 0) * (Number(costPerKg) || 0)
  );

  const createMutation = useMutation({
    mutationFn: () =>
      inventoryService.createRiceBatch({
        rice_type: riceType,
        supplier,
        import_date: importDate,
        initial_weight_kg: Number(initialWeightKg),
        cost_per_kg: Number(costPerKg),
        payment_status: paymentStatus,
        paid_amount:
          paymentStatus === "partial" ? Number(paidAmount) : undefined,
        account_id: paymentStatus === "payable" ? null : selectedAccountId,
        notes,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setFeedback({
        type: "success",
        message:
          created.payment_status === "payable"
            ? `Đã nhập lô ${created.batch_code} (${formatKg(created.initial_weight_kg)}). Ghi nợ NCC — không trừ tiền mặt/ngân hàng.`
            : `Đã nhập lô ${created.batch_code} (${formatKg(created.initial_weight_kg)}) và ghi nhận phiếu chi tương ứng.`,
      });
      setRiceType("");
      setSupplier("");
      setInitialWeightKg("");
      setCostPerKg("");
      setNotes("");
      setPaidAmount("");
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

  const totalRemainingKg = batches.reduce(
    (sum, b) => sum + b.remaining_weight_kg,
    0
  );
  const totalRemainingValue = batches.reduce(
    (sum, b) => sum + Math.round(b.remaining_weight_kg * b.cost_per_kg),
    0
  );
  const payableCount = batches.filter((b) => b.payment_status !== "paid").length;

  return (
    <div className="space-y-6">
      {/* KPI tổng quan lô gạo xá */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tổng gạo xá còn trong kho</CardDescription>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-bold text-[#15803D] tabular-nums">
                {formatKg(totalRemainingKg)}
              </span>
              <Scale className="h-4 w-4 text-[#15803D]" />
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Trên tổng số <strong className="tabular-nums">{batches.length}</strong> lô gạo nhập
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Giá trị tồn gạo xá theo giá vốn</CardDescription>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatVND(totalRemainingValue)}
              </span>
              <Wheat className="h-4 w-4 text-[#B45309]" />
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Tính theo đơn giá nhập/kg từng lô
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Lô còn công nợ nhà cung cấp</CardDescription>
            <div className="text-2xl font-bold text-[#D97706] tabular-nums">
              {payableCount} lô
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Tách biệt nhập kho tăng tồn và thanh toán tiền mặt
          </CardContent>
        </Card>
      </div>

      {/* Form nhập lô gạo mới */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Nhập lô gạo xá mới
          </CardTitle>
          <CardDescription className="text-sm">
            Chọn &quot;Ghi nợ NCC&quot; sẽ tăng tồn kho gạo xá mà không tự động trừ quỹ tiền mặt.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Giống gạo sát dối *
                </label>
                <Input
                  value={riceType}
                  onChange={(e) => setRiceType(e.target.value)}
                  placeholder="VD: ST25 Sát Dối Ông Cua"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Nhà cung cấp / Nhà máy xay xát *
                </label>
                <Input
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="VD: HTX An Giang"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Ngày nhập kho *
                </label>
                <Input
                  type="date"
                  value={importDate}
                  onChange={(e) => setImportDate(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Khối lượng nhập (kg) *
                </label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={initialWeightKg}
                  onChange={(e) => setInitialWeightKg(e.target.value)}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Đơn giá nhập (VNĐ/kg) *
                </label>
                <CurrencyInput
                  value={costPerKg}
                  onValueChange={setCostPerKg}
                  placeholder="VD: 22.000"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Trạng thái thanh toán NCC *
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => {
                    const next = e.target.value as BatchPaymentStatus;
                    setPaymentStatus(next);
                    if (next === "payable") {
                      setAccountId("");
                    } else if (!accountId && accounts[0]) {
                      setAccountId(accounts[0].id);
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-[#15803D] focus:outline-none focus:ring-2 focus:ring-[#15803D]/20"
                >
                  <option value="payable">
                    Ghi nợ NCC (Chưa chi tiền mặt)
                  </option>
                  <option value="partial">Thanh toán một phần ngay</option>
                  <option value="paid">Đã thanh toán đủ ngay</option>
                </select>
              </div>
            </div>

            {/* Tài khoản chi tiền / Nhân viên ứng trước (luôn hiển thị rõ) */}
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Tài khoản chi tiền / Nhân viên ứng trước
                  {paymentStatus !== "payable" ? " *" : ""}
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => {
                    const nextAccId = e.target.value;
                    setAccountId(nextAccId);
                    if (!nextAccId) {
                      setPaymentStatus("payable");
                    } else if (paymentStatus === "payable") {
                      setPaymentStatus("paid");
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-[#15803D] focus:outline-none focus:ring-2 focus:ring-[#15803D]/20"
                >
                  <option value="">
                    — Chưa chi tiền (Ghi nợ NCC) —
                  </option>
                  {companyAccounts.length > 0 && (
                    <optgroup label="Tài khoản công ty">
                      {companyAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          [Công ty] {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {staffAccounts.length > 0 && (
                    <optgroup label="Tài khoản nhân viên (Ứng trước / Chi hộ)">
                      {staffAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          [NV ứng trước] {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {selectedAccount?.owner_type === "staff" && (
                  <p className="text-[11px] font-medium text-[#B45309]">
                    Nhân viên <strong>{selectedAccount.name}</strong> ứng trước nhập gạo — hệ thống sẽ tự trừ số dư tài khoản nhân viên này và cập nhật vào mục &quot;Ai đang thiếu tiền&quot;.
                  </p>
                )}
              </div>

              {paymentStatus === "partial" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Số tiền trả trước (VNĐ) *
                  </label>
                  <CurrencyInput
                    value={paidAmount}
                    onValueChange={setPaidAmount}
                    placeholder={`Nhỏ hơn ${formatVND(estimatedValue)}`}
                    required
                  />
                </div>
              ) : paymentStatus === "paid" ? (
                <div className="flex items-end pb-1 text-xs text-slate-600">
                  Hệ thống sẽ tạo phiếu chi tự động từ{" "}
                  <strong className="mx-1 text-slate-900">
                    {selectedAccount?.name ?? "tài khoản đã chọn"}
                  </strong>
                  :{" "}
                  <strong className="ml-1 text-[#15803D] tabular-nums">
                    {formatVND(estimatedValue)}
                  </strong>
                </div>
              ) : (
                <div className="flex items-end pb-1 text-xs text-slate-500">
                  Chọn 1 tài khoản công ty hoặc tài khoản nhân viên ở bên trái nếu đã chi tiền / ứng trước ngay.
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi chú chất lượng gạo (độ ẩm, tỷ lệ cám, mùi thơm...)"
                className="max-w-lg"
              />
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500">
                  Giá trị lô:{" "}
                  <strong className="text-sm text-slate-900 tabular-nums">
                    {formatVND(estimatedValue)}
                  </strong>
                </span>
                <Button type="submit" disabled={createMutation.isPending}>
                  <Plus className="h-4 w-4" />
                  <span>
                    {createMutation.isPending ? "Đang lưu..." : "Xác nhận nhập lô"}
                  </span>
                </Button>
              </div>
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

      {/* Panel Trả nợ NCC nhanh */}
      {payingBatch && (
        <Card className="border-amber-300 bg-amber-50/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-[#B45309]">
              <Banknote className="h-4 w-4" />
              Trả nợ nhà cung cấp — Lô {payingBatch.batch_code} ({payingBatch.supplier})
            </CardTitle>
            <CardDescription className="text-sm tabular-nums">
              Tổng giá trị lô:{" "}
              <strong>
                {formatVND(
                  Math.round(payingBatch.initial_weight_kg * payingBatch.cost_per_kg)
                )}
              </strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Số tiền chi trả (VNĐ)
              </label>
              <CurrencyInput
                value={payDebtAmount}
                onValueChange={setPayDebtAmount}
                className="w-44 bg-white font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Tài khoản chi / NV ứng trước
              </label>
              <select
                value={payDebtAccountId || accounts[0]?.id || ""}
                onChange={(e) => setPayDebtAccountId(e.target.value)}
                className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                {companyAccounts.length > 0 && (
                  <optgroup label="Tài khoản công ty">
                    {companyAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        [Công ty] {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                      </option>
                    ))}
                  </optgroup>
                )}
                {staffAccounts.length > 0 && (
                  <optgroup label="Tài khoản nhân viên (Ứng trước / Chi hộ)">
                    {staffAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        [NV ứng trước] {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={markFullyPaid}
                onChange={(e) => setMarkFullyPaid(e.target.checked)}
                className="h-4 w-4 accent-[#15803D]"
              />
              <span>Đánh dấu đã tất toán đủ</span>
            </label>
            <Button
              type="button"
              size="sm"
              onClick={() => payDebtMutation.mutate()}
              disabled={payDebtMutation.isPending}
            >
              Xác nhận trả nợ
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPayingBatch(null)}
            >
              Hủy
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Bảng danh sách lô gạo */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="text-base">Danh sách lô gạo xá</CardTitle>
          <CardDescription className="text-sm">
            Bấm vào một dòng bất kỳ để xem chi tiết hoặc chỉnh sửa thông tin lô gạo.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã lô &amp; Loại gạo</th>
                <th className="px-5 py-3.5 font-semibold">Nhà cung cấp</th>
                <th className="px-5 py-3.5 font-semibold text-right">Nhập ban đầu</th>
                <th className="px-5 py-3.5 font-semibold text-right">Còn lại</th>
                <th className="px-5 py-3.5 font-semibold text-right">Giá vốn/kg</th>
                <th className="px-5 py-3.5 font-semibold">Thanh toán</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {batches.map((b) => {
                const remainRatio =
                  b.initial_weight_kg > 0
                    ? Math.round((b.remaining_weight_kg / b.initial_weight_kg) * 100)
                    : 0;
                return (
                  <tr
                    key={b.id}
                    onClick={() => setEditingBatch({ ...b })}
                    className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-mono font-semibold text-slate-800">
                        {b.batch_code}
                      </div>
                      <div className="text-slate-700">{b.rice_type}</div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        Ngày nhập: {b.import_date}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      <div>{b.supplier}</div>
                      {b.notes && (
                        <div className="mt-0.5 text-xs text-slate-400">
                          {b.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right font-medium text-slate-700 tabular-nums">
                      {formatKg(b.initial_weight_kg)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums">
                      <div className="font-bold text-[#15803D]">
                        {formatKg(b.remaining_weight_kg)}
                      </div>
                      <div className="text-xs text-slate-400">({remainRatio}%)</div>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-slate-800 tabular-nums">
                      {formatVND(b.cost_per_kg)}
                    </td>
                    <td className="px-5 py-3.5">
                      {b.payment_status === "paid" ? (
                        <Badge variant="default">Đã thanh toán</Badge>
                      ) : b.payment_status === "partial" ? (
                        <Badge variant="pending">Trả 1 phần</Badge>
                      ) : (
                        <Badge variant="danger">Ghi nợ NCC</Badge>
                      )}
                    </td>
                    <td
                      className="px-5 py-3.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {b.payment_status !== "paid" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const totalBatchVal = Math.round(
                                b.initial_weight_kg * b.cost_per_kg
                              );
                              const alreadyPaid = batchPaidMap[b.id] ?? 0;
                              const remainingDebt = Math.max(
                                0,
                                totalBatchVal - alreadyPaid
                              );
                              setPayingBatch(b);
                              setPayDebtAmount(
                                String(
                                  remainingDebt > 0 ? remainingDebt : totalBatchVal
                                )
                              );
                              setMarkFullyPaid(true);
                            }}
                          >
                            Trả nợ NCC
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingBatch({ ...b })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Sửa</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDeletingBatch(b)}
                          className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Xóa</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Side Drawer chỉnh sửa Lô gạo */}
      <SideDrawer
        open={Boolean(editingBatch)}
        onClose={() => setEditingBatch(null)}
        title={`Chi tiết lô gạo ${editingBatch?.batch_code ?? ""}`}
        description="Chỉnh sửa thông tin lô gạo — hệ thống sẽ tự động ghi lịch sử thay đổi."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingBatch(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() => editingBatch && updateMutation.mutate(editingBatch)}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </>
        }
      >
        {editingBatch && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Giống gạo</label>
              <Input
                value={editingBatch.rice_type}
                onChange={(e) =>
                  setEditingBatch({ ...editingBatch, rice_type: e.target.value })
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Nhà cung cấp</label>
                <Input
                  value={editingBatch.supplier}
                  onChange={(e) =>
                    setEditingBatch({ ...editingBatch, supplier: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Ngày nhập</label>
                <Input
                  type="date"
                  value={editingBatch.import_date}
                  onChange={(e) =>
                    setEditingBatch({
                      ...editingBatch,
                      import_date: e.target.value,
                    })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Nhập ban đầu (kg)</label>
                <Input
                  type="number"
                  step="0.1"
                  value={editingBatch.initial_weight_kg}
                  onChange={(e) =>
                    setEditingBatch({
                      ...editingBatch,
                      initial_weight_kg: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Còn lại (kg)</label>
                <Input
                  type="number"
                  step="0.1"
                  value={editingBatch.remaining_weight_kg}
                  onChange={(e) =>
                    setEditingBatch({
                      ...editingBatch,
                      remaining_weight_kg: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Giá vốn (VNĐ/kg)</label>
                <CurrencyInput
                  value={editingBatch.cost_per_kg}
                  onValueChange={(raw) =>
                    setEditingBatch({
                      ...editingBatch,
                      cost_per_kg: raw ? Number(raw) : 0,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Thanh toán NCC</label>
                <select
                  value={editingBatch.payment_status}
                  onChange={(e) =>
                    setEditingBatch({
                      ...editingBatch,
                      payment_status: e.target.value as BatchPaymentStatus,
                    })
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                >
                  <option value="payable">Ghi nợ NCC</option>
                  <option value="partial">Trả 1 phần</option>
                  <option value="paid">Đã thanh toán</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Ghi chú</label>
              <Input
                value={editingBatch.notes ?? ""}
                onChange={(e) =>
                  setEditingBatch({ ...editingBatch, notes: e.target.value })
                }
              />
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingBatch)}
        title={`Xóa lô gạo ${deletingBatch?.batch_code ?? ""}?`}
        description="Lô gạo sẽ bị xóa khỏi danh sách kho và được ghi lại trong lịch sử kiểm toán."
        confirmLabel="Xóa lô gạo"
        busy={deleteMutation.isPending}
        onConfirm={() => deletingBatch && deleteMutation.mutate(deletingBatch.id)}
        onCancel={() => setDeletingBatch(null)}
      />
    </div>
  );
}
