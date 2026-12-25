import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Pencil,
  Plus,
  ShoppingBag,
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
import { formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { inventoryService, orderService, type OrderView } from "@/services/local";
import type { OrderDeliveryStatus } from "@/types/domain";

interface DraftLine {
  product_sku_id: string;
  quantity: number;
  unit_price: number;
}

export function OrdersTab() {
  const queryClient = useQueryClient();

  const { data: orders = [] } = useQuery({
    queryKey: ["sales", "orders"],
    queryFn: () => orderService.listOrders(),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ["sales", "customers"],
    queryFn: () => orderService.listCustomers(),
  });
  const { data: skus = [] } = useQuery({
    queryKey: ["inventory", "product-skus"],
    queryFn: () => inventoryService.listProductSkus(),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const [customerId, setCustomerId] = useState("");
  const [orderDate, setOrderDate] = useState(todayLocalYmd());
  const [deliveryStatus, setDeliveryStatus] =
    useState<OrderDeliveryStatus>("shipping");
  const [paymentMode, setPaymentMode] = useState<"paid" | "partial" | "pending">(
    "paid"
  );
  const [partialPaidAmount, setPartialPaidAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Inline thu nợ, Side Drawer sửa & Modal xóa đơn
  const [collectingOrder, setCollectingOrder] = useState<OrderView | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectAccountId, setCollectAccountId] = useState("");
  const [editingOrder, setEditingOrder] = useState<OrderView | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<OrderView | null>(null);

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
        message: "Đã xóa đơn hàng và tự động hoàn tồn kho thành phẩm, công nợ & số dư quỹ.",
      });
    },
    onError: (err: unknown) => {
      setDeletingOrder(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const selectedCustomerId = customerId || customers[0]?.id || "";
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const selectedAccountId = accountId || accounts[0]?.id || "";
  const effectiveCollectAccountId = collectAccountId || accounts[0]?.id || "";

  const activeLines: DraftLine[] =
    lines.length > 0
      ? lines
      : skus[0]
        ? [
            {
              product_sku_id: skus[0].id,
              quantity: 1,
              unit_price:
                selectedCustomer?.customer_type === "wholesale"
                  ? skus[0].wholesale_price
                  : skus[0].retail_price,
            },
          ]
        : [];

  const totalAmount = activeLines.reduce(
    (sum, l) => sum + Math.max(0, l.quantity) * Math.max(0, l.unit_price),
    0
  );

  const effectivePaidAmount =
    paymentMode === "paid"
      ? totalAmount
      : paymentMode === "pending"
        ? 0
        : Math.max(0, Math.round(Number(partialPaidAmount) || 0));

  const effectiveDebtAmount = Math.max(0, totalAmount - effectivePaidAmount);

  // Kiểm tra tồn kho từng dòng để cảnh báo sớm
  const skuRequiredMap = new Map<string, number>();
  for (const line of activeLines) {
    skuRequiredMap.set(
      line.product_sku_id,
      (skuRequiredMap.get(line.product_sku_id) ?? 0) + line.quantity
    );
  }
  const stockShortageMessage = (() => {
    for (const [skuId, needed] of skuRequiredMap.entries()) {
      const sku = skus.find((s) => s.id === skuId);
      if (sku && needed > sku.stock_quantity) {
        return `Không đủ tồn kho ${sku.sku_code} (còn ${sku.stock_quantity} túi, cần ${needed} túi).`;
      }
    }
    return null;
  })();

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    const nextCust = customers.find((c) => c.id === nextCustomerId);
    if (!nextCust) return;
    setLines((prev) =>
      (prev.length > 0 ? prev : activeLines).map((line) => {
        const sku = skus.find((s) => s.id === line.product_sku_id);
        if (!sku) return line;
        return {
          ...line,
          unit_price:
            nextCust.customer_type === "wholesale"
              ? sku.wholesale_price
              : sku.retail_price,
        };
      })
    );
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    const base = lines.length > 0 ? [...lines] : [...activeLines];
    const current = { ...base[idx], ...patch };
    if (patch.product_sku_id) {
      const sku = skus.find((s) => s.id === patch.product_sku_id);
      if (sku) {
        current.unit_price =
          selectedCustomer?.customer_type === "wholesale"
            ? sku.wholesale_price
            : sku.retail_price;
      }
    }
    base[idx] = current;
    setLines(base);
  };

  const addLine = () => {
    if (!skus.length) return;
    const base = lines.length > 0 ? [...lines] : [...activeLines];
    const defaultSku = skus[0];
    base.push({
      product_sku_id: defaultSku.id,
      quantity: 1,
      unit_price:
        selectedCustomer?.customer_type === "wholesale"
          ? defaultSku.wholesale_price
          : defaultSku.retail_price,
    });
    setLines(base);
  };

  const removeLine = (idx: number) => {
    const base = lines.length > 0 ? [...lines] : [...activeLines];
    if (base.length <= 1) return;
    base.splice(idx, 1);
    setLines(base);
  };

  const createOrderMutation = useMutation({
    mutationFn: () =>
      orderService.createOrder({
        customer_id: selectedCustomerId,
        order_date: orderDate,
        items: activeLines,
        paid_amount: effectivePaidAmount,
        account_id: effectivePaidAmount > 0 ? selectedAccountId : null,
        delivery_status: deliveryStatus,
        note,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setFeedback({
        type: "success",
        message: `Đã xác nhận đơn ${created.order_code}: Doanh thu ${formatVND(created.total_amount)}, Thực thu ${formatVND(created.paid_amount)}, Công nợ ${formatVND(created.debt_amount)}. Đã tự động trừ tồn kho thành phẩm.`,
      });
      setLines([]);
      setPartialPaidAmount("");
      setNote("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const collectPaymentMutation = useMutation({
    mutationFn: () => {
      if (!collectingOrder) throw new Error("Chưa chọn đơn hàng thu nợ.");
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
        message: `Đã thu nợ đơn ${updated.order_code}. Công nợ còn lại: ${formatVND(updated.debt_amount)}.`,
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

  const handleSubmitOrder = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    createOrderMutation.mutate();
  };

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

  return (
    <div className="space-y-6">
      {/* KPI tách bạch Doanh thu ghi nhận / Thực thu / Công nợ phải thu */}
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
            Tách biệt rõ với doanh thu bán chịu
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Công nợ khách hàng phải thu</CardDescription>
            <div className="text-2xl font-bold text-[#DC2626] tabular-nums">
              {formatVND(totalReceivables)}
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Các đơn thu 1 phần hoặc đang ghi nợ
          </CardContent>
        </Card>
      </div>

      {/* Form Tạo đơn hàng mới */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#15803D]" />
            Tạo đơn bán hàng mới
          </CardTitle>
          <CardDescription>
            Xác nhận đơn sẽ tự động trừ tồn kho thành phẩm. Không cho phép bán vượt tồn kho.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {(customers.length === 0 || skus.length === 0) && (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {customers.length === 0 && skus.length === 0
                  ? "Chưa có khách hàng và mã thành phẩm. Vui lòng tạo Khách hàng (tab bên cạnh) và Thành phẩm đóng túi (mục Kho) trước khi lên đơn."
                  : customers.length === 0
                    ? "Chưa có khách hàng nào. Vui lòng chuyển sang tab Khách hàng để thêm khách mới trước."
                    : "Chưa có mã thành phẩm đóng túi nào trong kho để bán."}
              </span>
            </div>
          )}
          <form onSubmit={handleSubmitOrder} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Khách hàng / Đại lý *
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.customer_code} — {c.name} (
                      {c.customer_type === "wholesale" ? "Sỉ" : "Lẻ"})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Ngày lập đơn *
                </label>
                <Input
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Trạng thái giao hàng
                </label>
                <select
                  value={deliveryStatus}
                  onChange={(e) =>
                    setDeliveryStatus(e.target.value as OrderDeliveryStatus)
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value="pending">Chờ đóng gói / lấy hàng</option>
                  <option value="shipping">Đang giao hàng</option>
                  <option value="delivered">Đã giao thành công</option>
                </select>
              </div>
            </div>

            {/* Danh sách dòng sản phẩm SKU */}
            <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Chi tiết mặt hàng thành phẩm
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addLine}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm dòng SKU</span>
                </Button>
              </div>

              <div className="space-y-2">
                {activeLines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 md:grid-cols-12 items-center"
                  >
                    <div className="md:col-span-5">
                      <select
                        value={line.product_sku_id}
                        onChange={(e) =>
                          updateLine(idx, { product_sku_id: e.target.value })
                        }
                        className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-slate-900"
                      >
                        {skus.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.sku_code} — {s.name} (Tồn: {s.stock_quantity} túi)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <Input
                        type="number"
                        min="1"
                        value={line.quantity === 0 ? "" : line.quantity}
                        onChange={(e) =>
                          updateLine(idx, {
                            quantity: e.target.value === "" ? 0 : Math.max(0, Math.round(Number(e.target.value))),
                          })
                        }
                        onBlur={() => {
                          if (!line.quantity || line.quantity < 1) {
                            updateLine(idx, { quantity: 1 });
                          }
                        }}
                        className="tabular-nums text-xs"
                        placeholder="SL túi"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <CurrencyInput
                        value={line.unit_price}
                        onValueChange={(raw) =>
                          updateLine(idx, {
                            unit_price: raw ? Number(raw) : 0,
                          })
                        }
                        className="text-xs"
                        placeholder="Đơn giá"
                      />
                    </div>
                    <div className="md:col-span-2 text-right text-xs font-semibold text-slate-800 tabular-nums">
                      {formatVND(line.quantity * line.unit_price)}
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        disabled={activeLines.length <= 1}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-[#DC2626] disabled:opacity-30"
                        title="Xóa dòng"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Thanh toán & Công nợ */}
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#E2E8F0] bg-white p-3.5 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Hình thức thanh toán
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) =>
                    setPaymentMode(
                      e.target.value as "paid" | "partial" | "pending"
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value="paid">Thu đủ ngay</option>
                  <option value="partial">Thu 1 phần + Ghi nợ</option>
                  <option value="pending">Ghi nợ toàn bộ</option>
                </select>
              </div>

              {paymentMode === "partial" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Số tiền khách trả trước (VNĐ) *
                  </label>
                  <CurrencyInput
                    value={partialPaidAmount}
                    onValueChange={setPartialPaidAmount}
                    placeholder="VD: 100.000"
                    required
                  />
                </div>
              )}

              {paymentMode !== "pending" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Tài khoản nhận tiền *
                  </label>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatVND(acc.current_balance)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú giao hàng / hẹn tất toán công nợ..."
                className="max-w-md"
              />
              <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                <div>
                  Doanh thu:{" "}
                  <strong className="text-slate-900">
                    {formatVND(totalAmount)}
                  </strong>
                </div>
                <div>
                  Thực thu:{" "}
                  <strong className="text-[#15803D]">
                    {formatVND(effectivePaidAmount)}
                  </strong>
                </div>
                <div>
                  Công nợ:{" "}
                  <strong className="text-[#DC2626]">
                    {formatVND(effectiveDebtAmount)}
                  </strong>
                </div>
                <Button
                  type="submit"
                  disabled={
                    createOrderMutation.isPending || Boolean(stockShortageMessage)
                  }
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {createOrderMutation.isPending
                      ? "Đang lưu..."
                      : "Xác nhận đơn & Xuất kho"}
                  </span>
                </Button>
              </div>
            </div>

            {stockShortageMessage && (
              <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{stockShortageMessage}</span>
              </div>
            )}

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

      {/* Panel Thu nợ nhanh nếu đang chọn 1 đơn có công nợ */}
      {collectingOrder && (
        <Card className="border-amber-300 bg-amber-50/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm text-[#B45309]">
              <Banknote className="h-4 w-4" />
              Thu công nợ bổ sung cho đơn {collectingOrder.order_code} —{" "}
              {collectingOrder.customer_name}
            </CardTitle>
            <CardDescription className="tabular-nums">
              Công nợ còn lại: <strong>{formatVND(collectingOrder.debt_amount)}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Số tiền thu (VNĐ)
                </label>
                <CurrencyInput
                  value={collectAmount}
                  onValueChange={setCollectAmount}
                  className="w-44 bg-white font-semibold"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">
                  Tài khoản nhận
                </label>
                <select
                  value={effectiveCollectAccountId}
                  onChange={(e) => setCollectAccountId(e.target.value)}
                  className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs text-slate-900"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => collectPaymentMutation.mutate()}
                disabled={collectPaymentMutation.isPending}
              >
                Xác nhận thu nợ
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

      {/* Bảng danh sách đơn hàng */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="text-base">Danh sách đơn hàng</CardTitle>
          <CardDescription className="text-sm">
            Bấm vào đơn hàng để xem chi tiết, sửa trạng thái hoặc xóa (tự động hoàn tồn kho &amp; quỹ).
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã đơn &amp; Khách hàng</th>
                <th className="px-5 py-3.5 font-semibold">Sản phẩm</th>
                <th className="px-5 py-3.5 font-semibold text-right">Doanh thu</th>
                <th className="px-5 py-3.5 font-semibold text-right">Thực thu</th>
                <th className="px-5 py-3.5 font-semibold text-right">Công nợ</th>
                <th className="px-5 py-3.5 font-semibold">Giao hàng &amp; Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {orders.map((ord) => (
                <tr
                  key={ord.id}
                  onClick={() => setEditingOrder({ ...ord })}
                  className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-slate-800">
                        {ord.order_code}
                      </span>
                      <Badge
                        variant={
                          ord.payment_status === "paid"
                            ? "default"
                            : ord.payment_status === "partial"
                              ? "pending"
                              : "danger"
                        }
                      >
                        {ord.payment_status === "paid"
                          ? "Đã thu đủ"
                          : ord.payment_status === "partial"
                            ? "Thu 1 phần"
                            : "Chưa thu"}
                      </Badge>
                    </div>
                    <div className="mt-1 font-medium text-slate-700">
                      {ord.customer_name}
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      Ngày: {ord.order_date}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {ord.items.length > 0 ? (
                      <ul className="space-y-0.5 tabular-nums">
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
                  <td className="px-5 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                    {formatVND(ord.total_amount)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-semibold text-[#15803D] tabular-nums">
                    {formatVND(ord.paid_amount)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold tabular-nums">
                    <span
                      className={
                        ord.debt_amount > 0 ? "text-[#DC2626]" : "text-slate-400"
                      }
                    >
                      {formatVND(ord.debt_amount)}
                    </span>
                  </td>
                  <td
                    className="px-5 py-3.5"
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

                      {ord.debt_amount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setCollectingOrder(ord);
                            setCollectAmount(String(ord.debt_amount));
                          }}
                        >
                          Thu nợ
                        </Button>
                      )}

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
              ))}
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
                <strong>Khách hàng:</strong> {editingOrder.customer_name}
              </div>
              <div>
                <strong>Tổng đơn:</strong> {formatVND(editingOrder.total_amount)} •{" "}
                <strong>Đã thu:</strong> {formatVND(editingOrder.paid_amount)} •{" "}
                <strong>Còn nợ:</strong> {formatVND(editingOrder.debt_amount)}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Ngày lập đơn</label>
              <Input
                type="date"
                value={editingOrder.order_date}
                onChange={(e) =>
                  setEditingOrder({ ...editingOrder, order_date: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Trạng thái giao hàng</label>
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
              <label className="text-sm font-medium text-slate-700">Ghi chú</label>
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
        onConfirm={() => deletingOrder && deleteOrderMutation.mutate(deletingOrder.id)}
        onCancel={() => setDeletingOrder(null)}
      />
    </div>
  );
}
