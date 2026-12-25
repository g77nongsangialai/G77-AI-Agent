import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Info, X } from "lucide-react";
import { FloatingAiChatBox } from "@/components/features/ai-assistant";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { getErrorMessage } from "@/lib/format";
import { inboxService } from "@/services/cloud/inboxService";
import { snapshotService } from "@/services/cloud/snapshotService";
import { useAppStore } from "@/store/useAppStore";

interface AppShellProps {
  children: ReactNode;
  onLogout?: () => void;
}

export function AppShell({ children, onLogout }: AppShellProps) {
  const queryClient = useQueryClient();
  const setConnectionState = useAppStore((s) => s.setConnectionState);
  const markSynced = useAppStore((s) => s.markSynced);
  const quickCreateNotice = useAppStore((s) => s.quickCreateNotice);
  const clearQuickCreateNotice = useAppStore((s) => s.clearQuickCreateNotice);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Theo dõi trạng thái mạng Online / Offline của máy Windows
  useEffect(() => {
    const handleOnline = () => setConnectionState("online");
    const handleOffline = () => setConnectionState("offline");

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [setConnectionState]);

  const { data: pendingEntries = [] } = useQuery({
    queryKey: ["cloud-inbox", "pending"],
    queryFn: () => inboxService.listPendingEntries(),
  });

  const syncMutation = useMutation({
    mutationFn: async () => {
      setSyncError(null);
      setConnectionState("syncing");
      await inboxService.listPendingEntries();
      return snapshotService.pushSnapshotToCloud();
    },
    onSuccess: (result) => {
      setSyncError(null);
      markSynced(result.syncedAt);
      queryClient.invalidateQueries({ queryKey: ["cloud-inbox"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
    },
    onError: (err: unknown) => {
      setConnectionState(navigator.onLine ? "online" : "offline");
      setSyncError(
        getErrorMessage(
          err,
          "Đồng bộ Cloud thất bại. Vui lòng kiểm tra kết nối mạng và cấu hình Supabase."
        )
      );
    },
  });

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F8FAFC] text-slate-900">
      <Sidebar
        pendingInboxCount={pendingEntries.length}
        onLogout={onLogout}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          pendingInboxCount={pendingEntries.length}
          isSyncing={syncMutation.isPending}
          onSyncNow={() => syncMutation.mutate()}
        />

        {syncError && (
          <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-6 py-2.5 text-sm text-[#DC2626]">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{syncError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="rounded p-0.5 hover:bg-red-100"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {quickCreateNotice && (
          <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50/90 px-6 py-2.5 text-xs text-[#15803D]">
            <div className="flex items-center gap-2 font-medium">
              <Info className="h-4 w-4 shrink-0" />
              <span>{quickCreateNotice}</span>
            </div>
            <button
              type="button"
              onClick={clearQuickCreateNotice}
              className="rounded p-0.5 hover:bg-emerald-100"
              aria-label="Đóng thông báo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>

      <FloatingAiChatBox />
    </div>
  );
}
