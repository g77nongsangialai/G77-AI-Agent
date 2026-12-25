import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CheckCircle2, PackagePlus, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SideDrawer } from "@/components/ui/drawer";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatCount, formatVND, getErrorMessage } from "@/lib/format";
import { inventoryService } from "@/services/local";
import type { BatchPaymentStatus, PackagingInventory } from "@/types/domain";

export function PackagingInventoryTab() {
  const queryClient = useQueryClient();
  const [packagingId, setPackagingId] = useState("");
  const [addedQuantity, setAddedQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [paymentStatus, setPaymentStatus] =
    useState<BatchPaymentStatus>("payable");
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [editingBag, setEditingBag] = useState<PackagingInventory | null>(null);

  const updateBagMutation = useMutation({
    mutationFn: (bag: PackagingInventory) =>
      inventoryService.updatePackagingInventory(bag.id, {
        bag_type: bag.bag_type,
        quantity_on_hand: bag.quantity_on_hand,
        min_threshold: bag.min_threshold,
        unit_cost: bag.unit_cost,
        supplier: bag.supplier,
        notes: bag.notes,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setEditingBag(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật vật tư ${updated.sku_code} và lưu lịch sử kiểm toán.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const { data: bags = [] } = useQuery({
    queryKey: ["inventory", "packaging"],
    queryFn: () => inventoryService.listPackagingInventory(),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const selectedPackagingId = packagingId || bags[0]?.id || "";
  const selectedAccountId = accountId || accounts[0]?.id || "";
  const estimatedCost =
    (Number(addedQuantity) || 0) * (Number(unitCost) || 0);

  const restockMutation = useMutation({
    mutationFn: () =>
      inventoryService.restockPackaging({
        packaging_id: selectedPackagingId,
        added_quantity: Number(addedQuantity),
        unit_cost: Number(unitCost),
        payment_status: paymentStatus,
        account_id: paymentStatus === "payable" ? null : selectedAccountId,
        note,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setFeedback({
        type: "success",
        message: `Đã nhập thêm túi ${updated.sku_code}. Tồn kho hiện tại: ${formatCount(updated.quantity_on_hand, "túi")}.`,
      });
      setAddedQuantity("");
      setNote("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    restockMutation.mutate();
  };

  return (
    <div className="space-y-6">
      {/* 3 thẻ túi hút chân không PA/PE 1kg, 2kg, 5kg */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {bags.map((bag) => {
          const isLow = bag.quantity_on_hand < bag.min_threshold;
          return (
            <Card
              key={bag.id}
              className={isLow ? "border-red-300 bg-red-50/30" : undefined}
            >
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <Badge variant={isLow ? "danger" : "secondary"}>
                    Quy cách {bag.size_kg}kg
                  </Badge>
                  {isLow && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626]">
                      <AlertTriangle className="h-3.5 w-3.5" /> Dưới định mức
                    </span>
                  )}
                </div>
                <CardTitle className="pt-2">{bag.sku_code}</CardTitle>
                <CardDescription>{bag.bag_type}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                <div className="flex items-baseline justify-between">
                  <span className="text-slate-500">Số lượng tồn:</span>
                  <span
                    className={`text-xl font-bold tabular-nums ${
                      isLow ? "text-[#DC2626]" : "text-[#15803D]"
                    }`}
                  >
                    {formatCount(bag.quantity_on_hand, "túi")}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500 tabular-nums">
                  <span>Ngưỡng cảnh báo:</span>
                  <span>{formatCount(bag.min_threshold, "túi")}</span>
                </div>
                <div className="flex justify-between text-slate-500 tabular-nums">
                  <span>Đơn giá nhập/túi:</span>
                  <span className="font-semibold text-slate-800">
                    {formatVND(bag.unit_cost)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-400">
                    NCC: {bag.supplier || "—"}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditingBag({ ...bag })}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Sửa</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <SideDrawer
        open={Boolean(editingBag)}
        onClose={() => setEditingBag(null)}
        title={`Chỉnh sửa vật tư ${editingBag?.sku_code ?? ""}`}
        description="Cập nhật tồn kho thực tế, ngưỡng cảnh báo và đơn giá nhập."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingBag(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() => editingBag && updateBagMutation.mutate(editingBag)}
              disabled={updateBagMutation.isPending}
            >
              Lưu thay đổi
            </Button>
          </>
        }
      >
        {editingBag && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Tên loại túi</label>
              <Input
                value={editingBag.bag_type}
                onChange={(e) =>
                  setEditingBag({ ...editingBag, bag_type: e.target.value })
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Tồn kho (túi)</label>
                <Input
                  type="number"
                  min="0"
                  value={editingBag.quantity_on_hand}
                  onChange={(e) =>
                    setEditingBag({
                      ...editingBag,
                      quantity_on_hand: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Ngưỡng cảnh báo</label>
                <Input
                  type="number"
                  min="0"
                  value={editingBag.min_threshold}
                  onChange={(e) =>
                    setEditingBag({
                      ...editingBag,
                      min_threshold: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Đơn giá (VNĐ/túi)</label>
                <CurrencyInput
                  value={editingBag.unit_cost}
                  onValueChange={(raw) =>
                    setEditingBag({
                      ...editingBag,
                      unit_cost: raw ? Number(raw) : 0,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Nhà cung cấp</label>
                <Input
                  value={editingBag.supplier ?? ""}
                  onChange={(e) =>
                    setEditingBag({ ...editingBag, supplier: e.target.value })
                  }
                />
              </div>
            </div>
          </div>
        )}
      </SideDrawer>

      {/* Form nhập thêm túi PA/PE */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <PackagePlus className="h-4 w-4 text-[#15803D]" />
            Nhập thêm túi hút chân không PA/PE
          </CardTitle>
          <CardDescription>
            Số lượng túi sẽ tự động bị trừ khi xác nhận nhật ký đóng gói tương ứng.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Loại túi PA/PE *
                </label>
                <select
                  value={selectedPackagingId}
                  onChange={(e) => {
                    setPackagingId(e.target.value);
                    const found = bags.find((b) => b.id === e.target.value);
                    if (found) setUnitCost(String(found.unit_cost));
                  }}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {bags.map((bag) => (
                    <option key={bag.id} value={bag.id}>
                      {bag.sku_code} — Tồn {bag.quantity_on_hand} túi
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Số lượng nhập thêm (túi) *
                </label>
                <Input
                  type="number"
                  min="1"
                  value={addedQuantity}
                  onChange={(e) => setAddedQuantity(e.target.value)}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Đơn giá nhập (VNĐ/túi) *
                </label>
                <CurrencyInput
                  value={unitCost}
                  onValueChange={setUnitCost}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Thanh toán NCC
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) =>
                    setPaymentStatus(e.target.value as BatchPaymentStatus)
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value="payable">Ghi nợ NCC (Không trừ quỹ)</option>
                  <option value="paid">Đã thanh toán ngay</option>
                </select>
              </div>
            </div>

            {paymentStatus !== "payable" && (
              <div className="max-w-md space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Tài khoản chi tiền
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

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú đợt nhập bao bì..."
                className="max-w-md"
              />
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500">
                  Thành tiền:{" "}
                  <strong className="text-sm text-slate-900 tabular-nums">
                    {formatVND(estimatedCost)}
                  </strong>
                </span>
                <Button type="submit" disabled={restockMutation.isPending}>
                  <PackagePlus className="h-4 w-4" />
                  <span>
                    {restockMutation.isPending ? "Đang lưu..." : "Nhập vật tư"}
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
    </div>
  );
}
