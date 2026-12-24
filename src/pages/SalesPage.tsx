import { useState } from "react";
import { ShoppingBag, Users } from "lucide-react";
import { CustomersTab } from "@/components/features/orders/CustomersTab";
import { OrdersTab } from "@/components/features/orders/OrdersTab";
import { cn } from "@/lib/utils";

type SalesTabKey = "orders" | "customers";

const TABS: Array<{
  key: SalesTabKey;
  label: string;
  icon: typeof ShoppingBag;
}> = [
  { key: "orders", label: "Đơn hàng", icon: ShoppingBag },
  { key: "customers", label: "Khách hàng", icon: Users },
];

export function SalesPage() {
  const [activeTab, setActiveTab] = useState<SalesTabKey>("orders");

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Bán hàng &amp; Công nợ
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Quản lý đơn hàng, thu tiền công nợ và danh bạ khách lẻ, đại lý sỉ.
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
            </button>
          );
        })}
      </div>

      {activeTab === "orders" && <OrdersTab />}
      {activeTab === "customers" && <CustomersTab />}
    </div>
  );
}
