import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Inbox,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { InboxReviewCard } from "@/components/features/inbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatVND, getErrorMessage } from "@/lib/format";
import {
  inboxService,
  type ApprovePendingEntryInput,
  type UpdateImportedEntryInput,
} from "@/services/cloud/inboxService";
import { inventoryService, orderService } from "@/services/local";
import type { PendingEntry } from "@/types/cloud";

interface InboxPageProps {
  onOpenStandaloneMode: (mode: "mobile" | "readonly") => void;
}

export function InboxPage({ onOpenStandaloneMode }: InboxPageProps) {
  const queryClient = useQueryClient();
  const [showResolved, setShowResolved] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const {
    data: entries = [],
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["cloud-inbox", showResolved ? "all" : "pending"],
    queryFn: () => inboxService.listPendingEntries(showResolved),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["inventory", "accounts"],
    queryFn: () => inventoryService.listAccounts(),
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["sales", "customers"],
    queryFn: () => orderService.listCustomers(),
  });

  const { data: skus = [] } = useQuery({
    queryKey: ["inventory", "product-skus"],
    queryFn: () => inventoryService.listProductSkus(),
  });

  const invalidateAllBusinessQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["cloud-inbox"] });
    queryClient.invalidateQueries({ queryKey: ["finance"] });
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    queryClient.invalidateQueries({ queryKey: ["inventory"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-mini-chart"] });
    queryClient.invalidateQueries({ queryKey: ["analytics-report"] });
  };

  const approveMutation = useMutation({
    mutationFn: (payload: ApprovePendingEntryInput) =>
      inboxService.approveAndImportEntry(payload),
    onSuccess: (res) => {
      invalidateAllBusinessQueries();
      setFeedback({
        type: "success",
        message: res.summaryMessage,
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (entryId: string) => inboxService.rejectEntry(entryId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cloud-inbox"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setFeedback({
        type: "success",
        message: "Đã từ chối bản ghi từ xa (không ảnh hưởng sổ gốc).",
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: (entryId: string) => inboxService.reopenEntry(entryId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cloud-inbox"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "audit-logs"] });
      setFeedback({
        type: "success",
        message: "Đã đưa bản ghi quay lại trạng thái Chờ duyệt.",
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const updateImportedMutation = useMutation({
    mutationFn: (payload: UpdateImportedEntryInput) =>
      inboxService.updateImportedEntry(payload),
    onSuccess: (tx) => {
      invalidateAllBusinessQueries();
      setFeedback({
        type: "success",
        message: `Đã cập nhật phiếu ${tx.tx_code} (${formatVND(tx.amount)}) và tự động điều chỉnh số dư tài khoản.`,
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (entry: PendingEntry) => inboxService.deleteEntry(entry),
    onSuccess: (res) => {
      invalidateAllBusinessQueries();
      setFeedback({
        type: res.cloudWarning ? "error" : "success",
        message: res.cloudWarning
          ? `${res.reversedSummary} ${res.cloudWarning}`
          : res.reversedSummary,
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const isBusy =
    approveMutation.isPending ||
    rejectMutation.isPending ||
    reopenMutation.isPending ||
    updateImportedMutation.isPending ||
    deleteMutation.isPending;

  const pendingCount = entries.filter((e) => e.status === "pending").length;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Hộp thư từ xa
            </h1>
            <Badge variant={pendingCount > 0 ? "pendingSolid" : "secondary"}>
              {pendingCount} chờ duyệt
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Kiểm tra giao dịch hoặc đơn hàng gửi từ điện thoại và bấm{" "}
            <strong>&quot;Duyệt &amp; Ghi sổ&quot;</strong> /{" "}
            <strong>&quot;Duyệt &amp; Tạo đơn&quot;</strong> để lưu vào sổ chính.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenStandaloneMode("mobile")}
          >
            <Smartphone className="h-4 w-4 text-[#15803D]" />
            <span>Mở Mobile Quick Entry</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenStandaloneMode("readonly")}
          >
            <ExternalLink className="h-4 w-4 text-slate-600" />
            <span>Xem Web Read-only</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            <span>Quét hộp thư</span>
          </Button>
        </div>
      </div>

      {/* Bộ lọc Chờ duyệt / Tất cả */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={!showResolved ? "default" : "outline"}
          onClick={() => setShowResolved(false)}
        >
          Đang chờ duyệt
        </Button>
        <Button
          type="button"
          size="sm"
          variant={showResolved ? "default" : "outline"}
          onClick={() => setShowResolved(true)}
        >
          Tất cả lịch sử
        </Button>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-md border px-4 py-2.5 text-xs font-medium ${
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

      {/* Danh sách bản ghi */}
      {entries.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Inbox className="h-10 w-10 text-slate-300" />
            <div className="mt-3 text-sm font-semibold text-slate-700">
              Hộp thư từ xa hiện đang trống
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Tất cả bản ghi gửi từ Mobile Web đã được xử lý. Bạn có thể bấm &quot;Mở Mobile Quick Entry&quot; để nhập thử một giao dịch từ xa.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <InboxReviewCard
              key={entry.id}
              entry={entry}
              accounts={accounts}
              customers={customers}
              skus={skus}
              isBusy={isBusy}
              onApprove={(payload) => {
                setFeedback(null);
                approveMutation.mutate(payload);
              }}
              onReject={(id) => {
                setFeedback(null);
                rejectMutation.mutate(id);
              }}
              onReopen={(id) => {
                setFeedback(null);
                reopenMutation.mutate(id);
              }}
              onUpdateImported={(payload) => {
                setFeedback(null);
                updateImportedMutation.mutate(payload);
              }}
              onDelete={(target) => {
                setFeedback(null);
                deleteMutation.mutate(target);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
