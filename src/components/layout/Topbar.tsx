import { useEffect, useRef } from "react";
import { Inbox, Plus, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTimeVN } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

interface TopbarProps {
  pendingInboxCount: number;
  isSyncing: boolean;
  onSyncNow: () => void;
}

export function Topbar({
  pendingInboxCount,
  isSyncing,
  onSyncNow,
}: TopbarProps) {
  const quickSearch = useAppStore((s) => s.quickSearch);
  const setQuickSearch = useAppStore((s) => s.setQuickSearch);
  const connectionState = useAppStore((s) => s.connectionState);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const cloudConfigured = useAppStore((s) => s.cloudConfigured);
  const activeRoute = useAppStore((s) => s.activeRoute);
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const isOnline = connectionState === "online" || connectionState === "syncing";

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-6">
      {/* Thanh tìm kiếm nhanh */}
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          ref={searchRef}
          value={quickSearch}
          onChange={(e) => {
            setQuickSearch(e.target.value);
            if (activeRoute !== "dashboard" && e.target.value.trim()) {
              setActiveRoute("dashboard");
            }
          }}
          placeholder="Tìm nhanh mã đơn, phiếu thu/chi trên Tổng quan..."
          className="pl-9 pr-14 bg-[#F8FAFC] focus:bg-white"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
          Ctrl+K
        </kbd>
      </div>

      {/* Cụm trạng thái đồng bộ, Hộp thư từ xa & thao tác nhanh */}
      <div className="flex items-center gap-2.5">
        {/* Lối tắt Hộp thư từ xa kèm badge đếm pending */}
        <button
          type="button"
          onClick={() => setActiveRoute("inbox")}
          className="hidden sm:inline-flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-amber-50/60 hover:border-amber-200"
          title="Mở Hộp thư từ xa"
        >
          <Inbox className="h-3.5 w-3.5 text-[#D97706]" />
          <span>Hộp thư từ xa</span>
          <span
            className={cn(
              "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
              pendingInboxCount > 0
                ? "bg-[#D97706] text-white"
                : "bg-slate-200 text-slate-600"
            )}
          >
            {pendingInboxCount}
          </span>
        </button>

        {/* Trạng thái Online / Offline & lần sync cuối */}
        <div className="hidden lg:flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5">
          <span className="relative flex h-2.5 w-2.5">
            {isOnline && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            )}
            <span
              className={cn(
                "relative inline-flex h-2.5 w-2.5 rounded-full",
                isOnline ? "bg-[#15803D]" : "bg-slate-400"
              )}
            />
          </span>
          <div className="text-xs leading-tight">
            <div className="font-semibold text-slate-700">
              {isOnline ? "Trực tuyến" : "Ngoại tuyến"}
              <span className="ml-1 font-normal text-slate-400">
                ({cloudConfigured ? "Đã nối đám mây" : "Chạy trên máy"})
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Đồng bộ: {formatDateTimeVN(lastSyncedAt)}
            </div>
          </div>
        </div>

        {/* Nút Đồng bộ ngay */}
        <Button
          type="button"
          variant="outline"
          onClick={onSyncNow}
          disabled={isSyncing}
          title="Quét Hộp thư từ xa & cập nhật số liệu Web chỉ đọc"
        >
          <RefreshCw
            className={cn("h-4 w-4 text-slate-600", isSyncing && "animate-spin")}
          />
          <span>{isSyncing ? "Đang đồng bộ..." : "Đồng bộ ngay"}</span>
        </Button>

        {/* Nút Tạo đơn mới */}
        <Button type="button" onClick={() => setActiveRoute("sales")}>
          <Plus className="h-4 w-4" />
          <span>Tạo đơn mới</span>
        </Button>
      </div>
    </header>
  );
}
