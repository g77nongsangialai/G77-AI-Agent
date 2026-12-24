import { create } from "zustand";
import type { AppRouteKey } from "@/types/common";
import type { ConnectionState } from "@/types/cloud";
import { isSupabaseConfigured } from "@/services/cloud/supabaseClient";

interface AppStoreState {
  activeRoute: AppRouteKey;
  sidebarCollapsed: boolean;
  quickSearch: string;
  connectionState: ConnectionState;
  lastSyncedAt: string | null;
  cloudConfigured: boolean;
  quickCreateNotice: string | null;

  setActiveRoute: (route: AppRouteKey) => void;
  toggleSidebar: () => void;
  setQuickSearch: (query: string) => void;
  setConnectionState: (state: ConnectionState) => void;
  markSynced: (isoTime: string) => void;
  refreshCloudConfigState: () => void;
  triggerQuickCreateNotice: () => void;
  clearQuickCreateNotice: () => void;
}

function getInitialConnectionState(): ConnectionState {
  if (typeof navigator === "undefined") return "offline";
  return navigator.onLine ? "online" : "offline";
}

export const useAppStore = create<AppStoreState>((set) => ({
  activeRoute: "dashboard",
  sidebarCollapsed: false,
  quickSearch: "",
  connectionState: getInitialConnectionState(),
  lastSyncedAt: null,
  cloudConfigured: isSupabaseConfigured(),
  quickCreateNotice: null,

  setActiveRoute: (activeRoute) => set({ activeRoute }),
  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setQuickSearch: (quickSearch) => set({ quickSearch }),
  setConnectionState: (connectionState) => set({ connectionState }),
  markSynced: (isoTime) =>
    set({
      lastSyncedAt: isoTime,
      connectionState:
        typeof navigator !== "undefined" && !navigator.onLine
          ? "offline"
          : "online",
    }),
  refreshCloudConfigState: () =>
    set({ cloudConfigured: isSupabaseConfigured() }),
  triggerQuickCreateNotice: () =>
    set({
      quickCreateNotice:
        "Khung Phase 0 đã sẵn sàng — Form '+ Tạo đơn / Giao dịch' sẽ được mở khóa ở Phase 1 (Tài chính) & Phase 2 (Bán hàng).",
    }),
  clearQuickCreateNotice: () => set({ quickCreateNotice: null }),
}));
