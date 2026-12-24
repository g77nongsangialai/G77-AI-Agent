import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { DashboardPage } from "@/pages/DashboardPage";
import { FinancePage } from "@/pages/FinancePage";
import { InboxPage } from "@/pages/InboxPage";
import { InventoryPage } from "@/pages/InventoryPage";
import { LoginPage } from "@/pages/LoginPage";
import { MobileQuickEntryPage } from "@/pages/MobileQuickEntryPage";
import { ReadOnlyDashboardPage } from "@/pages/ReadOnlyDashboardPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { SalesPage } from "@/pages/SalesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { authService, type AdminSession } from "@/services/local";
import { useAppStore } from "@/store/useAppStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

type StandaloneMode = "desktop" | "mobile" | "readonly";

const IS_WEB_ONLY_DEPLOYMENT =
  (import.meta.env.VITE_WEB_ONLY as string | undefined)?.trim().toLowerCase() ===
  "true";

function detectInitialStandaloneMode(): StandaloneMode {
  if (typeof window === "undefined") {
    return IS_WEB_ONLY_DEPLOYMENT ? "readonly" : "desktop";
  }
  const path = window.location.pathname.toLowerCase();
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  if (path.startsWith("/mobile") || modeParam === "mobile") return "mobile";
  if (path.startsWith("/readonly") || modeParam === "readonly") {
    return "readonly";
  }
  return IS_WEB_ONLY_DEPLOYMENT ? "readonly" : "desktop";
}

function ActiveScreen({
  onOpenStandaloneMode,
}: {
  onOpenStandaloneMode: (mode: "mobile" | "readonly") => void;
}) {
  const activeRoute = useAppStore((s) => s.activeRoute);

  if (activeRoute === "dashboard") {
    return <DashboardPage />;
  }
  if (activeRoute === "inbox") {
    return <InboxPage onOpenStandaloneMode={onOpenStandaloneMode} />;
  }
  if (activeRoute === "finance") {
    return <FinancePage />;
  }
  if (activeRoute === "inventory") {
    return <InventoryPage />;
  }
  if (activeRoute === "sales") {
    return <SalesPage />;
  }
  if (activeRoute === "reports") {
    return <ReportsPage />;
  }
  return <SettingsPage onOpenStandaloneMode={onOpenStandaloneMode} />;
}

export default function App() {
  const [standaloneMode, setStandaloneMode] = useState<StandaloneMode>(
    detectInitialStandaloneMode
  );
  const [session, setSession] = useState<AdminSession | null>(() =>
    authService.getSession()
  );

  const openStandalone = (mode: "mobile" | "readonly") => {
    setStandaloneMode(mode);
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", `/?mode=${mode}`);
    }
  };

  const exitStandalone = () => {
    setStandaloneMode("desktop");
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", "/");
    }
  };

  const handleLogout = () => {
    authService.logout();
    setSession(null);
  };

  return (
    <QueryClientProvider client={queryClient}>
      {standaloneMode === "mobile" ? (
        <MobileQuickEntryPage
          onExitStandalone={IS_WEB_ONLY_DEPLOYMENT ? undefined : exitStandalone}
        />
      ) : standaloneMode === "readonly" ? (
        <ReadOnlyDashboardPage
          onExitStandalone={IS_WEB_ONLY_DEPLOYMENT ? undefined : exitStandalone}
        />
      ) : !session ? (
        <LoginPage onSuccess={setSession} />
      ) : (
        <AppShell onLogout={handleLogout}>
          <ActiveScreen onOpenStandaloneMode={openStandalone} />
        </AppShell>
      )}
    </QueryClientProvider>
  );
}
