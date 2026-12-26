import { useState } from "react";
import { Check, Pencil, Smartphone, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatDateTimeVN, formatVND, todayLocalYmd } from "@/lib/format";
import type { ApprovePendingEntryInput } from "@/services/cloud/inboxService";
import type { PendingEntry, PendingEntryType } from "@/types/cloud";
import type { Account } from "@/types/domain";

const TYPE_LABELS: Record<PendingEntryType, string> = {
  income: "Thu tiền",
  expense: "Chi phí",
  advance: "NV chi hộ",
  order: "Đơn mới",
};

interface InboxReviewCardProps {
  entry: PendingEntry;
  accounts: Account[];
  isBusy: boolean;
  onApprove: (payload: ApprovePendingEntryInput) => void;
  onReject: (entryId: string) => void;
}

export function InboxReviewCard({
  entry,
  accounts,
  isBusy,
  onApprove,
  onReject,
}: InboxReviewCardProps) {
  const [editing, setEditing] = useState(false);
  const [entryType, setEntryType] = useState<PendingEntryType>(entry.entry_type);
  const [title, setTitle] = useState(entry.payload.title ?? "");
  const [amount, setAmount] = useState(String(entry.payload.amount ?? 0));
  const [relatedPerson, setRelatedPerson] = useState(
    entry.payload.related_person ?? ""
  );
  const [note, setNote] = useState(entry.payload.note ?? "");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [txDate, setTxDate] = useState(
    entry.remote_created_at
      ? todayLocalYmd(new Date(entry.remote_created_at))
      : todayLocalYmd()
  );

  const eligibleAccounts =
    entryType === "advance"
      ? accounts.filter((a) => a.owner_type === "staff")
      : accounts.filter((a) => a.owner_type !== "staff");
  const accountOptions =
    eligibleAccounts.length > 0 ? eligibleAccounts : accounts;
  const selectedAccountId = accountOptions.some((a) => a.id === accountId)
    ? accountId
    : accountOptions[0]?.id || "";
  const isPending = entry.status === "pending";

  const handleApproveClick = () => {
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
    });
  };

  return (
    <Card
      className={
        isPending
          ? "border-amber-200/90 bg-white"
          : "border-[#E2E8F0] bg-slate-50/60 opacity-85"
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
                  entry.status === "pending"
                    ? "pendingSolid"
                    : entry.status === "imported"
                      ? "default"
                      : "secondary"
                }
              >
                {entry.status === "pending"
                  ? "Chờ duyệt"
                  : entry.status === "imported"
                    ? "Đã ghi sổ"
                    : "Đã từ chối"}
              </Badge>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Smartphone className="h-3 w-3" />
                {entry.source === "mobile_web" ? "Điện thoại từ xa" : entry.source} •{" "}
                {formatDateTimeVN(entry.remote_created_at)}
              </span>
            </div>

            <div className="text-sm font-semibold text-slate-900">{title}</div>
            {(note || relatedPerson || entry.payload.customer_name) && (
              <div className="text-xs text-slate-500">
                {relatedPerson && (
                  <span className="mr-2 font-medium text-[#B45309]">
                    Người ứng: {relatedPerson}
                  </span>
                )}
                {entry.payload.customer_name && (
                  <span className="mr-2 font-medium text-slate-700">
                    Khách: {entry.payload.customer_name}
                  </span>
                )}
                {note && <span>{note}</span>}
              </div>
            )}
          </div>

          <div className="text-right">
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {formatVND(Number(amount) || 0)}
            </div>
            {isPending && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] hover:underline"
              >
                <Pencil className="h-3 w-3" />
                <span>{editing ? "Thu gọn sửa" : "Sửa nhanh trước khi duyệt"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Khung sửa nhanh & chọn tài khoản ghi sổ */}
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
                    <option value="advance">NV ứng trước</option>
                    <option value="order">Đơn mới</option>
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
                    Người ứng (nếu có)
                  </label>
                  <Input
                    value={relatedPerson}
                    onChange={(e) => setRelatedPerson(e.target.value)}
                    placeholder="VD: Bảo"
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

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-600">
                  {entryType === "advance"
                    ? "TK nhân viên chi hộ:"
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
                  disabled={isBusy}
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Duyệt &amp; Ghi sổ</span>
                </Button>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
