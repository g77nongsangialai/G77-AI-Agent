import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Plus,
  ShoppingBag,
  Trash2,
  UserCheck,
  UserPlus,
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
import { Input } from "@/components/ui/input";
import { formatVND, getErrorMessage, todayLocalYmd } from "@/lib/format";
import { inventoryService, orderService } from "@/services/local";
import type { Customer, CustomerType, OrderDeliveryStatus } from "@/types/domain";
import { cn } from "@/lib/utils";

interface DraftLine {
  product_sku_id: string;
  quantity: number;
  unit_price: number;
}

interface CreateOrderTabProps {
  onNavigateTab?: (tab: "orders-list" | "customers") => void;
}

export function CreateOrderTab({ onNavigateTab }: CreateOrderTabProps) {
  const queryClient = useQueryClient();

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

  // Chế độ khách hàng: khách đã từng mua vs tạo khách hàng mới ngay trong đơn
  const [customerMode, setCustomerMode] = useState<"existing" | "new">(
    "existing"
  );
  const [customerId, setCustomerId] = useState("");

  // Thông tin khách hàng mới (khi chọn customerMode === "new")
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerType, setNewCustomerType] =
    useState<CustomerType>("retail");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerAddress, setNewCustomerAddress] = useState("");
  const [newCustomerNotes, setNewCustomerNotes] = useState("");

  // Thông tin đơn hàng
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
    createdNewCustomer?: boolean;
  } | null>(null);

  // Tự chuyển sang chế độ Khách mới nếu chưa có khách hàng nào trong hệ thống
  const effectiveCustomerMode: "existing" | "new" =
    customers.length === 0 ? "new" : customerMode;

  const selectedCustomerId = customerId || customers[0]?.id || "";
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const activeCustomerType: CustomerType =
    effectiveCustomerMode === "new"
      ? newCustomerType
      : selectedCustomer?.customer_type ?? "retail";

  const companyAccounts = accounts.filter((a) => a.owner_type !== "staff");
  const staffAccounts = accounts.filter((a) => a.owner_type === "staff");
  const selectedAccountId = accountId || accounts[0]?.id || "";

  // Gợi ý khách cũ nếu người dùng đang ở chế độ Khách mới nhưng gõ trùng SĐT hoặc tên
  const matchedExistingCustomer: Customer | undefined =
    effectiveCustomerMode === "new"
      ? (() => {
          const cleanPhone = newCustomerPhone.replace(/\s+/g, "").trim();
          const cleanName = newCustomerName.trim().toLowerCase();
          if (cleanPhone.length >= 8) {
            const byPhone = customers.find(
              (c) =>
                (c.phone ?? "").replace(/\s+/g, "").trim() === cleanPhone
            );
            if (byPhone) return byPhone;
          }
          if (cleanName.length >= 3) {
            return customers.find(
              (c) => c.name.trim().toLowerCase() === cleanName
            );
          }
          return undefined;
        })()
      : undefined;

  const activeLines: DraftLine[] =
    lines.length > 0
      ? lines
      : skus[0]
        ? [
            {
              product_sku_id: skus[0].id,
              quantity: 1,
              unit_price:
                activeCustomerType === "wholesale"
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

  const syncLinePricesForCustomerType = (nextType: CustomerType) => {
    setLines((prev) =>
      (prev.length > 0 ? prev : activeLines).map((line) => {
        const sku = skus.find((s) => s.id === line.product_sku_id);
        if (!sku) return line;
        return {
          ...line,
          unit_price:
            nextType === "wholesale" ? sku.wholesale_price : sku.retail_price,
        };
      })
    );
  };

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    const nextCust = customers.find((c) => c.id === nextCustomerId);
    if (!nextCust) return;
    syncLinePricesForCustomerType(nextCust.customer_type);
  };

  const handleNewCustomerTypeChange = (nextType: CustomerType) => {
    setNewCustomerType(nextType);
    syncLinePricesForCustomerType(nextType);
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    const base = lines.length > 0 ? [...lines] : [...activeLines];
    const current = { ...base[idx], ...patch };
    if (patch.product_sku_id) {
      const sku = skus.find((s) => s.id === patch.product_sku_id);
      if (sku) {
        current.unit_price =
          activeCustomerType === "wholesale"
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
        activeCustomerType === "wholesale"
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
    mutationFn: async () => {
      const orderPayload = {
        order_date: orderDate,
        items: activeLines,
        paid_amount: effectivePaidAmount,
        account_id: effectivePaidAmount > 0 ? selectedAccountId : null,
        delivery_status: deliveryStatus,
        note,
      };

      if (effectiveCustomerMode === "new") {
        const result = await orderService.createOrderWithNewCustomer(
          {
            name: newCustomerName,
            customer_type: newCustomerType,
            phone: newCustomerPhone,
            address: newCustomerAddress,
            notes: newCustomerNotes,
          },
          orderPayload
        );
        return {
          order: result.order,
          createdCustomer: result.customer,
        };
      }

      if (!selectedCustomerId) {
        throw new Error("Vui lòng chọn khách hàng hoặc chuyển sang Khách hàng mới.");
      }

      const order = await orderService.createOrder({
        ...orderPayload,
        customer_id: selectedCustomerId,
      });
      return {
        order,
        createdCustomer: null as Customer | null,
      };
    },
    onSuccess: ({ order, createdCustomer }) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });

      const customerMsg = createdCustomer
        ? ` Đã tự tạo khách hàng mới ${createdCustomer.customer_code} (${createdCustomer.name}) vào Danh sách khách hàng.`
        : "";
      const paymentMsg =
        order.payment_status === "paid"
          ? ` Đã tự động cộng ${formatVND(order.paid_amount)} vào tài khoản quỹ.`
          : ` Còn ${formatVND(order.debt_amount)} chưa thu — đã ghi vào công nợ & chờ xác nhận thu tiền trong Danh sách đơn hàng.`;

      setFeedback({
        type: "success",
        message: `Đã tạo đơn ${order.order_code} (${formatVND(order.total_amount)}).${customerMsg}${paymentMsg}`,
        createdNewCustomer: Boolean(createdCustomer),
      });

      setLines([]);
      setPartialPaidAmount("");
      setNote("");
      if (createdCustomer) {
        setNewCustomerName("");
        setNewCustomerPhone("");
        setNewCustomerAddress("");
        setNewCustomerNotes("");
        setCustomerMode("existing");
        setCustomerId(createdCustomer.id);
      }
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

  return (
    <Card>
      <CardHeader className="border-b border-[#E2E8F0] pb-4">
        <CardTitle className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[#15803D]" />
          Tạo đơn bán hàng mới
        </CardTitle>
        <CardDescription>
          Chọn khách hàng đã từng mua hoặc tạo mã khách hàng mới ngay tại đây. Đơn hàng sau khi tạo sẽ tự chuyển sang mục Danh sách đơn hàng.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-5">
        {skus.length === 0 && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Chưa có mã thành phẩm đóng túi nào trong kho để bán. Vui lòng tạo Thành phẩm ở mục Kho &amp; Sản phẩm trước khi lên đơn.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmitOrder} className="space-y-5">
          {/* Bước 1: Thông tin Khách hàng (Gộp chọn khách cũ & tạo mã khách mới) */}
          <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                1. Thông tin khách hàng *
              </span>
              <div className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5">
                <button
                  type="button"
                  disabled={customers.length === 0}
                  onClick={() => {
                    setCustomerMode("existing");
                    if (selectedCustomer) {
                      syncLinePricesForCustomerType(
                        selectedCustomer.customer_type
                      );
                    }
                  }}
                  className={cn(
                    "flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40",
                    effectiveCustomerMode === "existing"
                      ? "bg-[#15803D] text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  )}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Khách đã từng mua ({customers.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode("new");
                    syncLinePricesForCustomerType(newCustomerType);
                  }}
                  className={cn(
                    "flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors",
                    effectiveCustomerMode === "new"
                      ? "bg-[#15803D] text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  )}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Khách hàng mới</span>
                </button>
              </div>
            </div>

            {effectiveCustomerMode === "existing" ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-xs font-medium text-slate-700">
                    Chọn từ Danh sách khách hàng *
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
                        {c.phone ? ` • ${c.phone}` : ""}
                        {c.receivable_balance > 0
                          ? ` • Đang nợ ${formatVND(c.receivable_balance)}`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end pb-1">
                  {selectedCustomer && (
                    <div className="text-xs text-slate-500">
                      Bảng giá áp dụng:{" "}
                      <Badge
                        variant={
                          selectedCustomer.customer_type === "wholesale"
                            ? "harvest"
                            : "secondary"
                        }
                      >
                        {selectedCustomer.customer_type === "wholesale"
                          ? "Giá đại lý sỉ"
                          : "Giá bán lẻ"}
                      </Badge>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
                  <span>
                    Hệ thống sẽ <strong>tự động tạo mã khách hàng mới (KH-xxx)</strong> và lưu vào mục Danh sách khách hàng sau khi xác nhận đơn.
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      Tên khách hàng / Cửa hàng *
                    </label>
                    <Input
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      placeholder="VD: Chị Lan / Tạp hóa An Nhiên"
                      className="bg-white"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      Nhóm khách hàng *
                    </label>
                    <select
                      value={newCustomerType}
                      onChange={(e) =>
                        handleNewCustomerTypeChange(
                          e.target.value as CustomerType
                        )
                      }
                      className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="retail">Khách lẻ (Giá bán lẻ)</option>
                      <option value="wholesale">Đại lý sỉ (Giá bán sỉ)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      Số điện thoại
                    </label>
                    <Input
                      value={newCustomerPhone}
                      onChange={(e) => setNewCustomerPhone(e.target.value)}
                      placeholder="09xx xxx xxx"
                      className="bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Input
                    value={newCustomerAddress}
                    onChange={(e) => setNewCustomerAddress(e.target.value)}
                    placeholder="Địa chỉ giao gạo (tùy chọn)..."
                    className="bg-white"
                  />
                  <Input
                    value={newCustomerNotes}
                    onChange={(e) => setNewCustomerNotes(e.target.value)}
                    placeholder="Ghi chú khách hàng (tùy chọn)..."
                    className="bg-white"
                  />
                </div>

                {matchedExistingCustomer && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span>
                      Khách hàng{" "}
                      <strong>
                        {matchedExistingCustomer.customer_code} —{" "}
                        {matchedExistingCustomer.name}
                      </strong>{" "}
                      đã có trong Danh sách khách hàng.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setCustomerMode("existing");
                        handleCustomerChange(matchedExistingCustomer.id);
                      }}
                    >
                      Chọn khách hàng cũ này
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bước 2: Ngày lập đơn & Trạng thái giao hàng */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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

          {/* Bước 3: Danh sách dòng sản phẩm SKU */}
          <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                2. Chi tiết mặt hàng thành phẩm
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
                          quantity:
                            e.target.value === ""
                              ? 0
                              : Math.max(0, Math.round(Number(e.target.value))),
                        })
                      }
                      onBlur={() => {
                        if (!line.quantity || line.quantity < 1) {
                          updateLine(idx, { quantity: 1 });
                        }
                      }}
                      className="tabular-nums text-xs bg-white"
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
                      className="text-xs bg-white"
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

          {/* Bước 4: Thanh toán & Công nợ */}
          <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-white p-4">
            <div className="text-xs font-semibold text-slate-800">
              3. Thanh toán &amp; Thu tiền
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
                  <option value="paid">
                    Đã thanh toán đủ (Tự cộng tiền vào quỹ)
                  </option>
                  <option value="partial">
                    Thu 1 phần + Ghi nợ phần còn lại
                  </option>
                  <option value="pending">
                    Chưa thu tiền (Giao hàng rồi thu / Ghi nợ)
                  </option>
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

              {paymentMode !== "pending" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Tài khoản nhận tiền *
                  </label>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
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
                      <optgroup label="Tài khoản nhân viên">
                        {staffAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            [NV] {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              ) : (
                <div className="flex items-end pb-1 md:col-span-2 text-xs text-amber-800">
                  Đơn chưa thu tiền sẽ tự động liên kết sang mục{" "}
                  <strong className="mx-1">Khách hàng còn nợ tiền gạo</strong>{" "}
                  và chờ xác nhận thu tiền tại mục{" "}
                  <strong className="ml-1">Danh sách đơn hàng</strong>.
                </div>
              )}
            </div>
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
                  createOrderMutation.isPending ||
                  Boolean(stockShortageMessage) ||
                  skus.length === 0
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
              className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
                  : "border-red-200 bg-red-50 text-[#DC2626]"
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              {feedback.type === "success" && onNavigateTab && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 bg-white text-xs"
                    onClick={() => onNavigateTab("orders-list")}
                  >
                    <span>Xem Danh sách đơn hàng</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                  {feedback.createdNewCustomer && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 bg-white text-xs"
                      onClick={() => onNavigateTab("customers")}
                    >
                      <span>Xem Danh sách khách hàng</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
