import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Eye,
  KeyRound,
  Lock,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  AiQuickEntryPanel,
  AiSettingsPanel,
  AiSummaryPanel,
} from "@/components/features/ai-assistant";
import { AppUpdaterPanel } from "@/components/features/settings/AppUpdaterPanel";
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
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/format";
import { cn } from "@/lib/utils";
import { snapshotService } from "@/services/cloud/snapshotService";
import {
  clearSupabaseCredentials,
  getSupabaseCredentials,
  saveSupabaseCredentials,
} from "@/services/cloud/supabaseClient";
import { authService, clearAllSeedData } from "@/services/local";
import { useAppStore } from "@/store/useAppStore";

type SettingsTabKey = "ai-assistant" | "ai-config" | "cloud-sync" | "app-update";

interface SettingsPageProps {
  onOpenStandaloneMode: (mode: "mobile" | "readonly") => void;
}

export function SettingsPage({ onOpenStandaloneMode }: SettingsPageProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<SettingsTabKey>("ai-assistant");
  const existing = getSupabaseCredentials();
  const [url, setUrl] = useState(existing?.url ?? "");
  const [anonKey, setAnonKey] = useState(existing?.anonKey ?? "");
  const [adminSyncPin, setAdminSyncPin] = useState(existing?.adminSyncPin ?? "");
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const refreshCloudConfigState = useAppStore((s) => s.refreshCloudConfigState);
  const markSynced = useAppStore((s) => s.markSynced);

  const clearSeedMutation = useMutation({
    mutationFn: () => clearAllSeedData(),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setConfirmClearOpen(false);
      setFeedback({
        type: "success",
        message:
          "Đã dọn sạch toàn bộ dữ liệu mẫu! Số dư quỹ, tồn kho và sổ đơn hàng đã về 0 — sẵn sàng nhập số liệu thật.",
      });
    },
    onError: (err: unknown) => {
      setConfirmClearOpen(false);
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const pushSnapshotMutation = useMutation({
    mutationFn: () => snapshotService.pushSnapshotToCloud(),
    onSuccess: (res) => {
      markSynced(res.syncedAt);
      setFeedback({
        type: "success",
        message:
          res.mode === "supabase"
            ? "Đã đẩy bản sao tổng quan mới nhất lên Cloud cho trang Web chỉ đọc!"
            : "Đã cập nhật bản tổng quan cục bộ (có thể xem ngay ở giao diện Web chỉ đọc).",
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const changePwdMutation = useMutation({
    mutationFn: async () => {
      if (newPwd !== confirmPwd) {
        throw new Error("Mật khẩu mới nhập lại chưa khớp.");
      }
      await authService.changePassword(currentPwd, newPwd);
    },
    onSuccess: () => {
      setCurrentPwd("");
      setNewPwd("");
      setConfirmPwd("");
      setFeedback({
        type: "success",
        message: "Đã đổi mật khẩu đăng nhập Admin thành công.",
      });
    },
    onError: (err: unknown) => {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    },
  });

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      saveSupabaseCredentials(url, anonKey, adminSyncPin);
      refreshCloudConfigState();
      setFeedback({
        type: "success",
        message:
          "Đã lưu cấu hình Supabase URL, Anon Key và Mã bí mật đồng bộ Admin (Sync PIN) trên máy cục bộ.",
      });
    } catch (err) {
      setFeedback({ type: "error", message: getErrorMessage(err) });
    }
  };

  const handleClear = () => {
    clearSupabaseCredentials();
    setUrl("");
    setAnonKey("");
    setAdminSyncPin("");
    refreshCloudConfigState();
    setFeedback({
      type: "success",
      message:
        "Đã xóa cấu hình Supabase lưu tại trình duyệt.",
    });
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Trợ lý AI &amp; Cài đặt
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Nhập liệu thông minh, tóm tắt kinh doanh, cấu hình đồng bộ và quản lý dữ liệu hệ thống.
        </p>
      </div>

      {/* 3 Tab gọn gàng */}
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#E2E8F0] bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("ai-assistant")}
          className={cn(
            "flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors",
            activeTab === "ai-assistant"
              ? "bg-[#15803D] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          <Bot className="h-4 w-4" />
          <span>Trợ lý G77 AI</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ai-config")}
          className={cn(
            "flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors",
            activeTab === "ai-config"
              ? "bg-[#15803D] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          <Settings2 className="h-4 w-4" />
          <span>Cài đặt AI (API Key)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("cloud-sync")}
          className={cn(
            "flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors",
            activeTab === "cloud-sync"
              ? "bg-[#15803D] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          <Cloud className="h-4 w-4" />
          <span>Cloud Sync (Supabase)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("app-update")}
          className={cn(
            "flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors",
            activeTab === "app-update"
              ? "bg-[#15803D] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          <RefreshCw className="h-4 w-4" />
          <span>Cập nhật ứng dụng</span>
        </button>
      </div>

      {/* Tab 1: Trợ lý G77 AI (Quick Entry + Smart Summary & Q&A) */}
      {activeTab === "ai-assistant" && (
        <div className="space-y-6">
          <AiQuickEntryPanel />
          <AiSummaryPanel />
        </div>
      )}

      {/* Tab 2: Cài đặt AI */}
      {activeTab === "ai-config" && <AiSettingsPanel />}

      {/* Tab 4: Cập nhật ứng dụng */}
      {activeTab === "app-update" && <AppUpdaterPanel />}

      {/* Tab 3: Cloud Sync & Dọn dữ liệu mẫu */}
      {activeTab === "cloud-sync" && (
        <div className="space-y-6">
          {/* Dọn dữ liệu mẫu (Xác nhận kép) */}
          <Card className="border-red-200 bg-red-50/30">
            <CardHeader className="border-b border-red-200/70 pb-4">
              <CardTitle className="flex items-center gap-2 text-base text-[#DC2626]">
                <Trash2 className="h-4 w-4" />
                Xóa dữ liệu mẫu &amp; Bắt đầu sổ thật
              </CardTitle>
              <CardDescription className="text-sm text-slate-600">
                Xóa sạch toàn bộ đơn hàng, giao dịch, tài khoản mẫu, lô gạo, thành phẩm, phiếu đóng gói, khách hàng và hộp thư mẫu. Giữ lại danh mục thu chi chuẩn và 3 khung túi PA/PE (tồn về 0) để bạn bắt đầu sổ trắng hoàn toàn.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
              <span className="text-sm text-slate-600">
                Khuyến nghị bấm <strong>Backup dữ liệu</strong> ở trang Báo cáo trước khi thực hiện.
              </span>
              <Button
                type="button"
                variant="destructive"
                onClick={() => setConfirmClearOpen(true)}
              >
                <Trash2 className="h-4 w-4" />
                <span>Xóa dữ liệu mẫu</span>
              </Button>
            </CardContent>
          </Card>

          <ConfirmDialog
            open={confirmClearOpen}
            title="Xác nhận xóa toàn bộ dữ liệu mẫu"
            description="Hành động này sẽ xóa hết đơn hàng, giao dịch thu chi, lô gạo, nhật ký đóng gói và khách hàng mẫu để đưa sổ về trạng thái trắng. Không thể hoàn tác."
            confirmLabel="Xóa sạch dữ liệu mẫu"
            requirePhrase="XOA DU LIEU MAU"
            busy={clearSeedMutation.isPending}
            onConfirm={() => clearSeedMutation.mutate()}
            onCancel={() => setConfirmClearOpen(false)}
          />

          <Card>
            <CardHeader className="border-b border-[#E2E8F0] pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#15803D]" />
                  Cấu hình kết nối Supabase Free
                </CardTitle>
                <Badge variant={existing ? "default" : "secondary"}>
                  {existing
                    ? `Đang dùng (${existing.source})`
                    : "Chưa cấu hình (Local Mode)"}
                </Badge>
              </div>
              <CardDescription>
                Chỉ sử dụng <strong>Supabase URL</strong> và{" "}
                <strong>Publishable / Anon Key</strong>. Tuyệt đối KHÔNG nhập
                Service Role Key vào ứng dụng frontend.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <form onSubmit={handleSave} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Supabase Project URL
                  </label>
                  <Input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://xxxxxxxxxxxx.supabase.co"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Supabase Anon / Publishable Key
                  </label>
                  <Input
                    type="password"
                    value={anonKey}
                    onChange={(e) => setAnonKey(e.target.value)}
                    placeholder="sb_publishable_... hoặc eyJhbGci..."
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Mã bí mật đồng bộ Admin (Admin Sync PIN)
                  </label>
                  <Input
                    type="password"
                    value={adminSyncPin}
                    onChange={(e) => setAdminSyncPin(e.target.value)}
                    placeholder="Khớp với admin_sync_pin trong bảng g77_sync_secrets trên Supabase"
                  />
                  <p className="text-[11px] text-slate-500">
                    Dùng để xác thực khi đẩy Snapshot lên Web Read-only và duyệt Hộp thư từ xa mà vẫn khóa chặt quyền ghi trực tiếp.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                    <span>
                      Bảo mật bằng phân quyền RLS và hàm xác thực PIN trên Cloud.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {existing?.source === "settings" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleClear}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa cấu hình</span>
                      </Button>
                    )}
                    <Button type="submit" size="sm">
                      Lưu cấu hình Supabase
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[#E2E8F0] pb-4">
              <CardTitle>
                Truy cập nhanh 2 giao diện Cloud &amp; Đồng bộ Snapshot
              </CardTitle>
              <CardDescription>
                Hỗ trợ build chung repo lên Vercel: `/mobile` cho Admin nhập
                nhanh trên điện thoại, `/readonly` cho thành viên xem Dashboard
                chỉ đọc.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <Button
                  type="button"
                  onClick={() => pushSnapshotMutation.mutate()}
                  disabled={pushSnapshotMutation.isPending}
                  className="h-auto flex-col items-start gap-1 py-3 px-4 text-left"
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <CloudUpload className="h-4 w-4" />
                    <span>
                      {pushSnapshotMutation.isPending
                        ? "Đang đẩy Snapshot..."
                        : "Đẩy Snapshot lên Cloud"}
                    </span>
                  </div>
                  <span className="text-[11px] font-normal opacity-90">
                    Cập nhật số liệu Web chỉ đọc
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenStandaloneMode("mobile")}
                  className="h-auto flex-col items-start gap-1 py-3 px-4 text-left"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Smartphone className="h-4 w-4 text-[#15803D]" />
                    <span>Mở Nhập nhanh từ xa</span>
                  </div>
                  <span className="text-[11px] font-normal text-slate-500">
                    Giao diện điện thoại (/mobile)
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenStandaloneMode("readonly")}
                  className="h-auto flex-col items-start gap-1 py-3 px-4 text-left"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Eye className="h-4 w-4 text-[#B45309]" />
                    <span>Mở Web Dashboard chỉ đọc</span>
                  </div>
                  <span className="text-[11px] font-normal text-slate-500">
                    Giao diện xem báo cáo (/readonly)
                  </span>
                </Button>
              </div>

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

          <Card>
            <CardHeader className="border-b border-[#E2E8F0] pb-4">
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#15803D]" />
                Đổi mật khẩu đăng nhập Admin
              </CardTitle>
              <CardDescription>
                Bảo vệ quyền truy cập sổ gốc trên máy tính Windows này.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setFeedback(null);
                  changePwdMutation.mutate();
                }}
                className="grid grid-cols-1 gap-3 md:grid-cols-4"
              >
                <Input
                  type="password"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="Mật khẩu hiện tại *"
                  required
                />
                <Input
                  type="password"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Mật khẩu mới (≥ 6 ký tự) *"
                  required
                />
                <Input
                  type="password"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới *"
                  required
                />
                <Button type="submit" disabled={changePwdMutation.isPending}>
                  {changePwdMutation.isPending ? "Đang lưu..." : "Đổi mật khẩu"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
