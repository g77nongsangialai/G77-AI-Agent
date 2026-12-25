import { todayLocalYmd } from "@/lib/format";
import { analyticsService, resolveDateRange } from "@/services/local/analyticsService";
import { dashboardService } from "@/services/local/dashboardService";
import { financeService } from "@/services/local/financeService";
import type { DashboardSnapshot, SnapshotTransactionItem } from "@/types/cloud";
import { getAdminSyncPin, getSupabaseClient } from "./supabaseClient";

const LOCAL_SNAPSHOT_CACHE_KEY = "g77_latest_dashboard_snapshot";

/**
 * Read-Only Web Dashboard Snapshot Service (`dashboard_snapshots` trên Supabase).
 * - Desktop Admin gọi RPC SECURITY DEFINER `push_latest_dashboard_snapshot` kèm Admin Sync PIN
 *   để upsert bản `latest_summary` mà KHÔNG cần mở quyền ghi trực tiếp cho `anon`.
 * - Web Dashboard (/readonly) chỉ gọi `fetchLatestSnapshot()` (SELECT duy nhất).
 */
export const snapshotService = {
  async buildCurrentSnapshot(): Promise<DashboardSnapshot> {
    const now = new Date();
    const isoDate = todayLocalYmd(now);
    const ninetyDaysAgo = new Date(now);
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    const fromDate90d = todayLocalYmd(ninetyDaysAgo);

    const [overview, analytics, transactions, accounts] = await Promise.all([
      dashboardService.getOverviewSummary(),
      analyticsService.getReport(resolveDateRange("month")),
      financeService.listTransactions({ fromDate: fromDate90d }),
      financeService.listAccounts(),
    ]);

    const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));
    const recentTransactions: SnapshotTransactionItem[] = transactions
      .slice(0, 300)
      .map((tx) => ({
        id: tx.id,
        tx_code: tx.tx_code,
        type: tx.type,
        amount: tx.amount,
        category: tx.category,
        account_name: accountNameById.get(tx.account_id) ?? "Tài khoản",
        related_person: tx.related_person ?? null,
        tx_date: tx.tx_date,
        note: tx.note ?? null,
      }));

    return {
      id:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `snap-${Date.now()}`,
      snapshot_date: isoDate,
      period_label: analytics.range.label,
      recognized_revenue: analytics.kpis.recognizedRevenue,
      cash_collected: analytics.kpis.cashCollected,
      cash_disbursed: analytics.kpis.cashDisbursed,
      total_receivables: overview.totalReceivables,
      raw_rice_remaining_kg: overview.rawRiceRemainingKg,
      finished_bags_count: overview.finishedBagsCount,
      low_stock_alerts:
        overview.lowStockPackaging.length + overview.lowStockSkus.length,
      payload_json: {
        totalAccountBalance: overview.totalAccountBalance,
        grossProfit: analytics.kpis.grossProfit,
        grossMarginPercent: analytics.kpis.grossMarginPercent,
        cogs: analytics.kpis.cogs,
        netCashFlow: analytics.kpis.netCashFlow,
        totalLossWeightKg: overview.totalLossWeightKg,
        timeSeries: analytics.timeSeries,
        weightGroupShares: analytics.weightGroupShares,
        skuPerformance: analytics.skuPerformance.slice(0, 6),
        recentTransactions,
      },
      created_at: now.toISOString(),
      created_by: "desktop_admin",
    };
  },

  async pushSnapshotToCloud(): Promise<{
    pushed: boolean;
    mode: "supabase" | "local-only";
    syncedAt: string;
    snapshot: DashboardSnapshot;
  }> {
    const snapshot = await this.buildCurrentSnapshot();

    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        LOCAL_SNAPSHOT_CACHE_KEY,
        JSON.stringify(snapshot)
      );
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        pushed: false,
        mode: "local-only",
        syncedAt: snapshot.created_at,
        snapshot,
      };
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error(
        "Thiết bị đang ngoại tuyến (Offline). Dữ liệu vẫn an toàn trên máy, hãy bấm Đồng bộ ngay khi có mạng."
      );
    }

    const adminPin = getAdminSyncPin();
    if (!adminPin) {
      throw new Error(
        "Chưa nhập Mã bí mật đồng bộ Admin (Sync PIN). Hãy vào Trợ lý AI & Cài đặt → Cloud Sync để nhập mã PIN."
      );
    }

    const { error } = await supabase.rpc("push_latest_dashboard_snapshot", {
      p_admin_pin: adminPin,
      p_snapshot: {
        id: snapshot.id,
        snapshot_date: snapshot.snapshot_date,
        period_label: snapshot.period_label,
        recognized_revenue: snapshot.recognized_revenue,
        cash_collected: snapshot.cash_collected,
        cash_disbursed: snapshot.cash_disbursed,
        total_receivables: snapshot.total_receivables,
        raw_rice_remaining_kg: snapshot.raw_rice_remaining_kg,
        finished_bags_count: snapshot.finished_bags_count,
        low_stock_alerts: snapshot.low_stock_alerts,
        payload_json: snapshot.payload_json,
        created_by: snapshot.created_by,
      },
    });

    if (error) {
      throw new Error(`Đẩy Snapshot lên Cloud thất bại: ${error.message}`);
    }

    return {
      pushed: true,
      mode: "supabase",
      syncedAt: snapshot.created_at,
      snapshot,
    };
  },

  /**
   * Dùng cho Web Dashboard Read-Only: chỉ thực hiện SELECT từ `dashboard_snapshots`.
   */
  async fetchLatestSnapshot(): Promise<{
    snapshot: DashboardSnapshot;
    source: "supabase" | "local-cache" | "live-preview";
  }> {
    const supabase = getSupabaseClient();
    if (supabase && (typeof navigator === "undefined" || navigator.onLine)) {
      // Khớp đúng cấu trúc 4 cột: id, snapshot_key, data (jsonb), updated_at
      const { data: row, error } = await supabase
        .from("dashboard_snapshots")
        .select("id, snapshot_key, data, updated_at")
        .eq("snapshot_key", "latest_summary")
        .maybeSingle();

      if (!error && row && row.data && typeof row.data === "object") {
        const snap = row.data as Record<string, unknown>;
        return {
          snapshot: {
            id: String(snap.id ?? row.id),
            snapshot_date: String(
              snap.snapshot_date ?? String(row.updated_at ?? "").slice(0, 10)
            ),
            period_label: String(snap.period_label ?? "Hiện tại"),
            recognized_revenue: Number(snap.recognized_revenue ?? 0),
            cash_collected: Number(snap.cash_collected ?? 0),
            cash_disbursed: Number(snap.cash_disbursed ?? 0),
            total_receivables: Number(snap.total_receivables ?? 0),
            raw_rice_remaining_kg: Number(snap.raw_rice_remaining_kg ?? 0),
            finished_bags_count: Number(snap.finished_bags_count ?? 0),
            low_stock_alerts: Number(snap.low_stock_alerts ?? 0),
            payload_json: (snap.payload_json ?? {}) as Record<string, unknown>,
            created_at: String(row.updated_at ?? snap.created_at ?? new Date().toISOString()),
            created_by: String(snap.created_by ?? "desktop_admin"),
          },
          source: "supabase",
        };
      }
    }

    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(LOCAL_SNAPSHOT_CACHE_KEY);
      if (raw) {
        try {
          return {
            snapshot: JSON.parse(raw) as DashboardSnapshot,
            source: "local-cache",
          };
        } catch {
          // Bỏ qua cache lỗi
        }
      }
    }

    const live = await this.buildCurrentSnapshot();
    return { snapshot: live, source: "live-preview" };
  },
};
