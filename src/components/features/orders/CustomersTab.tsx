import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Pencil, Search, Trash2, UserPlus, Users } from "lucide-react";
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
import { formatVND, getErrorMessage } from "@/lib/format";
import { orderService } from "@/services/local";
import type { Customer, CustomerType } from "@/types/domain";

export function CustomersTab() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [customerType, setCustomerType] = useState<CustomerType>("retail");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);

  const updateMutation = useMutation({
    mutationFn: (c: Customer) =>
      orderService.updateCustomer(c.id, {
        name: c.name,
        customer_type: c.customer_type,
        phone: c.phone,
        address: c.address,
        notes: c.notes,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "debt-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setEditingCustomer(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật khách hàng ${updated.name}.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => orderService.deleteCustomer(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "debt-overview"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      setDeletingCustomer(null);
      setFeedback({ type: "success", message: "Đã xóa khách hàng." });
    },
    onError: (err: unknown) => {
      setDeletingCustomer(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["sales", "customers"],
    queryFn: () => orderService.listCustomers(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      orderService.createCustomer({
        name,
        customer_type: customerType,
        phone,
        address,
        notes,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "debt-overview"] });
      setFeedback({
        type: "success",
        message: `Đã thêm khách hàng ${created.customer_code} — ${created.name}.`,
      });
      setName("");
      setPhone("");
      setAddress("");
      setNotes("");
      setShowAddForm(false);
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

  const totalDebt = customers.reduce((sum, c) => sum + c.receivable_balance, 0);
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredCustomers = customers.filter((c) => {
    if (!normalizedSearch) return true;
    return (
      c.customer_code.toLowerCase().includes(normalizedSearch) ||
      c.name.toLowerCase().includes(normalizedSearch) ||
      (c.phone ?? "").toLowerCase().includes(normalizedSearch) ||
      (c.address ?? "").toLowerCase().includes(normalizedSearch)
    );
  });

  return (
    <div className="space-y-6">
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

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-[#E2E8F0] pb-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#15803D]" />
            <div>
              <CardTitle className="text-base">Danh sách khách hàng</CardTitle>
              <CardDescription className="text-xs">
                Tự động cập nhật khi có khách hàng mới từ mục Tạo đơn bán hàng.
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm mã KH, tên, SĐT..."
                className="pl-8 text-xs"
              />
            </div>
            <Badge variant={totalDebt > 0 ? "danger" : "default"}>
              Tổng phải thu: {formatVND(totalDebt)}
            </Badge>
            <Button
              type="button"
              size="sm"
              variant={showAddForm ? "outline" : "default"}
              onClick={() => setShowAddForm((prev) => !prev)}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{showAddForm ? "Đóng form" : "Thêm khách hàng"}</span>
            </Button>
          </div>
        </CardHeader>

        {showAddForm && (
          <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] p-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Tên khách hàng / Cửa hàng *
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Cửa hàng Thực Phẩm Sạch An Nhiên"
                    className="bg-white"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Nhóm khách hàng *
                  </label>
                  <select
                    value={customerType}
                    onChange={(e) =>
                      setCustomerType(e.target.value as CustomerType)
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
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09xx xxx xxx"
                    className="bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Địa chỉ giao gạo..."
                  className="bg-white"
                />
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú (VD: giao sáng T4, công nợ 7 ngày...)"
                  className="bg-white"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddForm(false)}
                >
                  Hủy
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  <UserPlus className="h-4 w-4" />
                  <span>Lưu khách hàng</span>
                </Button>
              </div>
            </form>
          </div>
        )}

        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã &amp; Tên khách</th>
                <th className="px-5 py-3.5 font-semibold">Phân loại</th>
                <th className="px-5 py-3.5 font-semibold">Liên hệ &amp; Địa chỉ</th>
                <th className="px-5 py-3.5 font-semibold text-right">Công nợ</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-10 text-center text-sm text-slate-400"
                  >
                    Chưa có khách hàng nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setEditingCustomer({ ...c })}
                  className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="font-mono font-semibold text-slate-800">
                      {c.customer_code}
                    </div>
                    <div className="font-medium text-slate-900">{c.name}</div>
                    {c.notes && (
                      <div className="mt-0.5 text-xs text-slate-400">
                        {c.notes}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge
                      variant={
                        c.customer_type === "wholesale" ? "harvest" : "secondary"
                      }
                    >
                      {c.customer_type === "wholesale" ? "Đại lý sỉ" : "Khách lẻ"}
                    </Badge>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    <div>{c.phone || "—"}</div>
                    <div className="text-xs text-slate-400">
                      {c.address || "—"}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold tabular-nums">
                    <span
                      className={
                        c.receivable_balance > 0
                          ? "text-[#DC2626]"
                          : "text-[#15803D]"
                      }
                    >
                      {formatVND(c.receivable_balance)}
                    </span>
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
                        onClick={() => setEditingCustomer({ ...c })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDeletingCustomer(c)}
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
        open={Boolean(editingCustomer)}
        onClose={() => setEditingCustomer(null)}
        title={`Thông tin khách hàng ${editingCustomer?.customer_code ?? ""}`}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingCustomer(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() =>
                editingCustomer && updateMutation.mutate(editingCustomer)
              }
              disabled={updateMutation.isPending}
            >
              Lưu thay đổi
            </Button>
          </>
        }
      >
        {editingCustomer && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Tên khách hàng</label>
              <Input
                value={editingCustomer.name}
                onChange={(e) =>
                  setEditingCustomer({ ...editingCustomer, name: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Nhóm khách</label>
              <select
                value={editingCustomer.customer_type}
                onChange={(e) =>
                  setEditingCustomer({
                    ...editingCustomer,
                    customer_type: e.target.value as CustomerType,
                  })
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                <option value="retail">Khách lẻ</option>
                <option value="wholesale">Đại lý sỉ</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Số điện thoại</label>
              <Input
                value={editingCustomer.phone ?? ""}
                onChange={(e) =>
                  setEditingCustomer({ ...editingCustomer, phone: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Địa chỉ</label>
              <Input
                value={editingCustomer.address ?? ""}
                onChange={(e) =>
                  setEditingCustomer({
                    ...editingCustomer,
                    address: e.target.value,
                  })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Ghi chú</label>
              <Input
                value={editingCustomer.notes ?? ""}
                onChange={(e) =>
                  setEditingCustomer({ ...editingCustomer, notes: e.target.value })
                }
              />
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingCustomer)}
        title={`Xóa khách hàng ${deletingCustomer?.name ?? ""}?`}
        description="Khách hàng sẽ bị xóa khỏi danh bạ nếu chưa có đơn hàng nào trong sổ."
        confirmLabel="Xóa khách hàng"
        busy={deleteMutation.isPending}
        onConfirm={() =>
          deletingCustomer && deleteMutation.mutate(deletingCustomer.id)
        }
        onCancel={() => setDeletingCustomer(null)}
      />
    </div>
  );
}
