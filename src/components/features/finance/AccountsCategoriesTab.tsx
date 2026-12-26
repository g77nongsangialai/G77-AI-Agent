import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Landmark,
  Pencil,
  Plus,
  Tags,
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
import { SEED_IDS } from "@/db/seed";
import { formatVND, getErrorMessage } from "@/lib/format";
import { financeService } from "@/services/local/financeService";
import type {
  Account,
  AccountOwnerType,
  AccountType,
  CategoryFlowType,
} from "@/types/domain";

const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  cash: "Tiền mặt",
  bank: "Ngân hàng",
  ewallet: "Ví điện tử",
};

const OWNER_TYPE_LABEL: Record<AccountOwnerType, string> = {
  company: "Tài khoản công ty",
  staff: "Tài khoản nhân viên",
};

const FLOW_TYPE_LABEL: Record<CategoryFlowType, string> = {
  income: "Khoản thu",
  expense: "Khoản chi",
  internal: "Nội bộ",
};

const BUILTIN_CAT_IDS = new Set<string>(Object.values(SEED_IDS));

export function AccountsCategoriesTab() {
  const queryClient = useQueryClient();

  // Form tài khoản
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("bank");
  const [accOwnerType, setAccOwnerType] = useState<AccountOwnerType>("company");
  const [bankName, setBankName] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  // Form danh mục
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [flowType, setFlowType] = useState<CategoryFlowType>("expense");
  const [catDesc, setCatDesc] = useState("");

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);

  const updateAccMutation = useMutation({
    mutationFn: (acc: Account) =>
      financeService.updateAccount({
        id: acc.id,
        name: acc.name,
        account_type: acc.account_type,
        owner_type: acc.owner_type === "staff" ? "staff" : "company",
        bank_name: acc.bank_name,
        account_number: acc.account_number,
        opening_balance: acc.opening_balance,
        is_active: acc.is_active,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setEditingAccount(null);
      setFeedback({
        type: "success",
        message: `Đã cập nhật tài khoản ${updated.code} — ${updated.name}.`,
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteAccMutation = useMutation({
    mutationFn: (id: string) => financeService.deleteAccount(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setDeletingAccount(null);
      setFeedback({
        type: "success",
        message: "Đã xóa tài khoản khỏi hệ thống và ghi nhật ký kiểm toán.",
      });
    },
    onError: (err: unknown) => {
      setDeletingAccount(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });
  const { data: reconciliation = [] } = useQuery({
    queryKey: ["finance", "reconciliation"],
    queryFn: () => financeService.reconcileAccountBalances(),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ["finance", "categories"],
    queryFn: () => financeService.listCategories(),
  });

  const createAccMutation = useMutation({
    mutationFn: () =>
      financeService.createAccount({
        code: accCode,
        name: accName,
        account_type: accType,
        owner_type: accOwnerType,
        bank_name: bankName,
        account_number: accNumber,
        opening_balance: Number(openingBalance),
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setFeedback({
        type: "success",
        message: `Đã thêm tài khoản ${created.code} — ${created.name}.`,
      });
      setAccCode("");
      setAccName("");
      setBankName("");
      setAccNumber("");
      setOpeningBalance("0");
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const createCatMutation = useMutation({
    mutationFn: () =>
      financeService.createCategory({
        code: catCode,
        name: catName,
        flow_type: flowType,
        description: catDesc,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["finance", "categories"] });
      setFeedback({
        type: "success",
        message: `Đã thêm danh mục ${created.code} — ${created.name}.`,
      });
      setCatCode("");
      setCatName("");
      setCatDesc("");
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const deleteCatMutation = useMutation({
    mutationFn: (id: string) => financeService.deleteCategory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance", "categories"] });
      setFeedback({
        type: "success",
        message: "Đã xóa danh mục thu chi.",
      });
    },
    onError: (err: unknown) =>
      setFeedback({ type: "error", message: getErrorMessage(err) }),
  });

  const handleCreateAcc = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    createAccMutation.mutate();
  };

  const handleCreateCat = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    createCatMutation.mutate();
  };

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

      {/* Danh sách tài khoản + Đối chiếu số dư khớp 100% */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Landmark className="h-4 w-4 text-[#15803D]" />
            Tài khoản tiền mặt &amp; Ngân hàng
          </CardTitle>
          <CardDescription className="text-sm">
            Bấm vào tài khoản để xem chi tiết, chỉnh sửa thông tin hoặc xóa tài khoản chưa có giao dịch.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã &amp; Tên tài khoản</th>
                <th className="px-5 py-3.5 font-semibold">Phân loại</th>
                <th className="px-5 py-3.5 font-semibold">Hình thức</th>
                <th className="px-5 py-3.5 font-semibold text-right">Đầu kỳ</th>
                <th className="px-5 py-3.5 font-semibold text-right">Số dư hiện tại</th>
                <th className="px-5 py-3.5 font-semibold text-right">Đối chiếu</th>
                <th className="px-5 py-3.5 font-semibold text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {accounts.map((acc) => {
                const rec = reconciliation.find((r) => r.accountId === acc.id);
                const ownerType: AccountOwnerType =
                  acc.owner_type === "staff" ? "staff" : "company";
                return (
                  <tr
                    key={acc.id}
                    onClick={() =>
                      setEditingAccount({ ...acc, owner_type: ownerType })
                    }
                    className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-mono font-semibold text-slate-800">
                        {acc.code}
                      </div>
                      <div className="font-medium text-slate-900">{acc.name}</div>
                      {acc.account_number && (
                        <div className="text-xs text-slate-400">
                          {acc.bank_name} • {acc.account_number}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge
                        variant={ownerType === "staff" ? "pending" : "default"}
                      >
                        {OWNER_TYPE_LABEL[ownerType]}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant="secondary">
                        {ACCOUNT_TYPE_LABEL[acc.account_type]}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-600 tabular-nums">
                      {formatVND(acc.opening_balance)}
                    </td>
                    <td
                      className={`px-5 py-3.5 text-right font-bold tabular-nums ${
                        acc.current_balance < 0
                          ? "text-[#DC2626]"
                          : "text-[#15803D]"
                      }`}
                    >
                      {formatVND(acc.current_balance)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {rec?.isMatched ? (
                        <Badge variant="default">Khớp 100%</Badge>
                      ) : (
                        <Badge variant="danger">
                          Lệch {formatVND(rec?.diff ?? 0)}
                        </Badge>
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
                          onClick={() => setEditingAccount({ ...acc })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Sửa</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDeletingAccount(acc)}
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
        open={Boolean(editingAccount)}
        onClose={() => setEditingAccount(null)}
        title={`Chỉnh sửa tài khoản ${editingAccount?.code ?? ""}`}
        description="Cập nhật tên, ngân hàng, số tài khoản hoặc số dư đầu kỳ (tự động tính lại số dư hiện tại)."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingAccount(null)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              onClick={() =>
                editingAccount && updateAccMutation.mutate(editingAccount)
              }
              disabled={updateAccMutation.isPending}
            >
              {updateAccMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </>
        }
      >
        {editingAccount && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Phân loại tài khoản *
              </label>
              <select
                value={editingAccount.owner_type === "staff" ? "staff" : "company"}
                onChange={(e) =>
                  setEditingAccount({
                    ...editingAccount,
                    owner_type: e.target.value as AccountOwnerType,
                  })
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium"
              >
                <option value="company">Tài khoản công ty</option>
                <option value="staff">Tài khoản nhân viên</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Tên tài khoản *
              </label>
              <Input
                value={editingAccount.name}
                onChange={(e) =>
                  setEditingAccount({ ...editingAccount, name: e.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">
                  Loại tài khoản
                </label>
                <select
                  value={editingAccount.account_type}
                  onChange={(e) =>
                    setEditingAccount({
                      ...editingAccount,
                      account_type: e.target.value as AccountType,
                    })
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
                >
                  <option value="bank">Ngân hàng</option>
                  <option value="cash">Tiền mặt</option>
                  <option value="ewallet">Ví điện tử</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">
                  Số dư đầu kỳ (VNĐ)
                </label>
                <CurrencyInput
                  value={editingAccount.opening_balance}
                  onValueChange={(raw) =>
                    setEditingAccount({
                      ...editingAccount,
                      opening_balance: raw ? Number(raw) : 0,
                    })
                  }
                  className="font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">
                  Tên ngân hàng
                </label>
                <Input
                  value={editingAccount.bank_name ?? ""}
                  onChange={(e) =>
                    setEditingAccount({
                      ...editingAccount,
                      bank_name: e.target.value,
                    })
                  }
                  placeholder="VD: Vietcombank, MBBank..."
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">
                  Số tài khoản
                </label>
                <Input
                  value={editingAccount.account_number ?? ""}
                  onChange={(e) =>
                    setEditingAccount({
                      ...editingAccount,
                      account_number: e.target.value,
                    })
                  }
                  placeholder="Nhập số tài khoản..."
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
              <span className="text-sm font-medium text-slate-700">
                Trạng thái hoạt động
              </span>
              <select
                value={editingAccount.is_active}
                onChange={(e) =>
                  setEditingAccount({
                    ...editingAccount,
                    is_active: Number(e.target.value),
                  })
                }
                className="flex h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold"
              >
                <option value={1}>Đang sử dụng</option>
                <option value={0}>Tạm ngưng</option>
              </select>
            </div>
          </div>
        )}
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deletingAccount)}
        title={`Xóa tài khoản ${deletingAccount?.name ?? ""}?`}
        description="Tài khoản sẽ bị xóa vĩnh viễn nếu chưa phát sinh giao dịch thu chi nào. Nếu đã có giao dịch, hệ thống sẽ chặn để bảo vệ lịch sử sổ quỹ."
        confirmLabel="Xóa tài khoản"
        busy={deleteAccMutation.isPending}
        onConfirm={() =>
          deletingAccount && deleteAccMutation.mutate(deletingAccount.id)
        }
        onCancel={() => setDeletingAccount(null)}
      />

      {/* Form thêm tài khoản mới */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#15803D]" />
            Thêm tài khoản mới
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={handleCreateAcc} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <select
                value={accOwnerType}
                onChange={(e) =>
                  setAccOwnerType(e.target.value as AccountOwnerType)
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-slate-900"
              >
                <option value="company">Tài khoản công ty</option>
                <option value="staff">Tài khoản nhân viên</option>
              </select>
              <Input
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                placeholder="Mã ngân hàng/quỹ (VD: TECHCOMBANK, OCB)"
              />
              <Input
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Chủ tài khoản / Tên quỹ (VD: NGUYEN LE THAI BAO) *"
                required
              />
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                <option value="bank">Ngân hàng</option>
                <option value="cash">Tiền mặt</option>
                <option value="ewallet">Ví điện tử</option>
              </select>
              <Input
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Tên ngân hàng (tùy chọn)"
              />
              <Input
                value={accNumber}
                onChange={(e) => setAccNumber(e.target.value)}
                placeholder="Số tài khoản (tùy chọn)"
              />
              <CurrencyInput
                value={openingBalance}
                onValueChange={setOpeningBalance}
                placeholder="Số dư đầu kỳ (VNĐ)"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={createAccMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                <span>Tạo tài khoản</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Danh mục thu chi */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <Tags className="h-4 w-4 text-[#B45309]" />
            Danh mục Thu / Chi / Nội bộ
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          <form onSubmit={handleCreateCat} className="grid grid-cols-1 gap-2 md:grid-cols-12">
            <Input
              value={catCode}
              onChange={(e) => setCatCode(e.target.value)}
              placeholder="Mã (VD: EXP-RENT)"
              className="md:col-span-2 text-xs"
              required
            />
            <Input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Tên danh mục thu/chi..."
              className="md:col-span-4 text-xs"
              required
            />
            <select
              value={flowType}
              onChange={(e) => setFlowType(e.target.value as CategoryFlowType)}
              className="md:col-span-2 flex h-9 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="expense">Khoản chi</option>
              <option value="income">Khoản thu</option>
              <option value="internal">Nội bộ</option>
            </select>
            <Input
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Mô tả ngắn..."
              className="md:col-span-2 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              className="md:col-span-2"
              disabled={createCatMutation.isPending}
            >
              Thêm danh mục
            </Button>
          </form>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <div className="font-semibold text-slate-800">{cat.name}</div>
                  <div className="truncate text-[11px] text-slate-500">
                    {cat.code} • {cat.description || "—"}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge
                    variant={
                      cat.flow_type === "income"
                        ? "default"
                        : cat.flow_type === "expense"
                          ? "danger"
                          : "secondary"
                    }
                  >
                    {FLOW_TYPE_LABEL[cat.flow_type]}
                  </Badge>
                  {!BUILTIN_CAT_IDS.has(cat.id) && (
                    <button
                      type="button"
                      onClick={() => deleteCatMutation.mutate(cat.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                      title="Xóa danh mục tùy chỉnh"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
