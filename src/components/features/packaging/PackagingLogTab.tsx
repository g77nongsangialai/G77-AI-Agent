import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, CheckCircle2, Layers, Pencil, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { formatCount, formatKg, getErrorMessage, todayLocalYmd } from "@/lib/format";
import {
  inventoryService,
  packagingService,
  type PackagingLogView,
} from "@/services/local";

export function PackagingLogTab() {
  const queryClient = useQueryClient();
  const [riceBatchId, setRiceBatchId] = useState("");
  const [productSkuId, setProductSkuId] = useState("");
  const [packagingId, setPackagingId] = useState("");
  const [packedDate, setPackedDate] = useState(todayLocalYmd());
  const [bagsProduced, setBagsProduced] = useState("");
  const [lossWeightKg, setLossWeightKg] = useState("");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [editingLog, setEditingLog] = useState<PackagingLogView | null>(null);
  const [deletingLog, setDeletingLog] = useState<PackagingLogView | null>(null);

  const updateLogMutation = useMutation({
    mutationFn: (log: PackagingLogView) =>
      packagingService.updatePackagingLog(log.id, {
        packed_date: log.packed_date,
        bags_produced: log.bags_produced,
        loss_weight_kg: log.loss_weight_kg,
        note: log.note,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setEditingLog(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật phiếu ${updated.log_code} và tự động tính lại tồn gạo xá, túi PA/PE & thành phẩm.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteLogMutation = useMutation({
    mutationFn: (id: string) => packagingService.deletePackagingLog(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setDeletingLog(null);
      setFeedback({
        type: "success",
        message: "Đã xóa phiếu đóng gói và tự động hoàn lại tồn kho gạo xá + túi PA/PE.",
      });
    },
    onError: (err: unknown) => {
      setDeletingLog(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const { data: batches = [] } = useQuery({
    queryKey: ["inventory", "rice-batches"],
    queryFn: () => inventoryService.listRiceBatches(),
  });
  const { data: skus = [] } = useQuery({
    queryKey: ["inventory", "product-skus"],
    queryFn: () => inventoryService.listProductSkus(),
  });
  const { data: bags = [] } = useQuery({
    queryKey: ["inventory", "packaging"],
    queryFn: () => inventoryService.listPackagingInventory(),
  });
  const { data: logs = [] } = useQuery({
    queryKey: ["inventory", "packaging-logs"],
    queryFn: () => packagingService.listPackagingLogs(),
  });

  const selectedBatchId = riceBatchId || batches[0]?.id || "";
  const selectedSkuId = productSkuId || skus[0]?.id || "";
  const selectedSku = skus.find((s) => s.id === selectedSkuId);
  const matchingBags = bags.filter(
    (b) => !selectedSku || b.size_kg === selectedSku.weight_kg
  );
  const selectedBagId =
    matchingBags.some((b) => b.id === packagingId)
      ? packagingId
      : matchingBags[0]?.id || "";

  const selectedBatch = batches.find((b) => b.id === selectedBatchId);
  const selectedBag = bags.find((b) => b.id === selectedBagId);

  const parsedBags = Math.max(0, Math.round(Number(bagsProduced) || 0));
  const parsedLoss = Math.max(0, Number(lossWeightKg) || 0);
  const outputKg = selectedSku ? parsedBags * selectedSku.weight_kg : 0;
  const inputKg = Math.round((outputKg + parsedLoss) * 1000) / 1000;
  const lossPercent = inputKg > 0 ? ((parsedLoss / inputKg) * 100).toFixed(2) : "0.00";

  const riceShortage = selectedBatch
    ? inputKg > selectedBatch.remaining_weight_kg
    : false;
  const bagShortage = selectedBag
    ? parsedBags > selectedBag.quantity_on_hand
    : false;

  const packMutation = useMutation({
    mutationFn: () =>
      packagingService.createPackagingLog({
        rice_batch_id: selectedBatchId,
        packaging_inventory_id: selectedBagId,
        product_sku_id: selectedSkuId,
        packed_date: packedDate,
        bags_produced: Number(bagsProduced),
        loss_weight_kg: Number(lossWeightKg),
        note,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setFeedback({
        type: "success",
        message: `Đã ghi sổ ${created.log_code}: Trừ ${formatKg(created.input_weight_kg)} gạo xá + ${created.bags_produced} túi PA/PE, cộng +${created.bags_produced} túi thành phẩm (hao hụt ${formatKg(created.loss_weight_kg)}).`,
      });
      setBagsProduced("");
      setLossWeightKg("");
      setNote("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    packMutation.mutate();
  };

  return (
    <div className="space-y-6">
      {/* Form Đóng gói & Hao hụt */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-[#15803D]" />
            Tạo phiếu đóng gói &amp; hao hụt
          </CardTitle>
          <CardDescription className="text-sm">
            Khi xác nhận, hệ thống tự động trừ gạo xá, trừ túi PA/PE và cộng tồn kho thành phẩm.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {(batches.length === 0 || skus.length === 0) && (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Cần khai báo ít nhất 1 lô gạo xá và 1 mã thành phẩm ở mục{" "}
                <strong>Kho &amp; Lô gạo</strong> trước khi tạo phiếu đóng gói.
              </span>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  1. Lô gạo xá xuất đóng gói *
                </label>
                <select
                  value={selectedBatchId}
                  onChange={(e) => setRiceBatchId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_code} — {b.rice_type} (Còn {b.remaining_weight_kg}kg)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  2. Thành phẩm đóng túi *
                </label>
                <select
                  value={selectedSkuId}
                  onChange={(e) => setProductSkuId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {skus.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.sku_code} ({s.weight_kg}kg) — Tồn {s.stock_quantity} túi
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  3. Túi PA/PE tương ứng *
                </label>
                <select
                  value={selectedBagId}
                  onChange={(e) => setPackagingId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
                >
                  {matchingBags.map((bag) => (
                    <option key={bag.id} value={bag.id}>
                      {bag.sku_code} ({bag.size_kg}kg) — Còn {bag.quantity_on_hand} túi
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Số túi thành phẩm tạo ra *
                </label>
                <Input
                  type="number"
                  min="1"
                  value={bagsProduced}
                  onChange={(e) => setBagsProduced(e.target.value)}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Hao hụt thực tế (kg) *
                </label>
                <Input
                  type="number"
                  step="0.05"
                  min="0"
                  value={lossWeightKg}
                  onChange={(e) => setLossWeightKg(e.target.value)}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Ngày đóng gói *
                </label>
                <Input
                  type="date"
                  value={packedDate}
                  onChange={(e) => setPackedDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Thanh đối chiếu định lượng trước khi bấm Xác nhận */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-semibold text-slate-700">
                  Đối chiếu định lượng:
                </span>
                <Badge variant={riceShortage ? "danger" : "secondary"}>
                  Trừ gạo xá: -{formatKg(inputKg)}
                </Badge>
                <Badge variant={bagShortage ? "danger" : "secondary"}>
                  Trừ túi PA/PE: -{parsedBags} túi
                </Badge>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                <Badge variant="default">
                  Thành phẩm: +{parsedBags} túi ({formatKg(outputKg)})
                </Badge>
                <Badge variant="harvest">
                  Hao hụt: {formatKg(parsedLoss)} ({lossPercent}%)
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú (VD: sàng tấm, bụi cám, hút chân không mẻ sáng)..."
                className="max-w-lg"
              />
              <Button
                type="submit"
                disabled={packMutation.isPending || riceShortage || bagShortage}
              >
                <Layers className="h-4 w-4" />
                <span>
                  {packMutation.isPending
                    ? "Đang xử lý..."
                    : "Xác nhận đóng gói & Cập nhật kho"}
                </span>
              </Button>
            </div>

            {(riceShortage || bagShortage) && (
              <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  Không thể xuất kho âm:{" "}
                  {riceShortage
                    ? `Lô gạo chỉ còn ${formatKg(selectedBatch?.remaining_weight_kg ?? 0)} (< ${formatKg(inputKg)}). `
                    : ""}
                  {bagShortage
                    ? `Túi PA/PE chỉ còn ${selectedBag?.quantity_on_hand ?? 0} túi (< ${parsedBags} túi).`
                    : ""}
                </span>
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

      {/* Bảng lịch sử đóng gói */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="text-base">Lịch sử đóng gói &amp; hao hụt</CardTitle>
          <CardDescription className="text-sm">
            Bấm vào một dòng để xem chi tiết, sửa hoặc xóa (tự động hoàn lại tồn kho).
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã phiếu &amp; Ngày</th>
                <th className="px-5 py-3.5 font-semibold">Lô gạo xuất</th>
                <th className="px-5 py-3.5 font-semibold">Thành phẩm &amp; Túi</th>
                <th className="px-5 py-3.5 font-semibold text-right">Gạo xuất</th>
                <th className="px-5 py-3.5 font-semibold text-right">Thành phẩm</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hao hụt</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {logs.map((log) => (
                <tr
                  key={log.id}
                  onClick={() => setEditingLog({ ...log })}
                  className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="font-mono font-semibold text-slate-800">
                      {log.log_code}
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      {log.packed_date}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-800">
                      {log.batch_code}
                    </div>
                    <div className="text-xs text-slate-500">{log.rice_type}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-800">
                      {log.product_sku_code}
                    </div>
                    <div className="text-xs text-slate-500">
                      Túi: {log.packaging_sku_code}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right font-semibold text-slate-800 tabular-nums">
                    {formatKg(log.input_weight_kg)}
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    <div className="font-bold text-[#15803D]">
                      +{formatCount(log.bags_produced, "túi")}
                    </div>
                    <div className="text-xs text-slate-500">
                      ({formatKg(log.output_weight_kg)})
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    <div className="font-semibold text-[#B45309]">
                      {formatKg(log.loss_weight_kg)}
                    </div>
                    <div className="text-xs text-slate-400">
                      ({log.loss_percent}%)
                    </div>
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
                        onClick={() => setEditingLog({ ...log })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDeletingLog(log)}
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
        open={Boolean(editingLog)}
        onClose={() => setEditingLog(null)}
        title={`Chi tiết phiếu đóng gói ${editingLog?.log_code ?? ""}`}
        description="Khi lưu thay đổi, hệ thống tự động tính lại tồn gạo xá, túi PA/PE và thành phẩm."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingLog(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() => editingLog && updateLogMutation.mutate(editingLog)}
              disabled={updateLogMutation.isPending}
            >
              Lưu &amp; Tính lại kho
            </Button>
          </>
        }
      >
        {editingLog && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-sm text-slate-600">
              <div>
                <strong>Lô gạo:</strong> {editingLog.batch_code} ({editingLog.rice_type})
              </div>
              <div className="mt-1">
                <strong>Thành phẩm:</strong> {editingLog.product_sku_code}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Số túi đóng được</label>
                <Input
                  type="number"
                  min="1"
                  value={editingLog.bags_produced}
                  onChange={(e) =>
                    setEditingLog({
                      ...editingLog,
                      bags_produced: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Hao hụt thực tế (kg)</label>
                <Input
                  type="number"
                  step="0.05"
                  min="0"
                  value={editingLog.loss_weight_kg}
                  onChange={(e) =>
                    setEditingLog({
                      ...editingLog,
                      loss_weight_kg: Number(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Ngày đóng gói</label>
              <Input
                type="date"
                value={editingLog.packed_date}
                onChange={(e) =>
                  setEditingLog({ ...editingLog, packed_date: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Ghi chú</label>
              <Input
                value={editingLog.note ?? ""}
                onChange={(e) =>
                  setEditingLog({ ...editingLog, note: e.target.value })
                }
              />
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingLog)}
        title={`Xóa phiếu đóng gói ${deletingLog?.log_code ?? ""}?`}
        description="Hệ thống sẽ tự động hoàn lại khối lượng gạo xá, hoàn lại số túi PA/PE và trừ số túi thành phẩm tương ứng."
        confirmLabel="Xóa & Hoàn kho"
        busy={deleteLogMutation.isPending}
        onConfirm={() => deletingLog && deleteLogMutation.mutate(deletingLog.id)}
        onCancel={() => setDeletingLog(null)}
      />
    </div>
  );
}
