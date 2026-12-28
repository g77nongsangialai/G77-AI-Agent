import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, PlusCircle, Users } from "lucide-react";
import { CreateOrderTab } from "@/components/features/orders/CreateOrderTab";
import { CustomersTab } from "@/components/features/orders/CustomersTab";
import { OrderListTab } from "@/components/features/orders/OrderListTab";
import { cn } from "@/lib/utils";
import { orderService } from "@/services/local";

type SalesTabKey = "create-order" | "orders-list" | "customers";

export function SalesPage() {
  const [activeTab, setActiveTab] = useState<SalesTabKey>("create-order");

  const { data: orders = [] } = useQuery({
    queryKey: ["sales", "orders"],
    queryFn: () => orderService.listOrders(),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ["sales", "customers"],
    queryFn: () => orderService.listCustomers(),
  });

  const unpaidOrderCount = orders.filter((o) => o.debt_amount > 0).length;

  const TABS: Array<{
    key: SalesTabKey;
    label: string;
    icon: typeof PlusCircle;
    badge?: string;
    badgeTone?: "danger" | "neutral";
  }> = [
    { key: "create-order", label: "Tạo đơn bán hàng", icon: PlusCircle },
    {
      key: "orders-list",
      label: "Danh sách đơn hàng",
      icon: ClipboardList,
      badge:
        unpaidOrderCount > 0
          ? `${unpaidOrderCount} chờ thu`
          : String(orders.length),
      badgeTone: unpaidOrderCount > 0 ? "danger" : "neutral",
    },
    {
      key: "customers",
      label: "Danh sách khách hàng",
      icon: Users,
      badge: String(customers.length),
      badgeTone: "neutral",
    },
  ];

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Bán hàng &amp; Công nợ
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Tạo đơn bán hàng (gộp tạo mã khách hàng mới), xác nhận thu tiền đơn hàng và quản lý danh sách khách hàng.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#E2E8F0] bg-white p-1.5 shadow-sm">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors",
                isActive
                  ? "bg-[#15803D] text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                    isActive
                      ? "bg-white/20 text-white"
                      : tab.badgeTone === "danger"
                        ? "bg-red-100 text-[#DC2626]"
                        : "bg-slate-100 text-slate-600"
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === "create-order" && (
        <CreateOrderTab onNavigateTab={(next) => setActiveTab(next)} />
      )}
      {activeTab === "orders-list" && <OrderListTab />}
      {activeTab === "customers" && <CustomersTab />}
    </div>
  );
}
