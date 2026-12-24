import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Inbox, Layers } from "lucide-react";
import { SIDEBAR_NAV_ITEMS } from "@/components/layout/Sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDateTimeVN, formatVND } from "@/lib/format";
import { inboxService } from "@/services/cloud/inboxService";
import { useAppStore } from "@/store/useAppStore";
import type { AppRouteKey } from "@/types/common";

const PHASE_MAP: Record<
  Exclude<AppRouteKey, "dashboard">,
  { phase: string; summary: string; bullets: string[] }
> = {
  inbox: {
    phase: "Phase 4 — Cloud Inbox & Mobile Quick Entry",
    summary:
      "Quét các bản ghi nhập nhanh từ xa trên Supabase (`pending_entries`). Dữ liệu chỉ được ghi vào SQLite gốc khi Admin bấm 'Duyệt & Ghi sổ'.",
    bullets: [
      "Service `src/services/cloud/inboxService.ts` đã sẵn sàng kết nối Supabase.",
      "Tự động lưu đệm tại bảng `pending_entries_cache` khi xem offline.",
      "Không bao giờ tự động sửa số dư khi chưa có xác nhận của Admin.",
    ],
  },
  finance: {
    phase: "Phase 1 — Desktop MVP (Tài chính)",
    summary:
      "Quản lý thu chi, tài khoản tiền mặt/ngân hàng, danh mục, nhân viên ứng trước/hoàn ứng và lịch sử bút toán điều chỉnh (`audit_log`).",
    bullets: [
      "Tách bạch: Doanh thu ≠ Thực thu, Chi phí ≠ Thực chi, Chuyển khoản nội bộ không tính vào thu/chi.",
      "Tuyệt đối không xóa giao dịch đã xác nhận — dùng bút toán điều chỉnh có lưu `audit_log`.",
    ],
  },
  inventory: {
    phase: "Phase 2 — Inventory & Packaging",
    summary:
      "Quản lý lô gạo xá (`RiceBatch`), túi hút chân không PA/PE 1kg/2kg/5kg (`PackagingInventory`), đóng gói & hao hụt (`PackagingLog`) và `ProductSKU`.",
    bullets: [
      "Đóng gói bắt buộc ghi `loss_weight_kg` (hao hụt thực tế khi sàng tấm/cám).",
      "Tự động trừ tồn gạo xá + túi PA/PE và cộng tồn kho túi thành phẩm.",
    ],
  },
  sales: {
    phase: "Phase 2 — Sales & Receivables",
    summary:
      "Quản lý khách lẻ/đại lý sỉ (`Customer`), đơn bán hàng (`Order`), trạng thái giao hàng, thanh toán một phần và theo dõi công nợ phải thu.",
    bullets: [
      "Đơn hàng xác nhận tự động trừ tồn kho thành phẩm `ProductSKU`.",
      "Theo dõi sát công nợ đại lý sỉ (`paid` | `partial` | `pending`).",
    ],
  },
  reports: {
    phase: "Phase 3 & Phase 5 — Analytics & Read-Only Snapshot",
    summary:
      "Báo cáo lãi lỗ, dòng tiền, giá vốn thực tế theo lô gạo và đẩy `dashboard_snapshots` lên Supabase cho Web Dashboard chỉ đọc.",
    bullets: [
      "Service `src/services/cloud/snapshotService.ts` đã được khởi tạo sẵn.",
      "Hỗ trợ xuất báo cáo Excel/PDF ở Phase 3.",
    ],
  },
  "ai-settings": {
    phase: "Phase 4–6 — Cloud Sync, Backup & G77 AI Assistant",
    summary:
      "Cấu hình Supabase URL/Anon Key, sao lưu file SQLite `g77_business.db` và trợ lý AI phân tích câu lệnh tự nhiên thành bản nháp JSON chờ duyệt.",
    bullets: [
      "Không hardcode API Key hay Service Key trong mã nguồn.",
      "G77 AI chỉ đề xuất bản nháp (VD: 'Mua bao bì 34k Bảo ứng trước'), không tự ý ghi sổ.",
    ],
  },
};

export function ModulePlaceholderPage({
  routeKey,
}: {
  routeKey: Exclude<AppRouteKey, "dashboard">;
}) {
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);
  const navMeta = SIDEBAR_NAV_ITEMS.find((i) => i.key === routeKey);
  const roadmapInfo = PHASE_MAP[routeKey];

  const { data: pendingEntries = [] } = useQuery({
    queryKey: ["cloud-inbox", "pending"],
    queryFn: () => inboxService.listPendingEntries(),
    enabled: routeKey === "inbox",
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="harvest">{roadmapInfo.phase}</Badge>
            <Badge variant="outline">Khung Phase 0 đã sẵn sàng</Badge>
          </div>
          <CardTitle className="pt-2 text-lg">
            {navMeta?.label ?? routeKey}
          </CardTitle>
          <CardDescription className="text-xs leading-relaxed">
            {roadmapInfo.summary}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Layers className="h-4 w-4 text-[#15803D]" />
              <span>Ràng buộc kiến trúc & nghiệp vụ đã thiết lập trong Schema 001:</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600">
              {roadmapInfo.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveRoute("dashboard")}
          >
            <span>Quay về Tổng quan (Xem dữ liệu Seed)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </CardContent>
      </Card>

      {/* Nếu đang mở tab Hộp thư từ xa, hiển thị danh sách pending_entries từ inboxService */}
      {routeKey === "inbox" && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E2E8F0] pb-3.5">
            <div className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-[#D97706]" />
              <div>
                <CardTitle>
                  Bản ghi chờ duyệt trong `pending_entries` (Preview Seed)
                </CardTitle>
                <CardDescription className="mt-0.5">
                  Đọc qua `inboxService.listPendingEntries()` — Nút &quot;Duyệt &amp; Ghi sổ&quot; sẽ triển khai ở Phase 4
                </CardDescription>
              </div>
            </div>
            <Badge variant="pendingSolid">{pendingEntries.length} pending</Badge>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-[#E2E8F0]">
              {pendingEntries.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="pending">{item.entry_type}</Badge>
                      <span className="font-semibold text-slate-900">
                        {item.payload.title}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-500">
                      {item.payload.note}
                      {item.payload.related_person
                        ? ` • Người ứng: ${item.payload.related_person}`
                        : ""}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {typeof item.payload.amount === "number" && (
                      <div className="text-sm font-bold text-slate-900">
                        {formatVND(item.payload.amount)}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400">
                      {formatDateTimeVN(item.remote_created_at)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
