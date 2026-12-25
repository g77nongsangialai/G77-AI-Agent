import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  Check,
  Maximize2,
  MessageSquare,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatVND, getErrorMessage } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  aiService,
  getAiConfig,
  type AiChatTurn,
  type AiTransactionDraft,
} from "@/services/cloud/aiService";
import { aiDraftCommitService, inventoryService } from "@/services/local";
import { useAppStore } from "@/store/useAppStore";

type ChatMode = "qa" | "draft";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  draft?: AiTransactionDraft;
  draftCommitted?: boolean;
  source?: string;
}

const QA_QUICK_CHIPS = [
  "Tình hình kinh doanh tháng này thế nào?",
  "Khách nào đang còn công nợ?",
  "Túi PA/PE hay gạo nào sắp hết?",
  "Tư vấn tối ưu biên lợi nhuận gạo ST25",
];

const DRAFT_QUICK_CHIPS = [
  "Mua bao bì 34.000đ, Bảo ứng trước",
  "Thu tiền bán lẻ 195k chuyển khoản",
];

export function FloatingAiChatBox() {
  const queryClient = useQueryClient();
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ChatMode>("qa");
  const [inputText, setInputText] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Chào bạn! Tôi là Trợ lý G77 AI. Bạn có thể hỏi nhanh số liệu kinh doanh hoặc nhập câu tiếng Việt để tạo bản nháp giao dịch chờ duyệt.",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
    enabled: open,
  });

  const selectedAccountId = accountId || accounts[0]?.id || "";
  const selectedToAccountId =
    toAccountId ||
    accounts.find((a) => a.id !== selectedAccountId)?.id ||
    "";

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  const aiConfig = getAiConfig();
  const hasApiKey = Boolean(aiConfig.enabled && aiConfig.apiKey);

  const sendMutation = useMutation({
    mutationFn: async ({
      text,
      activeMode,
      history,
    }: {
      text: string;
      activeMode: ChatMode;
      history: AiChatTurn[];
    }) => {
      if (activeMode === "draft") {
        const draft = await aiService.parseNaturalEntryToDraft(text);
        return { kind: "draft" as const, draft };
      }
      const qa = await aiService.chatWithAssistant(history, "month");
      return { kind: "qa" as const, qa };
    },
    onSuccess: (res) => {
      if (res.kind === "draft") {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            role: "assistant",
            text: "Tôi đã tạo bản nháp giao dịch. Kiểm tra lại rồi bấm Xác nhận & Ghi sổ nhé:",
            draft: res.draft,
            source: res.draft.source,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            role: "assistant",
            text: res.qa.warning
              ? `${res.qa.answer}\n\n(${res.qa.warning})`
              : res.qa.answer,
            source: res.qa.source,
          },
        ]);
      }
    },
    onError: (err: unknown) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          text: `Không thể xử lý yêu cầu: ${getErrorMessage(err)}`,
        },
      ]);
    },
  });

  const commitDraftMutation = useMutation({
    mutationFn: async ({
      msgId,
      draft,
    }: {
      msgId: string;
      draft: AiTransactionDraft;
    }) => {
      const tx = await aiDraftCommitService.commitApprovedDraft({
        draft,
        account_id: selectedAccountId,
        to_account_id: draft.type === "transfer" ? selectedToAccountId : null,
      });
      return { msgId, tx };
    },
    onSuccess: ({ msgId, tx }) => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["inventory", "accounts"] });
      setMessages((prev) =>
        prev
          .map((m) => (m.id === msgId ? { ...m, draftCommitted: true } : m))
          .concat({
            id: `ok-${Date.now()}`,
            role: "assistant",
            text: `Đã ghi sổ thành công phiếu ${tx.tx_code} (${formatVND(tx.amount)}) vào sổ chính kèm nhật ký kiểm toán.`,
          })
      );
    },
    onError: (err: unknown) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `cerr-${Date.now()}`,
          role: "assistant",
          text: `Ghi sổ thất bại: ${getErrorMessage(err)}`,
        },
      ]);
    },
  });

  const dispatchText = (text: string, targetMode = mode) => {
    const clean = text.trim();
    if (!clean || sendMutation.isPending) return;
    const nextHistory: AiChatTurn[] = [
      ...messages
        .filter((m) => m.id !== "welcome" && !m.draft)
        .map((m) => ({ role: m.role, content: m.text })),
      { role: "user", content: clean },
    ];
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: clean },
    ]);
    setInputText("");
    sendMutation.mutate({
      text: clean,
      activeMode: targetMode,
      history: nextHistory,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    dispatchText(inputText);
  };

  const openFullAiPage = () => {
    setActiveRoute("ai-settings");
    setOpen(false);
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3 print:hidden">
      {/* Khung Chat Box nổi */}
      {open && (
        <div className="flex h-[520px] w-[360px] sm:w-[410px] flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#15803D] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold leading-tight">
                  <span>Trợ lý G77 AI</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                      hasApiKey
                        ? "bg-emerald-400/25 text-white"
                        : "bg-amber-400/25 text-amber-100"
                    )}
                  >
                    {hasApiKey ? aiConfig.provider.toUpperCase() : "Cục bộ"}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-100">
                  {hasApiKey
                    ? "Đang hiểu toàn bộ sổ quỹ, kho gạo & đơn hàng G77"
                    : "Gắn API Key trong Cài đặt AI để chat thông minh hơn"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openFullAiPage}
                title="Mở trang Trợ lý G77 AI đầy đủ"
                className="rounded-md p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Thu gọn"
                className="rounded-md p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Chuyển chế độ: Hỏi đáp / Nhập bản nháp */}
          <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-[#F8FAFC] p-2">
            <button
              type="button"
              onClick={() => setMode("qa")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors",
                mode === "qa"
                  ? "bg-white text-[#15803D] shadow-sm border border-[#E2E8F0]"
                  : "text-slate-500 hover:text-slate-800"
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Hỏi số liệu</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("draft")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors",
                mode === "draft"
                  ? "bg-white text-[#15803D] shadow-sm border border-[#E2E8F0]"
                  : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Nhập nhanh bản nháp</span>
            </button>
          </div>

          {/* Nội dung hội thoại */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-3 overflow-y-auto bg-[#F8FAFC]/60 p-4 text-sm"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col",
                  msg.role === "user" ? "items-end" : "items-start"
                )}
              >
                <div
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line",
                    msg.role === "user"
                      ? "bg-[#15803D] text-white rounded-br-sm"
                      : "border border-[#E2E8F0] bg-white text-slate-800 rounded-bl-sm shadow-sm"
                  )}
                >
                  {msg.text}

                  {/* Thẻ bản nháp giao dịch chờ Admin xác nhận */}
                  {msg.draft && (
                    <div className="mt-2.5 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5 text-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="pending">
                          {msg.draft.type === "advance"
                            ? "Chi hộ / Tạm ứng"
                            : msg.draft.type === "reimbursement"
                              ? "Hoàn ứng"
                              : msg.draft.type === "transfer"
                                ? "Chuyển nội bộ"
                                : msg.draft.type === "income"
                                  ? "Thực thu"
                                  : "Thực chi"}
                        </Badge>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatVND(msg.draft.amount)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        <div>
                          <strong>Danh mục:</strong> {msg.draft.category}
                        </div>
                        {msg.draft.related_person && (
                          <div>
                            <strong>Nhân viên:</strong> {msg.draft.related_person}
                          </div>
                        )}
                        <div>
                          <strong>Ngày:</strong> {msg.draft.tx_date}
                        </div>
                      </div>

                      {msg.draftCommitted ? (
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                          <Check className="h-3.5 w-3.5" /> Đã ghi sổ
                        </div>
                      ) : (
                        <div className="space-y-2 pt-1">
                          {accounts.length > 0 ? (
                            <div className="space-y-1.5">
                              <select
                                value={selectedAccountId}
                                onChange={(e) => setAccountId(e.target.value)}
                                className="h-8 w-full rounded border border-[#E2E8F0] bg-white px-2 text-[11px]"
                              >
                                {accounts.map((acc) => (
                                  <option key={acc.id} value={acc.id}>
                                    {acc.name} ({formatVND(acc.current_balance)})
                                  </option>
                                ))}
                              </select>
                              {msg.draft.type === "transfer" && (
                                <select
                                  value={selectedToAccountId}
                                  onChange={(e) => setToAccountId(e.target.value)}
                                  className="h-8 w-full rounded border border-[#E2E8F0] bg-white px-2 text-[11px]"
                                >
                                  {accounts
                                    .filter((a) => a.id !== selectedAccountId)
                                    .map((acc) => (
                                      <option key={acc.id} value={acc.id}>
                                        Đích: {acc.name} ({formatVND(acc.current_balance)})
                                      </option>
                                    ))}
                                </select>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#DC2626]">
                              Chưa có tài khoản quỹ — hãy tạo tài khoản ở mục Tài chính trước.
                            </div>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            className="w-full h-8 text-xs"
                            disabled={
                              commitDraftMutation.isPending || accounts.length === 0
                            }
                            onClick={() =>
                              commitDraftMutation.mutate({
                                msgId: msg.id,
                                draft: msg.draft!,
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Xác nhận &amp; Ghi sổ</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {sendMutation.isPending && (
              <div className="text-xs text-slate-400">G77 AI đang trả lời...</div>
            )}
          </div>

          {/* Gợi ý 1-click */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-[#E2E8F0] bg-white px-3 py-2">
            {(mode === "qa" ? QA_QUICK_CHIPS : DRAFT_QUICK_CHIPS).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => dispatchText(chip)}
                className="shrink-0 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] text-slate-600 hover:border-[#15803D] hover:text-[#15803D]"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Ô nhập chat */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#E2E8F0] bg-white p-3"
          >
            <Input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                mode === "qa"
                  ? "Hỏi nhanh doanh thu, tồn kho..."
                  : "VD: Mua bao bì 34k Bảo ứng trước..."
              }
              className="h-9 text-xs"
            />
            <Button
              type="submit"
              size="icon"
              disabled={sendMutation.isPending || !inputText.trim()}
              aria-label="Gửi"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      )}

      {/* Nút nổi góc dưới bên phải */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full bg-[#15803D] px-4 py-3 text-sm font-semibold text-white shadow-lg transition-all hover:bg-[#166534] hover:shadow-xl active:scale-95"
        title="Mở nhanh Trợ lý G77 AI"
      >
        {open ? <X className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
        <span>{open ? "Đóng AI" : "G77 AI"}</span>
      </button>
    </div>
  );
}
