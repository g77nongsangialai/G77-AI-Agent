import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bot,
  ChevronLeft,
  ChevronRight,
  Inbox,
  LayoutDashboard,
  LogOut,
  Package,
  ShoppingBag,
  Sprout,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";
import type { AppRouteKey } from "@/types/common";

export interface NavItemConfig {
  key: AppRouteKey;
  label: string;
  sublabel: string;
  icon: LucideIcon;
  showPendingBadge?: boolean;
}

export const SIDEBAR_NAV_ITEMS: NavItemConfig[] = [
  {
    key: "dashboard",
    label: "Tổng quan",
    sublabel: "Tình hình kinh doanh",
    icon: LayoutDashboard,
  },
  {
    key: "inbox",
    label: "Hộp thư từ xa",
    sublabel: "Chờ duyệt từ điện thoại",
    icon: Inbox,
    showPendingBadge: true,
  },
  {
    key: "finance",
    label: "Tài chính",
    sublabel: "Thu chi, Quỹ, Ứng tiền",
    icon: Wallet,
  },
  {
    key: "inventory",
    label: "Kho & Sản phẩm",
    sublabel: "Lô gạo, Túi PA/PE, Đóng gói",
    icon: Package,
  },
  {
    key: "sales",
    label: "Bán hàng",
    sublabel: "Đơn hàng & Khách hàng",
    icon: ShoppingBag,
  },
  {
    key: "reports",
    label: "Báo cáo & Lãi lỗ",
    sublabel: "Doanh thu, Dòng tiền, Lãi gộp",
    icon: BarChart3,
  },
  {
    key: "ai-settings",
    label: "Trợ lý AI & Cài đặt",
    sublabel: "Trợ lý thông minh & Đồng bộ",
    icon: Bot,
  },
];

interface SidebarProps {
  pendingInboxCount: number;
  onLogout?: () => void;
}

export function Sidebar({ pendingInboxCount, onLogout }: SidebarProps) {
  const activeRoute = useAppStore((s) => s.activeRoute);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);

  return (
    <aside
      className={cn(
        "flex h-screen shrink-0 flex-col border-r border-[#E2E8F0] bg-white transition-all duration-200",
        sidebarCollapsed ? "w-[72px]" : "w-[264px]"
      )}
    >
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#15803D] text-white shadow-sm">
            <Sprout className="h-5 w-5" />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-slate-900">
                G77 Business
              </div>
              <p className="truncate text-xs text-slate-500">
                Gạo Sát Dối
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Navigation List (7 items per ui-design-rules.md) */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {SIDEBAR_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeRoute === item.key;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveRoute(item.key)}
              title={sidebarCollapsed ? `${item.label} — ${item.sublabel}` : undefined}
              className={cn(
                "group relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors",
                isActive
                  ? "bg-[#15803D]/10 text-[#15803D]"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
              )}
            >
              <div className="relative flex shrink-0 items-center justify-center">
                <Icon
                  className={cn(
                    "h-[18px] w-[18px]",
                    isActive
                      ? "text-[#15803D]"
                      : "text-slate-500 group-hover:text-slate-800"
                  )}
                />
                {sidebarCollapsed &&
                  item.showPendingBadge &&
                  pendingInboxCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D97706] px-1 text-[10px] font-bold text-white tabular-nums">
                      {pendingInboxCount}
                    </span>
                  )}
              </div>

              {!sidebarCollapsed && (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-tight">
                      {item.label}
                    </div>
                    <div
                      className={cn(
                        "truncate text-[11px] leading-tight mt-0.5",
                        isActive ? "text-[#15803D]/80" : "text-slate-400"
                      )}
                    >
                      {item.sublabel}
                    </div>
                  </div>

                  {item.showPendingBadge && pendingInboxCount > 0 && (
                    <Badge
                      variant="pendingSolid"
                      title={`${pendingInboxCount} bản ghi nhập từ xa đang chờ Admin duyệt`}
                    >
                      {pendingInboxCount}
                    </Badge>
                  )}
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer SQLite Local-First status & Đăng xuất */}
      <div className="border-t border-[#E2E8F0] p-3 space-y-2">
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-50 text-xs font-bold text-[#15803D] tabular-nums"
              title="SQLite Local-First: Sổ gốc an toàn trên máy Admin"
            >
              DB
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="Đăng xuất Admin"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] text-slate-500 hover:bg-red-50 hover:text-[#DC2626]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Sổ lưu trên máy</span>
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                  An toàn
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500">
                Tự động lưu lịch sử mỗi lần chỉnh sửa.
              </p>
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-[#DC2626]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Khóa sổ / Đăng xuất</span>
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
