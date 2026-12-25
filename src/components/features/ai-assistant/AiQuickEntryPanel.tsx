import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Send,
  ShieldAlert,
  X,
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
import { formatVND, getErrorMessage } from "@/lib/format";
import {
  aiService,
  type AiTransactionDraft,
} from "@/services/cloud/aiService";
import { aiDraftCommitService, inventoryService } from "@/services/local";
import type { FinancialTxType } from "@/types/domain";

const SAMPLE_PROMPTS = [
  "Mua bao bì 34.000đ, Bảo ứng trước, danh mục bao bì đóng gói",
  "Thu tiền bán lẻ 390k chị Lan chuyển khoản",
  "Cước ship Ahamove 65.000đ giao đơn sỉ quận 7",
];

export function AiQuickEntryPanel() {
  const queryClient = useQueryClient();
  const [promptText, setPromptText] = useState("");
  const [draft, setDraft] = useState<AiTransactionDraft | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const selectedAccountId = accountId || accounts[0]?.id || "";
  const selectedToAccountId =
    toAccountId || accounts.find((a) => a.id !== selectedAccountId)?.id || "";

  const parseMutation = useMutation({
    mutationFn: (text: string) => aiService.parseNaturalEntryToDraft(text),
    onSuccess: (parsedDraft) => {
      setDraft(parsedDraft);
      setFeedback(null);
    },
    onError: (err: unknown) => {
      setDraft(null);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error("Không có bản nháp để ghi sổ.");
      return aiDraftCommitService.commitApprovedDraft({
        draft,
        account_id: selectedAccountId,
        to_account_id: draft.type === "transfer" ? selectedToAccountId : null,
      });
    },
    onSuccess: (tx) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setFeedback({
        type: "success",
        message: `Đã xác nhận & ghi sổ thành công phiếu ${tx.tx_code} (${formatVND(tx.amount)}).`,
      });
      setDraft(null);
      setPromptText("");
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleAnalyze = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    parseMutation.mutate(promptText);
  };

  return (
    <Card>
      <CardHeader className="border-b border-[#E2E8F0] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#15803D]" />
            Quick Entry — Nhập liệu tự nhiên bằng tiếng Việt
          </CardTitle>
          <Badge variant="outline" className="gap-1">
            <ShieldAlert className="h-3 w-3 text-[#B45309]" />
            Chỉ tạo bản nháp chờ Admin duyệt
          </Badge>
        </div>
        <CardDescription>
          Nhập câu mô tả tự nhiên → G77 AI chuyển thành bản nháp JSON chuẩn. Tuyệt đối không tự ý ghi sổ hay sửa số dư.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-5 space-y-4">
        {/* Gợi ý mẫu 1-click */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Ví dụ nhanh:</span>
          {SAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setPromptText(sample);
                parseMutation.mutate(sample);
              }}
              className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-[#15803D] hover:text-[#15803D]"
            >
              {sample}
            </button>
          ))}
        </div>

        {/* Ô nhập liệu tự nhiên */}
        <form onSubmit={handleAnalyze} className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            placeholder='VD: "Mua bao bì 34.000đ, Bảo ứng trước, danh mục bao bì đóng gói"'
            className="flex-1"
            required
          />
          <Button type="submit" disabled={parseMutation.isPending}>
            <Send className="h-4 w-4" />
            <span>
              {parseMutation.isPending ? "Đang phân tích..." : "Tạo bản nháp AI"}
            </span>
          </Button>
        </form>

        {/* Bản nháp giao dịch chờ Admin duyệt */}
        {draft && (
          <div className="rounded-xl border-2 border-amber-300/80 bg-amber-50/30 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="pendingSolid">Bản nháp chờ Admin xác nhận</Badge>
                <Badge variant="secondary">Nguồn: {draft.source}</Badge>
              </div>
              <button
                type="button"
                onClick={() => setShowJson((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{showJson ? "Ẩn JSON" : "Xem JSON thô"}</span>
              </button>
            </div>

            {draft.warning && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{draft.warning}</span>
              </div>
            )}

            {showJson && (
              <pre className="overflow-x-auto rounded-md border border-[#E2E8F0] bg-slate-900 p-3 text-[11px] text-emerald-300">
                {JSON.stringify(draft, null, 2)}
              </pre>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Loại giao dịch
                </label>
                <select
                  value={draft.type}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      type: e.target.value as FinancialTxType,
                    })
                  }
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
                >
                  <option value="income">Thu tiền</option>
                  <option value="expense">Chi phí</option>
                  <option value="advance">NV ứng trước / Chi hộ</option>
                  <option value="reimbursement">Hoàn ứng</option>
                  <option value="transfer">Chuyển nội bộ</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Số tiền (VNĐ)
                </label>
                <CurrencyInput
                  value={draft.amount}
                  onValueChange={(raw) =>
                    setDraft({ ...draft, amount: raw ? Number(raw) : 0 })
                  }
                  className="bg-white text-xs font-bold"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Ngày giao dịch
                </label>
                <Input
                  type="date"
                  value={draft.tx_date}
                  onChange={(e) =>
                    setDraft({ ...draft, tx_date: e.target.value })
                  }
                  className="bg-white text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Danh mục
                </label>
                <Input
                  value={draft.category}
                  onChange={(e) =>
                    setDraft({ ...draft, category: e.target.value })
                  }
                  className="bg-white text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Nhân viên liên quan
                </label>
                <Input
                  value={draft.related_person ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      related_person: e.target.value || null,
                    })
                  }
                  placeholder="VD: Bảo"
                  className="bg-white text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Tài khoản ghi sổ
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatVND(acc.current_balance)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {draft.type === "transfer" && (
              <div className="max-w-sm space-y-1">
                <label className="text-[11px] font-medium text-slate-700">
                  Tài khoản đích nhận chuyển khoản
                </label>
                <select
                  value={selectedToAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
                >
                  {accounts
                    .filter((a) => a.id !== selectedAccountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-700">
                Ghi chú bút toán
              </label>
              <Input
                value={draft.note}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                className="bg-white text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDraft(null)}
                disabled={commitMutation.isPending}
              >
                <X className="h-3.5 w-3.5" />
                <span>Hủy bản nháp</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => commitMutation.mutate()}
                disabled={commitMutation.isPending}
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  {commitMutation.isPending
                    ? "Đang ghi sổ..."
                    : "Xác nhận & Ghi sổ"}
                </span>
              </Button>
            </div>
          </div>
        )}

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
      </CardContent>
    </Card>
  );
}
