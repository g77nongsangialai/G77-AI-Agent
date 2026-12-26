import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Pencil,
  ShieldCheck,
  Trash2,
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SideDrawer } from "@/components/ui/drawer";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatDateTimeVN, formatVND, getErrorMessage } from "@/lib/format";
import { financeService } from "@/services/local/financeService";
import type { FinancialTransaction, FinancialTxType } from "@/types/domain";

const TX_TYPE_LABEL: Record<FinancialTxType, string> = {
  income: "Thực thu",
  expense: "Thực chi",
  transfer: "Chuyển nội bộ",
  advance: "NV chi hộ",
  reimbursement: "Trả chi hộ",
};

export function TransactionHistoryTab() {
  const queryClient = useQueryClient();
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [typeFilter, setTypeFilter] = useState<FinancialTxType | "all">("all");
  const [personFilter, setPersonFilter] = useState("");

  // Side Drawer sửa & Confirm Modal xóa
  const [editingTx, setEditingTx] = useState<FinancialTransaction | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [deletingTx, setDeletingTx] = useState<FinancialTransaction | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });

  const { data: transactions = [] } = useQuery({
    queryKey: [
      "finance",
      "transactions",
      fromDate,
      toDate,
      typeFilter,
      personFilter,
    ],
    queryFn: () =>
      financeService.listTransactions({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        type: typeFilter,
        relatedPerson: personFilter || undefined,
      }),
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ["finance", "audit-logs"],
    queryFn: () => financeService.listAuditLogs(),
  });

  const updateMutation = useMutation({
    mutationFn: (tx: FinancialTransaction) =>
      financeService.updateTransaction(tx.id, {
        type: tx.type,
        account_id: tx.account_id,
        to_account_id: tx.to_account_id,
        category: tx.category,
        amount: tx.amount,
        related_person: tx.related_person,
        reference_type: tx.reference_type,
        tx_date: tx.tx_date,
        note: tx.note,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      setConfirmSaveOpen(false);
      setEditingTx(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật phiếu ${updated.tx_code} và tự động tính lại số dư quỹ.`,
      });
    },
    onError: (err: unknown) => {
      setConfirmSaveOpen(false);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => financeService.deleteTransaction(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      setDeletingTx(null);
      setFeedback({
        type: "success",
        message: "Đã xóa giao dịch, ghi nhật ký kiểm toán và tự động tính lại số dư tài khoản.",
      });
    },
    onError: (err: unknown) => {
      setDeletingTx(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  return (
    <div className="space-y-6">
      {/* Bộ lọc */}
      <Card>
        <CardContent className="p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600">Từ ngày</label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600">Đến ngày</label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600">Loại giao dịch</label>
              <select
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as FinancialTxType | "all")
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                <option value="all">Tất cả loại</option>
                <option value="income">Thực thu</option>
                <option value="expense">Thực chi</option>
                <option value="transfer">Chuyển nội bộ</option>
                <option value="advance">Tạm ứng</option>
                <option value="reimbursement">Hoàn ứng</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600">Người ứng</label>
              <Input
                value={personFilter}
                onChange={(e) => setPersonFilter(e.target.value)}
                placeholder="VD: Bảo..."
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-md border px-4 py-3 text-sm font-medium ${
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

      {/* Bảng lịch sử giao dịch */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#15803D]" />
            <CardTitle className="text-base">
              Lịch sử giao dịch ({transactions.length})
            </CardTitle>
          </div>
          <CardDescription className="text-sm">
            Bấm vào một dòng để xem chi tiết hoặc chỉnh sửa. Mọi thay đổi đều tự động tính lại số dư tài khoản.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã phiếu &amp; Ngày</th>
                <th className="px-5 py-3.5 font-semibold">Loại</th>
                <th className="px-5 py-3.5 font-semibold">Danh mục &amp; Ghi chú</th>
                <th className="px-5 py-3.5 font-semibold text-right">Số tiền</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {transactions.map((tx) => (
                <tr
                  key={tx.id}
                  onClick={() => setEditingTx({ ...tx })}
                  className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="font-mono font-semibold text-slate-800">
                      {tx.tx_code}
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      {tx.tx_date}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge
                      variant={
                        tx.type === "income"
                          ? "default"
                          : tx.type === "expense"
                            ? "danger"
                            : tx.type === "advance"
                              ? "pending"
                              : tx.type === "reimbursement"
                                ? "harvest"
                                : "secondary"
                      }
                    >
                      {TX_TYPE_LABEL[tx.type]}
                    </Badge>
                    {tx.related_person && (
                      <div className="mt-1 text-xs font-medium text-[#B45309]">
                        NV: {tx.related_person}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-slate-700">
                    <div className="font-medium">{tx.category}</div>
                    {tx.note && (
                      <div className="text-xs text-slate-500">{tx.note}</div>
                    )}
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {(() => {
                        const src = accounts.find((a) => a.id === tx.account_id);
                        const dst = tx.to_account_id
                          ? accounts.find((a) => a.id === tx.to_account_id)
                          : null;
                        const srcLabel = src ? `${src.code} (${src.name})` : "Tài khoản";
                        return dst
                          ? `${srcLabel} → ${dst.code} (${dst.name})`
                          : srcLabel;
                      })()}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums">
                    {formatVND(tx.amount)}
                  </td>
                  <td
                    className="px-5 py-3.5 text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingTx({ ...tx })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDeletingTx(tx)}
                        className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Nhật ký thay đổi */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-[#15803D]" />
            Nhật ký kiểm toán ({auditLogs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-[#E2E8F0]">
            {auditLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-6 py-3.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <Badge
                    variant={
                      log.action === "adjust" ? "pendingSolid" : "secondary"
                    }
                  >
                    {log.action === "adjust"
                      ? "Chỉnh sửa / Xóa"
                      : log.action === "import_inbox"
                        ? "Duyệt từ xa"
                        : log.action === "status_change"
                          ? "Cập nhật trạng thái"
                          : "Ghi mới"}
                  </Badge>
                  <p className="mt-1 text-slate-700">{log.reason}</p>
                </div>
                <div className="text-xs text-slate-400 tabular-nums">
                  {formatDateTimeVN(log.created_at)}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Side Drawer xem & sửa chi tiết giao dịch */}
      <SideDrawer
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        title={`Chi tiết giao dịch ${editingTx?.tx_code ?? ""}`}
        description="Khi lưu thay đổi, số dư tài khoản sẽ tự động tính lại và ghi nhật ký."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingTx(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() => setConfirmSaveOpen(true)}
              disabled={updateMutation.isPending}
            >
              Lưu &amp; Tính lại số dư
            </Button>
          </>
        }
      >
        {editingTx && (() => {
          const companyAccs = accounts.filter((a) => a.owner_type !== "staff");
          const staffAccs = accounts.filter((a) => a.owner_type === "staff");
          const isStaffPaid =
            editingTx.type === "advance" &&
            editingTx.reference_type === "staff_paid_for_shop";
          const isShopRepay =
            editingTx.type === "reimbursement" &&
            editingTx.reference_type === "shop_repay_staff";
          const editSourcePool = isStaffPaid
            ? staffAccs.length > 0
              ? staffAccs
              : accounts
            : isShopRepay
              ? companyAccs.length > 0
                ? companyAccs
                : accounts
              : accounts;
          const editDestPool = isShopRepay
            ? staffAccs.length > 0
              ? staffAccs
              : accounts.filter((a) => a.id !== editingTx.account_id)
            : accounts.filter((a) => a.id !== editingTx.account_id);
          const showDest = editingTx.type === "transfer" || isShopRepay;
          const showCategory =
            editingTx.type === "income" || editingTx.type === "expense";

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700">Loại giao dịch</label>
                  <select
                    value={
                      editingTx.type === "advance"
                        ? "staff_paid_for_shop"
                        : editingTx.type === "reimbursement"
                          ? "shop_repay_staff"
                          : editingTx.type
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "staff_paid_for_shop") {
                        const defaultStaff =
                          staffAccs.find((a) => a.id === editingTx.account_id) ??
                          staffAccs[0];
                        setEditingTx({
                          ...editingTx,
                          type: "advance",
                          reference_type: "staff_paid_for_shop",
                          account_id: defaultStaff?.id ?? editingTx.account_id,
                          to_account_id: null,
                          category: "Nhân viên chi hộ",
                          related_person:
                            defaultStaff?.name ?? editingTx.related_person,
                        });
                      } else if (val === "shop_repay_staff") {
                        const defaultCompany =
                          companyAccs.find((a) => a.id === editingTx.account_id) ??
                          companyAccs[0];
                        const defaultStaff =
                          staffAccs.find((a) => a.id === editingTx.to_account_id) ??
                          staffAccs[0];
                        setEditingTx({
                          ...editingTx,
                          type: "reimbursement",
                          reference_type: "shop_repay_staff",
                          account_id: defaultCompany?.id ?? editingTx.account_id,
                          to_account_id: defaultStaff?.id ?? null,
                          category: "Shop trả lại tiền chi hộ",
                          related_person:
                            defaultStaff?.name ?? editingTx.related_person,
                        });
                      } else if (val === "transfer") {
                        const defaultDest =
                          editingTx.to_account_id &&
                          editingTx.to_account_id !== editingTx.account_id
                            ? editingTx.to_account_id
                            : accounts.find((a) => a.id !== editingTx.account_id)
                                ?.id ?? null;
                        setEditingTx({
                          ...editingTx,
                          type: "transfer",
                          reference_type: null,
                          to_account_id: defaultDest,
                        });
                      } else {
                        setEditingTx({
                          ...editingTx,
                          type: val as FinancialTxType,
                          reference_type: null,
                          to_account_id: null,
                        });
                      }
                    }}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                  >
                    <option value="income">Thực thu</option>
                    <option value="expense">Thực chi</option>
                    <option value="staff_paid_for_shop">
                      Nhân viên chi hộ (Shop nợ NV)
                    </option>
                    <option value="shop_repay_staff">
                      Shop trả lại tiền chi hộ cho NV
                    </option>
                    <option value="transfer">Chuyển nội bộ</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700">Ngày giao dịch</label>
                  <Input
                    type="date"
                    value={editingTx.tx_date}
                    onChange={(e) =>
                      setEditingTx({ ...editingTx, tx_date: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Số tiền (VNĐ)</label>
                <CurrencyInput
                  value={editingTx.amount}
                  onValueChange={(raw) =>
                    setEditingTx({ ...editingTx, amount: raw ? Number(raw) : 0 })
                  }
                  className="font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">
                  {isStaffPaid
                    ? "Tài khoản nhân viên"
                    : isShopRepay
                      ? "Tài khoản nguồn (Công ty)"
                      : editingTx.type === "transfer"
                        ? "Tài khoản nguồn"
                        : "Tài khoản"}
                </label>
                <select
                  value={editingTx.account_id}
                  onChange={(e) => {
                    const nextAccId = e.target.value;
                    const chosen = editSourcePool.find((a) => a.id === nextAccId);
                    const nextDest =
                      editingTx.type === "transfer" &&
                      editingTx.to_account_id === nextAccId
                        ? accounts.find((a) => a.id !== nextAccId)?.id ?? null
                        : editingTx.to_account_id;
                    setEditingTx({
                      ...editingTx,
                      account_id: nextAccId,
                      to_account_id: nextDest,
                      related_person: isStaffPaid
                        ? chosen?.name ?? editingTx.related_person
                        : editingTx.related_person,
                    });
                  }}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                >
                  {editSourcePool.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                    </option>
                  ))}
                </select>
              </div>

              {showDest && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700">
                    {isShopRepay
                      ? "Tài khoản đích (Nhân viên)"
                      : "Tài khoản đích"}
                  </label>
                  <select
                    value={editingTx.to_account_id ?? ""}
                    onChange={(e) => {
                      const nextDestId = e.target.value || null;
                      const chosenDest = editDestPool.find(
                        (a) => a.id === nextDestId
                      );
                      setEditingTx({
                        ...editingTx,
                        to_account_id: nextDestId,
                        related_person: isShopRepay
                          ? chosenDest?.name ?? editingTx.related_person
                          : editingTx.related_person,
                      });
                    }}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                  >
                    {editDestPool.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {showCategory && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700">Danh mục</label>
                  <Input
                    value={editingTx.category}
                    onChange={(e) =>
                      setEditingTx({ ...editingTx, category: e.target.value })
                    }
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Ghi chú</label>
                <Input
                  value={editingTx.note ?? ""}
                  onChange={(e) =>
                    setEditingTx({ ...editingTx, note: e.target.value })
                  }
                />
              </div>
            </div>
          );
        })()}
      </SideDrawer>

      <ConfirmDialog
        open={confirmSaveOpen}
        title={`Xác nhận lưu chỉnh sửa ${editingTx?.tx_code ?? ""}?`}
        description="Số dư tài khoản liên quan sẽ được tính lại tự động và lưu lịch sử kiểm toán."
        confirmLabel="Xác nhận lưu"
        destructive={false}
        busy={updateMutation.isPending}
        onConfirm={() => editingTx && updateMutation.mutate(editingTx)}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingTx)}
        title={`Xóa giao dịch ${deletingTx?.tx_code ?? ""}?`}
        description="Giao dịch sẽ bị xóa, số dư tài khoản liên quan được tính lại tự động và lưu đầy đủ vết trong nhật ký kiểm toán."
        confirmLabel="Xóa & Tính lại quỹ"
        busy={deleteMutation.isPending}
        onConfirm={() => deletingTx && deleteMutation.mutate(deletingTx.id)}
        onCancel={() => setDeletingTx(null)}
      />
    </div>
  );
}
