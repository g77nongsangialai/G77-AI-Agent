import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Save,
  ShoppingBag,
  Smartphone,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatDateTimeVN, formatVND, todayLocalYmd } from "@/lib/format";
import { stripVietnameseDiacritics } from "@/lib/vietnamese";
import type {
  ApprovePendingEntryInput,
  UpdateImportedEntryInput,
} from "@/services/cloud/inboxService";
import type { PendingEntry, PendingEntryType } from "@/types/cloud";
import type {
  Account,
  Customer,
  CustomerType,
  OrderDeliveryStatus,
  ProductSKU,
} from "@/types/domain";

const TYPE_LABELS: Record<PendingEntryType, string> = {
  income: "Thu tiền",
  expense: "Chi phí",
  advance: "NV chi hộ",
  order: "Đơn mới",
};

const NEW_CUSTOMER_VALUE = "__new__";

interface DraftOrderLine {
  product_sku_id: string;
  quantity: string;
  unit_price: string;
}

interface InboxReviewCardProps {
  entry: PendingEntry;
  accounts: Account[];
  customers: Customer[];
  skus: ProductSKU[];
  isBusy: boolean;
  onApprove: (payload: ApprovePendingEntryInput) => void;
  onReject: (entryId: string) => void;
  onReopen: (entryId: string) => void;
  onUpdateImported: (payload: UpdateImportedEntryInput) => void;
  onDelete: (entry: PendingEntry) => void;
}

function normalizePhoneDigits(raw?: string | null): string {
  return (raw ?? "").replace(/\D/g, "");
}

function findMatchingCustomerId(
  customers: Customer[],
  name?: string,
  phone?: string
): string {
  const phoneDigits = normalizePhoneDigits(phone);
  if (phoneDigits.length >= 8) {
    const byPhone = customers.find(
      (c) => normalizePhoneDigits(c.phone) === phoneDigits
    );
    if (byPhone) return byPhone.id;
  }

  const normName = stripVietnameseDiacritics((name ?? "").trim().toLowerCase());
  if (normName.length >= 2) {
    const byName = customers.find(
      (c) =>
        stripVietnameseDiacritics(c.name.trim().toLowerCase()) === normName
    );
    if (byName) return byName.id;
  }

  return NEW_CUSTOMER_VALUE;
}

export function InboxReviewCard({
  entry,
  accounts,
  customers,
  skus,
  isBusy,
  onApprove,
  onReject,
  onReopen,
  onUpdateImported,
  onDelete,
}: InboxReviewCardProps) {
  const isPending = entry.status === "pending";
  const isImported = entry.status === "imported";
  const isRejected = entry.status === "rejected";

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [entryType, setEntryType] = useState<PendingEntryType>(entry.entry_type);
  const [title, setTitle] = useState(entry.payload.title ?? "");
  const [amount, setAmount] = useState(String(entry.payload.amount ?? 0));
  const [relatedPerson, setRelatedPerson] = useState(
    entry.payload.related_person ?? ""
  );
  const [note, setNote] = useState(entry.payload.note ?? "");
  const [accountId, setAccountId] = useState(
    entry.payload.imported_account_id ?? accounts[0]?.id ?? ""
  );
  const [txDate, setTxDate] = useState(
    entry.payload.imported_tx_date ||
      (entry.remote_created_at
        ? todayLocalYmd(new Date(entry.remote_created_at))
        : todayLocalYmd())
  );

  // State riêng cho duyệt Đơn mới (Hướng 2A: Tạo Mã KH + Chọn SKU trừ kho)
  const activeSkus = useMemo(
    () => skus.filter((s) => s.is_active === 1),
    [skus]
  );
  const defaultSku = useMemo(
    () => activeSkus.find((s) => s.stock_quantity > 0) ?? activeSkus[0],
    [activeSkus]
  );

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(() =>
    findMatchingCustomerId(
      customers,
      entry.payload.customer_name,
      entry.payload.customer_phone
    )
  );
  const [newCustomerName, setNewCustomerName] = useState(
    entry.payload.customer_name ?? ""
  );
  const [newCustomerPhone, setNewCustomerPhone] = useState(
    entry.payload.customer_phone ?? ""
  );
  const [newCustomerType, setNewCustomerType] =
    useState<CustomerType>("retail");
  const [orderLines, setOrderLines] = useState<DraftOrderLine[]>(() => [
    {
      product_sku_id: defaultSku?.id ?? "",
      quantity: "1",
      unit_price: String(
        defaultSku?.retail_price ?? entry.payload.amount ?? 0
      ),
    },
  ]);
  const [paidAmount, setPaidAmount] = useState<string>(
    String(entry.payload.amount ?? 0)
  );
  const [deliveryStatus, setDeliveryStatus] =
    useState<OrderDeliveryStatus>("pending");

  // Nếu danh sách SKU tải xong sau render đầu -> tự gắn SKU mặc định cho dòng đầu
  useEffect(() => {
    if (
      defaultSku &&
      orderLines.length === 1 &&
      !orderLines[0].product_sku_id
    ) {
      setOrderLines([
        {
          product_sku_id: defaultSku.id,
          quantity: "1",
          unit_price: String(defaultSku.retail_price),
        },
      ]);
    }
  }, [defaultSku, orderLines]);

  const eligibleAccounts =
    entryType === "advance"
      ? accounts.filter((a) => a.owner_type === "staff")
      : accounts.filter((a) => a.owner_type !== "staff");
  const accountOptions =
    eligibleAccounts.length > 0 ? eligibleAccounts : accounts;
  const selectedAccountId = accountOptions.some((a) => a.id === accountId)
    ? accountId
    : accountOptions[0]?.id || "";

  const orderTotalAmount = useMemo(() => {
    return orderLines.reduce((sum, line) => {
      const qty = Math.max(0, Math.round(Number(line.quantity) || 0));
      const price = Math.max(0, Math.round(Number(line.unit_price) || 0));
      return sum + qty * price;
    }, 0);
  }, [orderLines]);

  const numericPaidAmount = Math.max(0, Math.round(Number(paidAmount) || 0));
  const orderDebtAmount = Math.max(0, orderTotalAmount - numericPaidAmount);

  const handleSkuChange = (index: number, nextSkuId: string) => {
    const sku = activeSkus.find((s) => s.id === nextSkuId);
    const isWholesale =
      selectedCustomerId === NEW_CUSTOMER_VALUE
        ? newCustomerType === "wholesale"
        : customers.find((c) => c.id === selectedCustomerId)?.customer_type ===
          "wholesale";
    setOrderLines((prev) =>
      prev.map((line, idx) =>
        idx === index
          ? {
              ...line,
              product_sku_id: nextSkuId,
              unit_price: sku
                ? String(isWholesale ? sku.wholesale_price : sku.retail_price)
                : line.unit_price,
            }
          : line
      )
    );
  };

  const handleAddOrderLine = () => {
    const fallback = defaultSku ?? activeSkus[0];
    setOrderLines((prev) => [
      ...prev,
      {
        product_sku_id: fallback?.id ?? "",
        quantity: "1",
        unit_price: String(fallback?.retail_price ?? 0),
      },
    ]);
  };

  const handleRemoveOrderLine = (index: number) => {
    setOrderLines((prev) =>
      prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev
    );
  };

  const handleApproveClick = () => {
    setLocalError(null);

    if (entryType === "order") {
      if (selectedCustomerId === NEW_CUSTOMER_VALUE && !newCustomerName.trim()) {
        setLocalError("Vui lòng nhập Tên khách hàng để tạo mã KH mới.");
        return;
      }

      const validItems = orderLines
        .filter((l) => l.product_sku_id)
        .map((l) => ({
          product_sku_id: l.product_sku_id,
          quantity: Math.round(Number(l.quantity) || 0),
          unit_price: Math.round(Number(l.unit_price) || 0),
        }));

      if (!validItems.length || validItems.some((i) => i.quantity <= 0)) {
        setLocalError("Vui lòng chọn ít nhất 1 sản phẩm (SKU) với số lượng > 0.");
        return;
      }

      if (numericPaidAmount > orderTotalAmount) {
        setLocalError(
          `Số tiền khách đã thanh toán (${formatVND(numericPaidAmount)}) không được lớn hơn tổng đơn (${formatVND(orderTotalAmount)}).`
        );
        return;
      }

      if (numericPaidAmount > 0 && !selectedAccountId) {
        setLocalError("Vui lòng chọn tài khoản nhận tiền.");
        return;
      }

      onApprove({
        entry_id: entry.id,
        entry_type: "order",
        amount: orderTotalAmount,
        title,
        account_id: selectedAccountId,
        note: note.trim() || undefined,
        tx_date: txDate,
        base_payload: entry.payload,
        order_approval: {
          customer_id:
            selectedCustomerId === NEW_CUSTOMER_VALUE
              ? null
              : selectedCustomerId,
          customer_name: newCustomerName.trim(),
          customer_phone: newCustomerPhone.trim() || undefined,
          customer_type: newCustomerType,
          items: validItems,
          paid_amount: numericPaidAmount,
          delivery_status: deliveryStatus,
        },
      });
      return;
    }

    const combinedNote = [
      entry.payload.customer_name
        ? `Khách: ${entry.payload.customer_name}`
        : "",
      note.trim(),
    ]
      .filter(Boolean)
      .join(" • ");

    onApprove({
      entry_id: entry.id,
      entry_type: entryType,
      amount: Number(amount),
      title,
      account_id: selectedAccountId,
      related_person: relatedPerson || undefined,
      note: combinedNote || undefined,
      tx_date: txDate,
      base_payload: entry.payload,
    });
  };

  const handleSaveImportedEdit = () => {
    setLocalError(null);
    if (entryType === "order") return;
    const numericAmt = Math.round(Number(amount) || 0);
    if (numericAmt <= 0) {
      setLocalError("Số tiền phải lớn hơn 0 đ.");
      return;
    }
    if (!title.trim()) {
      setLocalError("Nội dung ghi sổ không được để trống.");
      return;
    }
    onUpdateImported({
      entry,
      entry_type: entryType,
      amount: numericAmt,
      title,
      account_id: selectedAccountId,
      related_person: relatedPerson || undefined,
      note: note.trim() || undefined,
      tx_date: txDate,
    });
    setEditing(false);
  };

  const hasLinkedOrder = Boolean(
    entry.payload.imported_order_id || entry.entry_type === "order"
  );

  return (
    <Card
      className={
        isPending
          ? "border-amber-200/90 bg-white"
          : "border-[#E2E8F0] bg-slate-50/70"
      }
    >
      <CardContent className="p-4 space-y-3">
        {/* Header dòng bản ghi */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  entryType === "income" || entryType === "order"
                    ? "default"
                    : entryType === "advance"
                      ? "pending"
                      : "danger"
                }
              >
                {TYPE_LABELS[entryType]}
              </Badge>
              <Badge
                variant={
                  isPending
                    ? "pendingSolid"
                    : isImported
                      ? "default"
                      : "secondary"
                }
              >
                {isPending
                  ? "Chờ duyệt"
                  : isImported
                    ? "Đã ghi sổ"
                    : "Đã từ chối"}
              </Badge>
              {isImported && entry.payload.imported_order_code && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {entry.payload.imported_customer_code
                    ? `${entry.payload.imported_customer_code} · `
                    : ""}
                  {entry.payload.imported_order_code}
                </Badge>
              )}
              {isImported && entry.payload.imported_tx_code && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {entry.payload.imported_tx_code}
                </Badge>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Smartphone className="h-3 w-3" />
                {entry.source === "mobile_web"
                  ? "Điện thoại từ xa"
                  : entry.source}{" "}
                • {formatDateTimeVN(entry.remote_created_at)}
              </span>
            </div>

            <div className="text-sm font-semibold text-slate-900">{title}</div>
            {(note ||
              relatedPerson ||
              entry.payload.customer_name ||
              entry.payload.customer_phone) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                {relatedPerson && (
                  <span className="font-medium text-[#B45309]">
                    Người chi hộ: {relatedPerson}
                  </span>
                )}
                {entry.payload.customer_name && (
                  <span className="font-medium text-slate-700">
                    Khách: {entry.payload.customer_name}
                  </span>
                )}
                {entry.payload.customer_phone && (
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 tabular-nums">
                    <Phone className="h-3 w-3 text-slate-400" />
                    {entry.payload.customer_phone}
                  </span>
                )}
                {note && <span>{note}</span>}
              </div>
            )}
          </div>

          <div className="text-right">
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {formatVND(
                isPending && entryType === "order"
                  ? orderTotalAmount || Number(amount) || 0
                  : Number(amount) || 0
              )}
            </div>
            {isPending && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] hover:underline"
              >
                <Pencil className="h-3 w-3" />
                <span>
                  {editing ? "Thu gọn sửa" : "Sửa nhanh trước khi duyệt"}
                </span>
              </button>
            )}
          </div>
        </div>

        {localError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
            {localError}
          </div>
        )}

        {/* Khung duyệt bản ghi CHỜ DUYỆT */}
        {isPending && (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-3">
            {editing && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    Loại bản ghi
                  </label>
                  <select
                    value={entryType}
                    onChange={(e) =>
                      setEntryType(e.target.value as PendingEntryType)
                    }
                    className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
                  >
                    <option value="income">Thu tiền</option>
                    <option value="expense">Chi phí</option>
                    <option value="advance">NV chi hộ</option>
                    <option value="order">Đơn mới</option>
                  </select>
                </div>

                {entryType !== "order" && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Số tiền (VNĐ)
                    </label>
                    <CurrencyInput
                      value={amount}
                      onValueChange={setAmount}
                      className="h-8 bg-white text-xs font-semibold"
                    />
                  </div>
                )}

                {entryType === "advance" && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Nhân viên chi hộ
                    </label>
                    <Input
                      value={relatedPerson}
                      onChange={(e) => setRelatedPerson(e.target.value)}
                      placeholder="VD: Bảo"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                )}

                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-medium text-slate-600">
                    Nội dung ghi sổ
                  </label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-8 bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    Ghi chú bổ sung
                  </label>
                  <Input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="h-8 bg-white text-xs"
                  />
                </div>
              </div>
            )}

            {/* KHU VỰC DUYỆT ĐƠN MỚI (Tạo Mã KH + Chọn SKU trừ kho) */}
            {entryType === "order" && (
              <div className="space-y-3 rounded-lg border border-emerald-200/80 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>
                      Tạo Khách hàng &amp; Đơn hàng chính thức (tự trừ tồn kho SKU)
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Tiền Mobile gửi:{" "}
                    <strong className="text-slate-800 tabular-nums">
                      {formatVND(Number(entry.payload.amount ?? 0))}
                    </strong>
                  </span>
                </div>

                {/* 1. Chọn khách hàng hoặc tạo mới KH-xxx */}
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Khách hàng *
                    </label>
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-slate-800"
                    >
                      <option value={NEW_CUSTOMER_VALUE}>
                        + Tự động tạo Mã KH mới (KH-xxx)
                      </option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.customer_code} — {c.name}
                          {c.phone ? ` (${c.phone})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedCustomerId === NEW_CUSTOMER_VALUE && (
                    <>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          Tên khách hàng mới *
                        </label>
                        <Input
                          value={newCustomerName}
                          onChange={(e) => setNewCustomerName(e.target.value)}
                          placeholder="VD: Cô Hạnh Thảo Điền"
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">
                            Số điện thoại
                          </label>
                          <Input
                            value={newCustomerPhone}
                            onChange={(e) => setNewCustomerPhone(e.target.value)}
                            placeholder="0901..."
                            className="h-8 bg-white text-xs tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600">
                            Nhóm KH
                          </label>
                          <select
                            value={newCustomerType}
                            onChange={(e) =>
                              setNewCustomerType(e.target.value as CustomerType)
                            }
                            className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
                          >
                            <option value="retail">Khách lẻ</option>
                            <option value="wholesale">Đại lý sỉ</option>
                          </select>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* 2. Danh sách sản phẩm SKU */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-slate-700">
                      Sản phẩm gạo thành phẩm (SKU) *
                    </label>
                    <button
                      type="button"
                      onClick={handleAddOrderLine}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Thêm dòng SKU</span>
                    </button>
                  </div>

                  {activeSkus.length === 0 ? (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Chưa có sản phẩm SKU nào đang hoạt động trong Kho. Vui lòng tạo SKU trong mục Kho hàng trước.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {orderLines.map((line, idx) => (
                        <div
                          key={idx}
                          className="grid grid-cols-1 gap-2 rounded-md border border-slate-100 bg-[#F8FAFC] p-2 sm:grid-cols-12 sm:items-center"
                        >
                          <div className="sm:col-span-6">
                            <select
                              value={line.product_sku_id}
                              onChange={(e) =>
                                handleSkuChange(idx, e.target.value)
                              }
                              className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-slate-800"
                            >
                              {activeSkus.map((sku) => (
                                <option key={sku.id} value={sku.id}>
                                  {sku.sku_code} — {sku.name} (Tồn:{" "}
                                  {sku.stock_quantity} túi ·{" "}
                                  {formatVND(sku.retail_price)})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              type="number"
                              min={1}
                              value={line.quantity}
                              onChange={(e) =>
                                setOrderLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx
                                      ? { ...l, quantity: e.target.value }
                                      : l
                                  )
                                )
                              }
                              placeholder="SL"
                              className="h-8 bg-white text-xs font-semibold tabular-nums"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <CurrencyInput
                              value={line.unit_price}
                              onValueChange={(val) =>
                                setOrderLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, unit_price: val } : l
                                  )
                                )
                              }
                              placeholder="Đơn giá"
                              className="h-8 bg-white text-xs font-semibold"
                            />
                          </div>
                          <div className="flex justify-end sm:col-span-1">
                            {orderLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOrderLine(idx)}
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                                title="Xóa dòng này"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Thanh toán & Giao hàng */}
                <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-2.5 md:grid-cols-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-slate-600">
                        Khách đã trả (VNĐ)
                      </label>
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setPaidAmount(String(orderTotalAmount))}
                          className="font-semibold text-[#15803D] hover:underline"
                        >
                          Trả đủ
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setPaidAmount("0")}
                          className="font-semibold text-amber-700 hover:underline"
                        >
                          Ghi nợ
                        </button>
                      </div>
                    </div>
                    <CurrencyInput
                      value={paidAmount}
                      onValueChange={setPaidAmount}
                      className="h-8 bg-white text-xs font-semibold"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Trạng thái giao hàng
                    </label>
                    <select
                      value={deliveryStatus}
                      onChange={(e) =>
                        setDeliveryStatus(e.target.value as OrderDeliveryStatus)
                      }
                      className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-slate-800"
                    >
                      <option value="pending">Chờ giao</option>
                      <option value="delivering">Đang giao</option>
                      <option value="delivered">Đã giao xong</option>
                    </select>
                  </div>

                  <div className="flex flex-col justify-center rounded-md border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Tổng đơn:</span>
                      <strong className="text-slate-900 tabular-nums">
                        {formatVND(orderTotalAmount)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Còn nợ:</span>
                      <strong
                        className={`tabular-nums ${
                          orderDebtAmount > 0
                            ? "text-[#DC2626]"
                            : "text-[#15803D]"
                        }`}
                      >
                        {formatVND(orderDebtAmount)}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(entryType !== "order" || numericPaidAmount > 0) && (
                  <>
                    <span className="font-medium text-slate-600">
                      {entryType === "advance"
                        ? "TK nhân viên chi hộ:"
                        : entryType === "order"
                          ? "TK nhận tiền:"
                          : "Tài khoản ghi sổ:"}
                    </span>
                    <select
                      value={selectedAccountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-slate-800"
                    >
                      {accountOptions.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.code} — {acc.name} ({formatVND(acc.current_balance)})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <Input
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="h-8 w-36 bg-white text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onReject(entry.id)}
                  disabled={isBusy}
                  className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Từ chối</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleApproveClick}
                  disabled={
                    isBusy || (entryType === "order" && activeSkus.length === 0)
                  }
                >
                  {entryType === "order" ? (
                    <>
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Duyệt &amp; Tạo đơn</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Duyệt &amp; Ghi sổ</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Khung thao tác cho bản ghi ĐÃ DUYỆT (Sửa lại / Xóa & Hoàn sổ) */}
        {isImported && (
          <div className="space-y-3 border-t border-slate-200/80 pt-2.5">
            {editing && !hasLinkedOrder && (
              <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-3">
                <div className="text-xs font-semibold text-[#15803D]">
                  Sửa lại phiếu đã duyệt (tự động cập nhật số dư tài khoản &amp; lưu nhật ký)
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Loại phiếu
                    </label>
                    <select
                      value={entryType}
                      onChange={(e) =>
                        setEntryType(e.target.value as PendingEntryType)
                      }
                      className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
                    >
                      <option value="income">Thu tiền</option>
                      <option value="expense">Chi phí</option>
                      <option value="advance">NV chi hộ</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Số tiền (VNĐ)
                    </label>
                    <CurrencyInput
                      value={amount}
                      onValueChange={setAmount}
                      className="h-8 bg-white text-xs font-semibold"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Ngày giao dịch
                    </label>
                    <Input
                      type="date"
                      value={txDate}
                      onChange={(e) => setTxDate(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[11px] font-medium text-slate-600">
                      Nội dung ghi sổ
                    </label>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Tài khoản
                    </label>
                    <select
                      value={selectedAccountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="flex h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
                    >
                      {accountOptions.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.code} — {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {entryType === "advance" && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        Nhân viên chi hộ
                      </label>
                      <Input
                        value={relatedPerson}
                        onChange={(e) => setRelatedPerson(e.target.value)}
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                  )}

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[11px] font-medium text-slate-600">
                      Ghi chú bổ sung
                    </label>
                    <Input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(false)}
                    disabled={isBusy}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveImportedEdit}
                    disabled={isBusy}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Lưu thay đổi</span>
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500">
                {hasLinkedOrder
                  ? "Đã tạo đơn hàng trong mục Bán hàng. Xóa sẽ tự hoàn tồn kho, công nợ & số dư quỹ."
                  : "Có thể sửa trực tiếp hoặc xóa để tự động hoàn số dư tài khoản (lưu nhật ký kiểm toán)."}
              </div>

              <div className="flex items-center gap-2">
                {!hasLinkedOrder && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setConfirmDelete(false);
                      setEditing((v) => !v);
                    }}
                    disabled={isBusy}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{editing ? "Đóng sửa" : "Sửa lại"}</span>
                  </Button>
                )}

                {!confirmDelete ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditing(false);
                      setConfirmDelete(true);
                    }}
                    disabled={isBusy}
                    className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>
                      {hasLinkedOrder ? "Xóa đơn & Hoàn kho" : "Xóa & Hoàn sổ"}
                    </span>
                  </Button>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1">
                    <span className="text-[11px] font-semibold text-[#DC2626]">
                      Chắc chắn xóa &amp; hoàn sổ?
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setConfirmDelete(false);
                        onDelete(entry);
                      }}
                      disabled={isBusy}
                    >
                      Xác nhận
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs bg-white"
                      onClick={() => setConfirmDelete(false)}
                      disabled={isBusy}
                    >
                      Hủy
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Khung thao tác cho bản ghi ĐÃ TỪ CHỐI */}
        {isRejected && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
            <span className="text-[11px] text-slate-500">
              Bản ghi đã từ chối (chưa ảnh hưởng sổ gốc).
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onReopen(entry.id)}
                disabled={isBusy}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Đưa lại Chờ duyệt</span>
              </Button>
              {!confirmDelete ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDelete(true)}
                  disabled={isBusy}
                  className="text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa</span>
                </Button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1">
                  <span className="text-[11px] font-semibold text-[#DC2626]">
                    Xóa hẳn?
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDelete(entry);
                    }}
                    disabled={isBusy}
                  >
                    Xóa
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs bg-white"
                    onClick={() => setConfirmDelete(false)}
                    disabled={isBusy}
                  >
                    Hủy
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
