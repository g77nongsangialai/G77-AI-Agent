import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CheckCircle2, Pencil, Plus, Trash2 } from "lucide-react";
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
import { formatCount, formatVND, getErrorMessage } from "@/lib/format";
import { inventoryService } from "@/services/local";
import type { BagSizeKg, ProductSKU } from "@/types/domain";

export function ProductSkuTab() {
  const queryClient = useQueryClient();
  const [skuCode, setSkuCode] = useState("");
  const [name, setName] = useState("");
  const [riceType, setRiceType] = useState("");
  const [weightKg, setWeightKg] = useState<BagSizeKg>(5);
  const [retailPrice, setRetailPrice] = useState("");
  const [wholesalePrice, setWholesalePrice] = useState("");
  const [minThreshold, setMinThreshold] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [editingSku, setEditingSku] = useState<ProductSKU | null>(null);
  const [deletingSku, setDeletingSku] = useState<ProductSKU | null>(null);

  const updateSkuMutation = useMutation({
    mutationFn: (sku: ProductSKU) =>
      inventoryService.updateProductSku(sku.id, {
        name: sku.name,
        rice_type: sku.rice_type,
        weight_kg: sku.weight_kg,
        retail_price: sku.retail_price,
        wholesale_price: sku.wholesale_price,
        stock_quantity: sku.stock_quantity,
        min_threshold: sku.min_threshold,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setEditingSku(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật thành phẩm ${updated.sku_code}.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteSkuMutation = useMutation({
    mutationFn: (id: string) => inventoryService.deleteProductSku(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setDeletingSku(null);
      setFeedback({ type: "success", message: "Đã xóa sản phẩm thành phẩm." });
    },
    onError: (err: unknown) => {
      setDeletingSku(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const { data: skus = [] } = useQuery({
    queryKey: ["inventory", "product-skus"],
    queryFn: () => inventoryService.listProductSkus(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      inventoryService.createProductSku({
        sku_code: skuCode,
        name,
        rice_type: riceType,
        weight_kg: weightKg,
        retail_price: Number(retailPrice),
        wholesale_price: Number(wholesalePrice),
        min_threshold: minThreshold.trim() ? Number(minThreshold) : undefined,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setFeedback({
        type: "success",
        message: `Đã tạo thành phẩm ${created.sku_code}. Hãy thực hiện Đóng gói để tăng tồn kho.`,
      });
      setSkuCode("");
      setName("");
      setRiceType("");
      setRetailPrice("");
      setWholesalePrice("");
      setMinThreshold("");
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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="text-base">Kho thành phẩm đóng túi</CardTitle>
          <CardDescription className="text-sm">
            Bấm vào sản phẩm để chỉnh sửa giá bán lẻ, giá bán sỉ hoặc tồn kho.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã &amp; Tên sản phẩm</th>
                <th className="px-5 py-3.5 font-semibold">Quy cách</th>
                <th className="px-5 py-3.5 font-semibold text-right">Giá lẻ</th>
                <th className="px-5 py-3.5 font-semibold text-right">Giá sỉ</th>
                <th className="px-5 py-3.5 font-semibold text-right">Tồn kho</th>
                <th className="px-5 py-3.5 font-semibold">Trạng thái</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {skus.map((sku) => {
                const isLow = sku.stock_quantity < sku.min_threshold;
                return (
                  <tr
                    key={sku.id}
                    onClick={() => setEditingSku({ ...sku })}
                    className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-mono font-semibold text-slate-800">
                        {sku.sku_code}
                      </div>
                      <div className="text-slate-700">{sku.name}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant="secondary">Túi {sku.weight_kg}kg</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatVND(sku.retail_price)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-medium text-slate-700 tabular-nums">
                      {formatVND(sku.wholesale_price)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums">
                      <span
                        className={`font-bold ${
                          isLow ? "text-[#DC2626]" : "text-[#15803D]"
                        }`}
                      >
                        {formatCount(sku.stock_quantity, "túi")}
                      </span>
                      <div className="text-xs text-slate-400">
                        Tối thiểu: {sku.min_threshold}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      {isLow ? (
                        <Badge variant="danger" className="gap-1">
                          <AlertTriangle className="h-3 w-3" /> Cần đóng thêm
                        </Badge>
                      ) : (
                        <Badge variant="default">Sẵn sàng bán</Badge>
                      )}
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
                          onClick={() => setEditingSku({ ...sku })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Sửa</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDeletingSku(sku)}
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

      <SideDrawer
        open={Boolean(editingSku)}
        onClose={() => setEditingSku(null)}
        title={`Chỉnh sửa ${editingSku?.sku_code ?? ""}`}
        description="Cập nhật tên sản phẩm, giá bán lẻ/sỉ và tồn kho hiện tại."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingSku(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() => editingSku && updateSkuMutation.mutate(editingSku)}
              disabled={updateSkuMutation.isPending}
            >
              Lưu thay đổi
            </Button>
          </>
        }
      >
        {editingSku && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Tên sản phẩm</label>
              <Input
                value={editingSku.name}
                onChange={(e) =>
                  setEditingSku({ ...editingSku, name: e.target.value })
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Loại gạo</label>
                <Input
                  value={editingSku.rice_type}
                  onChange={(e) =>
                    setEditingSku({ ...editingSku, rice_type: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Quy cách túi</label>
                <select
                  value={editingSku.weight_kg}
                  onChange={(e) =>
                    setEditingSku({
                      ...editingSku,
                      weight_kg: Number(e.target.value) as BagSizeKg,
                    })
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                >
                  <option value={1}>Túi 1kg</option>
                  <option value={2}>Túi 2kg</option>
                  <option value={5}>Túi 5kg</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Giá bán lẻ (VNĐ)</label>
                <CurrencyInput
                  value={editingSku.retail_price}
                  onValueChange={(raw) =>
                    setEditingSku({
                      ...editingSku,
                      retail_price: raw ? Number(raw) : 0,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Giá bán sỉ (VNĐ)</label>
                <CurrencyInput
                  value={editingSku.wholesale_price}
                  onValueChange={(raw) =>
                    setEditingSku({
                      ...editingSku,
                      wholesale_price: raw ? Number(raw) : 0,
                    })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Tồn kho (túi)</label>
                <Input
                  type="number"
                  min="0"
                  value={editingSku.stock_quantity}
                  onChange={(e) =>
                    setEditingSku({
                      ...editingSku,
                      stock_quantity: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Ngưỡng tối thiểu</label>
                <Input
                  type="number"
                  min="0"
                  value={editingSku.min_threshold}
                  onChange={(e) =>
                    setEditingSku({
                      ...editingSku,
                      min_threshold: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingSku)}
        title={`Xóa sản phẩm ${deletingSku?.sku_code ?? ""}?`}
        description="Sản phẩm sẽ bị xóa khỏi danh mục nếu chưa phát sinh đơn hàng hoặc nhật ký đóng gói."
        confirmLabel="Xóa sản phẩm"
        busy={deleteSkuMutation.isPending}
        onConfirm={() => deletingSku && deleteSkuMutation.mutate(deletingSku.id)}
        onCancel={() => setDeletingSku(null)}
      />

      {/* Form thêm SKU mới */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Khai báo mã thành phẩm mới
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Mã SKU *
                </label>
                <Input
                  value={skuCode}
                  onChange={(e) => setSkuCode(e.target.value)}
                  placeholder="VD: G77-JAS-2KG"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Tên thành phẩm *
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Gạo Jasmine 85 Sát Dối — Túi 2kg"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Loại gạo *
                </label>
                <Input
                  value={riceType}
                  onChange={(e) => setRiceType(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Quy cách túi *
                </label>
                <select
                  value={weightKg}
                  onChange={(e) =>
                    setWeightKg(Number(e.target.value) as BagSizeKg)
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  <option value={1}>Túi 1kg</option>
                  <option value={2}>Túi 2kg</option>
                  <option value={5}>Túi 5kg</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Giá bán lẻ (VNĐ) *
                </label>
                <CurrencyInput
                  value={retailPrice}
                  onValueChange={setRetailPrice}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Giá bán sỉ (VNĐ) *
                </label>
                <CurrencyInput
                  value={wholesalePrice}
                  onValueChange={setWholesalePrice}
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>Ngưỡng cảnh báo tồn tối thiểu (túi):</span>
                <Input
                  type="number"
                  min="0"
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(e.target.value)}
                  className="w-24 tabular-nums"
                />
              </div>
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus className="h-4 w-4" />
                <span>Thêm SKU thành phẩm</span>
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
