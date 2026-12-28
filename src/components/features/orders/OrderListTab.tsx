import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Pencil,
  Search,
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
import { CurrencyInput } from "@/components/ui/currency-input";
import { SideDrawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  inventoryService,
  orderService,
  type OrderView,
} from "@/services/local";
import type { OrderDeliveryStatus } from "@/types/domain";

type PaymentFilter = "all" | "unpaid" | "paid";

export function OrderListTab() {
  const queryClient = useQueryClient();

  const { data: orders = [] } = useQuery({
    queryKey: ["sales", "orders"],
    queryFn: () => orderService.listOrders(),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Inline xác nhận thu tiền, Side Drawer sửa & Modal xóa đơn
  const [collectingOrder, setCollectingOrder] = useState<OrderView | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectAccountId, setCollectAccountId] = useState("");
  const [editingOrder, setEditingOrder] = useState<OrderView | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<OrderView | null>(null);

  const companyAccounts = accounts.filter((a) => a.owner_type !== "staff");
  const staffAccounts = accounts.filter((a) => a.owner_type === "staff");
  const effectiveCollectAccountId = collectAccountId || accounts[0]?.id || "";

  const updateOrderMutation = useMutation({
    mutationFn: (ord: OrderView) =>
      orderService.updateOrder(ord.id, {
        order_date: ord.order_date,
        delivery_status: ord.delivery_status,
        note: ord.note,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setEditingOrder(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật đơn hàng ${updated.order_code}.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteOrderMutation = useMutation({
    mutationFn: (id: string) => orderService.deleteOrder(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setDeletingOrder(null);
      setFeedback({
        type: "success",
        message:
          "Đã xóa đơn hàng và tự động hoàn tồn kho thành phẩm, công nợ & số dư quỹ.",
      });
    },
    onError: (err: unknown) => {
      setDeletingOrder(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const collectPaymentMutation = useMutation({
    mutationFn: () => {
      if (!collectingOrder) throw new Error("Chưa chọn đơn hàng xác nhận thu.");
      return orderService.recordOrderPayment({
        order_id: collectingOrder.id,
        amount: Number(collectAmount),
        account_id: effectiveCollectAccountId,
        tx_date: todayLocalYmd(),
      });
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setFeedback({
        type: "success",
        message:
          updated.debt_amount <= 0
            ? `Đã xác nhận thu đủ tiền cho đơn ${updated.order_code} và cộng tiền vào quỹ.`
            : `Đã ghi nhận thu tiền cho đơn ${updated.order_code}. Công nợ còn lại: ${formatVND(updated.debt_amount)}.`,
      });
      setCollectingOrder(null);
      setCollectAmount("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const deliveryMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
    }: {
      orderId: string;
      status: OrderDeliveryStatus;
    }) => orderService.updateDeliveryStatus(orderId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const activeOrders = orders.filter((o) => o.delivery_status !== "cancelled");
  const totalRecognizedRevenue = activeOrders.reduce(
    (sum, o) => sum + o.total_amount,
    0
  );
  const totalCashCollected = activeOrders.reduce(
    (sum, o) => sum + o.paid_amount,
    0
  );
  const totalReceivables = activeOrders.reduce(
    (sum, o) => sum + o.debt_amount,
    0
  );
  const unpaidCount = orders.filter((o) => o.debt_amount > 0).length;
  const paidCount = orders.filter((o) => o.debt_amount <= 0).length;

  const normalizedQuery = searchTerm.trim().toLowerCase();
  const filteredOrders = orders.filter((ord) => {
    if (paymentFilter === "unpaid" && ord.debt_amount <= 0) return false;
    if (paymentFilter === "paid" && ord.debt_amount > 0) return false;
    if (!normalizedQuery) return true;
    return (
      ord.order_code.toLowerCase().includes(normalizedQuery) ||
      ord.customer_name.toLowerCase().includes(normalizedQuery) ||
      (ord.customer_code ?? "").toLowerCase().includes(normalizedQuery) ||
      (ord.customer_phone ?? "").toLowerCase().includes(normalizedQuery) ||
      (ord.note ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="space-y-6">
      {/* KPI tách bạch Doanh thu / Đã thu / Chờ xác nhận thu tiền */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Doanh thu ghi nhận (Tổng giá trị đơn)</CardDescription>
            <div className="text-2xl font-bold text-[#15803D] tabular-nums">
              {formatVND(totalRecognizedRevenue)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Tổng trên <strong className="tabular-nums">{orders.length}</strong> đơn hàng
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tiền thực tế đã thu vào quỹ</CardDescription>
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {formatVND(totalCashCollected)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            <strong className="tabular-nums text-[#15803D]">{paidCount}</strong> đơn đã xác nhận thu đủ
          </CardContent>
        </Card>

        <Card className={unpaidCount > 0 ? "border-red-200 bg-red-50/30" : undefined}>
          <CardHeader className="pb-2">
            <CardDescription>Chưa thu / Khách hàng còn nợ tiền gạo</CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              {formatVND(totalReceivables)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            <strong className="tabular-nums text-[#DC2626]">{unpaidCount}</strong> đơn chờ xác nhận thu tiền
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

      {/* Panel Xác nhận thu tiền nhanh cho đơn đang chờ thu */}
      {collectingOrder && (
        <Card className="border-amber-300 bg-amber-50/50">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm text-[#B45309]">
              <Banknote className="h-4 w-4" />
              Xác nhận thu tiền đơn {collectingOrder.order_code} —{" "}
              {collectingOrder.customer_name}
            </CardTitle>
            <CardDescription className="tabular-nums">
              Số tiền còn phải thu:{" "}
              <strong className="text-[#DC2626]">
                {formatVND(collectingOrder.debt_amount)}
              </strong>{" "}
              (Tự động cộng tiền vào tài khoản &amp; trừ công nợ khách hàng)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Số tiền khách thanh toán (VNĐ)
                </label>
                <CurrencyInput
                  value={collectAmount}
                  onValueChange={setCollectAmount}
                  className="w-44 bg-white font-semibold"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Tài khoản nhận tiền
                </label>
                <select
                  value={effectiveCollectAccountId}
                  onChange={(e) => setCollectAccountId(e.target.value)}
                  className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs text-slate-900"
                >
                  {companyAccounts.length > 0 && (
                    <optgroup label="Tài khoản công ty">
                      {companyAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          [Công ty] {acc.code} — {acc.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {staffAccounts.length > 0 && (
                    <optgroup label="Tài khoản nhân viên">
                      {staffAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          [NV] {acc.code} — {acc.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => collectPaymentMutation.mutate()}
                disabled={collectPaymentMutation.isPending}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  {collectPaymentMutation.isPending
                    ? "Đang lưu..."
                    : "Xác nhận đã thu tiền"}
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCollectingOrder(null)}
              >
                Hủy
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Bảng danh sách đơn hàng với cột Xác nhận thu tiền rõ ràng */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Danh sách đơn hàng</CardTitle>
              <CardDescription className="text-sm">
                Theo dõi trực quan trạng thái thu tiền từng đơn (đã thu đủ hay giao hàng xong mới thu).
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPaymentFilter("all")}
                  className={cn(
                    "rounded px-2.5 py-1.5 font-semibold transition-colors",
                    paymentFilter === "all"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Tất cả ({orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentFilter("unpaid")}
                  className={cn(
                    "rounded px-2.5 py-1.5 font-semibold transition-colors",
                    paymentFilter === "unpaid"
                      ? "bg-[#DC2626] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Chờ thu tiền ({unpaidCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentFilter("paid")}
                  className={cn(
                    "rounded px-2.5 py-1.5 font-semibold transition-colors",
                    paymentFilter === "paid"
                      ? "bg-[#15803D] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Đã thu đủ ({paidCount})
                </button>
              </div>

              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Tìm mã đơn, tên KH, SĐT..."
                  className="pl-8 text-xs"
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-4 py-3.5 font-semibold">
                  Mã đơn &amp; Khách hàng
                </th>
                <th className="px-4 py-3.5 font-semibold">Sản phẩm</th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  Doanh thu
                </th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  Thực thu
                </th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  Còn nợ
                </th>
                <th className="px-4 py-3.5 font-semibold">
                  Xác nhận thu tiền
                </th>
                <th className="px-4 py-3.5 font-semibold">
                  Giao hàng &amp; Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-10 text-center text-sm text-slate-400"
                  >
                    Không có đơn hàng nào phù hợp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((ord) => (
                  <tr
                    key={ord.id}
                    onClick={() => setEditingOrder({ ...ord })}
                    className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <div className="font-mono font-semibold text-slate-800">
                        {ord.order_code}
                      </div>
                      <div className="mt-0.5 font-medium text-slate-800">
                        {ord.customer_name}
                      </div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {ord.customer_code}
                        {ord.customer_phone ? ` • ${ord.customer_phone}` : ""} •{" "}
                        {ord.order_date}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">
                      {ord.items.length > 0 ? (
                        <ul className="space-y-0.5 text-xs tabular-nums">
                          {ord.items.map((item) => (
                            <li key={item.id}>
                              <strong>{item.quantity}x</strong> {item.sku_code}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-slate-400">{ord.note || "—"}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatVND(ord.total_amount)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#15803D] tabular-nums">
                      {formatVND(ord.paid_amount)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold tabular-nums">
                      <span
                        className={
                          ord.debt_amount > 0
                            ? "text-[#DC2626]"
                            : "text-slate-400"
                        }
                      >
                        {formatVND(ord.debt_amount)}
                      </span>
                    </td>
                    <td
                      className="px-4 py-3.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {ord.payment_status === "paid" ? (
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#15803D]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Đã thu đủ</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-start gap-1.5">
                          <Badge
                            variant={
                              ord.payment_status === "partial"
                                ? "pending"
                                : "danger"
                            }
                            className="inline-flex items-center gap-1"
                          >
                            <Clock className="h-3 w-3" />
                            <span>
                              {ord.payment_status === "partial"
                                ? "Thu 1 phần"
                                : "Chưa thu tiền"}
                            </span>
                          </Badge>
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => {
                              setCollectingOrder(ord);
                              setCollectAmount(String(ord.debt_amount));
                            }}
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            <span>Xác nhận đã thu</span>
                          </Button>
                        </div>
                      )}
                    </td>
                    <td
                      className="px-4 py-3.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={ord.delivery_status}
                          onChange={(e) =>
                            deliveryMutation.mutate({
                              orderId: ord.id,
                              status: e.target.value as OrderDeliveryStatus,
                            })
                          }
                          className="h-8 rounded border border-[#E2E8F0] bg-white px-2 text-xs text-slate-700"
                        >
                          <option value="pending">Chờ giao</option>
                          <option value="shipping">Đang giao</option>
                          <option value="delivered">Đã giao</option>
                        </select>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingOrder({ ...ord })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Sửa</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDeletingOrder(ord)}
                          className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Xóa</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <SideDrawer
        open={Boolean(editingOrder)}
        onClose={() => setEditingOrder(null)}
        title={`Chi tiết đơn hàng ${editingOrder?.order_code ?? ""}`}
        description="Xem mặt hàng trong đơn và cập nhật ngày lập, giao hàng, ghi chú."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingOrder(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() =>
                editingOrder && updateOrderMutation.mutate(editingOrder)
              }
              disabled={updateOrderMutation.isPending}
            >
              Lưu thay đổi
            </Button>
          </>
        }
      >
        {editingOrder && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm space-y-1 tabular-nums">
              <div>
                <strong>Khách hàng:</strong> {editingOrder.customer_code} —{" "}
                {editingOrder.customer_name}
              </div>
              <div>
                <strong>Tổng đơn:</strong>{" "}
                {formatVND(editingOrder.total_amount)} •{" "}
                <strong>Đã thu:</strong> {formatVND(editingOrder.paid_amount)} •{" "}
                <strong>Còn nợ:</strong> {formatVND(editingOrder.debt_amount)}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Ngày lập đơn
              </label>
              <Input
                type="date"
                value={editingOrder.order_date}
                onChange={(e) =>
                  setEditingOrder({ ...editingOrder, order_date: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Trạng thái giao hàng
              </label>
              <select
                value={editingOrder.delivery_status}
                onChange={(e) =>
                  setEditingOrder({
                    ...editingOrder,
                    delivery_status: e.target.value as OrderDeliveryStatus,
                  })
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                <option value="pending">Chờ giao</option>
                <option value="shipping">Đang giao</option>
                <option value="delivered">Đã giao</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Ghi chú
              </label>
              <Input
                value={editingOrder.note ?? ""}
                onChange={(e) =>
                  setEditingOrder({ ...editingOrder, note: e.target.value })
                }
              />
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingOrder)}
        title={`Xóa đơn hàng ${deletingOrder?.order_code ?? ""}?`}
        description="Hệ thống sẽ tự động hoàn lại tồn kho thành phẩm, trừ lại công nợ khách hàng và hoàn lại số tiền đã thu vào quỹ."
        confirmLabel="Xóa & Hoàn kho"
        busy={deleteOrderMutation.isPending}
        onConfirm={() =>
          deletingOrder && deleteOrderMutation.mutate(deletingOrder.id)
        }
        onCancel={() => setDeletingOrder(null)}
      />
    </div>
  );
}
