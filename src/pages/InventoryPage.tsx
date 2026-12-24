import { useState } from "react";
import { Layers, Package, PackageCheck, Wheat } from "lucide-react";
import { PackagingInventoryTab } from "@/components/features/inventory/PackagingInventoryTab";
import { ProductSkuTab } from "@/components/features/inventory/ProductSkuTab";
import { RiceBatchTab } from "@/components/features/inventory/RiceBatchTab";
import { PackagingLogTab } from "@/components/features/packaging/PackagingLogTab";
import { cn } from "@/lib/utils";

type InventoryTabKey = "batches" | "packaging-materials" | "packing-logs" | "skus";

const TABS: Array<{
  key: InventoryTabKey;
  label: string;
  icon: typeof Wheat;
}> = [
  { key: "batches", label: "Lô gạo", icon: Wheat },
  { key: "packaging-materials", label: "Vật tư PA/PE", icon: Package },
  { key: "packing-logs", label: "Đóng gói & Hao hụt", icon: Layers },
  { key: "skus", label: "Thành phẩm", icon: PackageCheck },
];

export function InventoryPage() {
  const [activeTab, setActiveTab] = useState<InventoryTabKey>("batches");

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Kho &amp; Sản phẩm
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Quản lý lô gạo xá, túi hút chân không PA/PE, đóng gói hao hụt và thành phẩm sẵn bán.
        </p>
      </div>

      {/* Thanh Tab ngang */}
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

      {activeTab === "batches" && <RiceBatchTab />}
      {activeTab === "packaging-materials" && <PackagingInventoryTab />}
      {activeTab === "packing-logs" && <PackagingLogTab />}
      {activeTab === "skus" && <ProductSkuTab />}
    </div>
  );
}
