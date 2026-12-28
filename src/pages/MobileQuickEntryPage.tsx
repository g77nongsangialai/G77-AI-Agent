import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Maximize2,
  QrCode,
  Send,
  Sprout,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { formatVND, getErrorMessage } from "@/lib/format";
import { inboxService } from "@/services/cloud/inboxService";
import { cn } from "@/lib/utils";
import type { PendingEntryType } from "@/types/cloud";

const ENTRY_TYPES: Array<{
  key: PendingEntryType;
  label: string;
  desc: string;
}> = [
  { key: "expense", label: "Chi phí", desc: "Ship, bao bì, tạp chi" },
  { key: "income", label: "Thu tiền", desc: "Thu lẻ, thu nợ khách" },
  { key: "advance", label: "Ứng tiền", desc: "Nhân viên chi hộ" },
  { key: "order", label: "Đơn mới", desc: "Khách đặt mua gạo" },
];

const QUICK_AMOUNTS = [30_000, 39_000, 60_000, 79_000, 120_000, 150_000, 200_000];
const BANK_QR_IMAGE = "/qr/OCB_G77.jpg";
const BANK_ACCOUNT_NUMBER = "0218100000249005";
const BANK_ACCOUNT_HOLDER = "Chau Thai Nhat Minh";

interface MobileQuickEntryPageProps {
  onExitStandalone?: () => void;
}

export function MobileQuickEntryPage({
  onExitStandalone,
}: MobileQuickEntryPageProps) {
  const queryClient = useQueryClient();
  const [entryType, setEntryType] = useState<PendingEntryType>("expense");
  const [amount, setAmount] = useState("");
  const [amountParseError, setAmountParseError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [relatedPerson, setRelatedPerson] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(BANK_ACCOUNT_NUMBER);
      setCopiedAccount(true);
      window.setTimeout(() => setCopiedAccount(false), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  const submitMutation = useMutation({
    mutationFn: () =>
      inboxService.submitQuickEntry({
        entry_type: entryType,
        amount: Math.round(Number(amount) || 0),
        title,
        related_person: entryType === "advance" ? relatedPerson : undefined,
        customer_name: entryType === "order" ? customerName : undefined,
        customer_phone: entryType === "order" ? customerPhone : undefined,
        note,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["cloud-inbox"] });
      setFeedback({
        type: "success",
        message:
          res.target === "supabase"
            ? `Đã gửi thành công lên Cloud Inbox (${formatVND(res.entry.payload.amount ?? 0)}). Về nhà mở app Windows để Duyệt & Ghi sổ!`
            : `Đã gửi vào Hộp thư tạm cục bộ (${formatVND(res.entry.payload.amount ?? 0)}). Quay lại Desktop → Hộp thư từ xa để Duyệt & Ghi sổ.`,
      });
      setAmount("");
      setTitle("");
      setNote("");
      setRelatedPerson("");
      setCustomerName("");
      setCustomerPhone("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (amountParseError) {
      setFeedback({ type: "error", message: amountParseError });
      return;
    }
    const parsedNum = Number(amount);
    if (!Number.isSafeInteger(parsedNum) || parsedNum < 1000) {
      setFeedback({
        type: "error",
        message: "Vui lòng nhập số tiền hợp lệ (tối thiểu 1.000 đ, hỗ trợ gõ 40k, 1.5m).",
      });
      return;
    }
    submitMutation.mutate();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 text-slate-900">
      <div className="mx-auto max-w-md space-y-5">
        {/* Header 1 cột gọn nhẹ */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#15803D] text-white shadow-sm">
              <Sprout className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                G77 Nhập Nhanh Từ Xa
              </h1>
              <p className="text-xs text-slate-500">
                Gửi nhanh về sổ gốc ở nhà
              </p>
            </div>
          </div>

          {onExitStandalone && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExitStandalone}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Desktop</span>
            </Button>
          )}
        </div>

        {/* Form 1 cột tối ưu ngón tay trên điện thoại */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm"
        >
          {/* Chọn loại 2x2 nút bấm to */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700">
              1. Chọn loại ghi nhận
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {ENTRY_TYPES.map((item) => {
                const active = entryType === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setEntryType(item.key)}
                    className={cn(
                      "rounded-xl border px-3 py-3 text-left transition-all",
                      active
                        ? "border-[#15803D] bg-[#15803D]/10 text-[#15803D] ring-2 ring-[#15803D]/20"
                        : "border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    <div className="text-sm font-bold">{item.label}</div>
                    <div className="mt-0.5 text-[11px] opacity-75">
                      {item.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Số tiền */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700">
              2. Số tiền (VNĐ) *
            </label>
            <CurrencyInput
              value={amount}
              onValueChange={setAmount}
              onParseErrorChange={setAmountParseError}
              showWords
              placeholder="VD: 39.000 hoặc 40k, 1.5m"
              className="h-12 text-lg font-bold"
              required
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_AMOUNTS.map((val) => {
                const isSelected = Number(amount) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAmount(String(val))}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors",
                      isSelected
                        ? "border-[#15803D] bg-[#15803D]/10 text-[#15803D]"
                        : "border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:border-[#15803D] hover:text-[#15803D]"
                    )}
                  >
                    {val / 1000}k
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nội dung */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              3. Nội dung *
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                entryType === "advance"
                  ? "VD: Mua bao bì & băng keo đóng hàng"
                  : entryType === "order"
                    ? "VD: 2 túi ST25 5kg giao Q2"
                    : "VD: Cước ship Ahamove giao đơn sỉ"
              }
              className="h-11 text-sm"
              required
            />
          </div>

          {/* Trường phụ theo loại */}
          {entryType === "advance" && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Nhân viên ứng trước
              </label>
              <Input
                value={relatedPerson}
                onChange={(e) => setRelatedPerson(e.target.value)}
                placeholder="VD: Bảo"
                className="h-11 text-sm"
              />
            </div>
          )}

          {entryType === "order" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Tên khách hàng
                </label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="VD: Cô Hạnh Thảo Điền"
                  className="h-11 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Số điện thoại KH
                </label>
                <Input
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="VD: 0901 234 567"
                  className="h-11 text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          {/* Ghi chú */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              4. Ghi chú (tùy chọn)
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Thêm thông tin chuyển khoản, địa chỉ..."
              className="h-11 text-sm"
            />
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-3 text-xs font-medium ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
                  : "border-red-200 bg-red-50 text-[#DC2626]"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Nút bấm to: Gửi về máy ở nhà */}
          <Button
            type="submit"
            disabled={submitMutation.isPending}
            className="h-12 w-full rounded-xl text-base font-bold"
          >
            <Send className="h-4 w-4" />
            <span>
              {submitMutation.isPending ? "Đang gửi..." : "Gửi về máy ở nhà"}
            </span>
          </Button>
        </form>

        {/* Thẻ Mã QR Ngân hàng OCB bên dưới form */}
        <section className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#15803D]/10 text-[#15803D]">
                <QrCode className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Mã QR Chuyển khoản (OCB)
                </h2>
                <p className="text-xs text-slate-500">
                  Đưa khách quét khi giao hàng hoặc nộp tiền
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setQrExpanded(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#15803D] hover:text-[#15803D]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Phóng to</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setQrExpanded(true)}
            className="block w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-2 transition-transform active:scale-[0.99]"
            aria-label="Phóng to mã QR ngân hàng OCB"
          >
            <img
              src={BANK_QR_IMAGE}
              alt="Mã QR ngân hàng OCB - Chau Thai Nhat Minh"
              className="mx-auto w-full max-w-[280px] rounded-lg object-contain"
              loading="lazy"
            />
          </button>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-700">
                {BANK_ACCOUNT_HOLDER} · OCB
              </div>
              <div className="text-sm font-bold tracking-wide text-slate-900 tabular-nums">
                {BANK_ACCOUNT_NUMBER}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyAccount}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#15803D] hover:text-[#15803D]"
            >
              {copiedAccount ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  <span className="text-[#15803D]">Đã chép</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Chép STK</span>
                </>
              )}
            </button>
          </div>
        </section>

        <p className="text-center text-[11px] text-slate-400">
          Dữ liệu chỉ vào Hộp thư tạm — an toàn tuyệt đối, không tự sửa sổ gốc.
        </p>
      </div>

      {/* Modal phóng to mã QR toàn màn hình cho khách dễ quét */}
      {qrExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4 backdrop-blur-xs"
          onClick={() => setQrExpanded(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Mã QR ngân hàng OCB phóng to"
        >
          <div
            className="relative w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Mã QR Chuyển khoản OCB
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {BANK_ACCOUNT_HOLDER} · {BANK_ACCOUNT_NUMBER}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrExpanded(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
                aria-label="Đóng mã QR"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={BANK_QR_IMAGE}
              alt="Mã QR ngân hàng OCB phóng to"
              className="w-full rounded-xl border border-slate-100 object-contain"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setQrExpanded(false)}
              className="mt-3 h-10 w-full rounded-xl text-sm font-semibold"
            >
              Đóng để nhập nhanh
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
