import { useState } from "react";
import { Building2, History, Landmark, UserCheck, Wallet } from "lucide-react";
import {
  AccountsCategoriesTab,
  AdvancesTab,
  CashflowTab,
  CompanyCashflowTab,
  TransactionHistoryTab,
} from "@/components/features/finance";
import { cn } from "@/lib/utils";

type FinanceTabKey =
  | "cashflow"
  | "company-ledger"
  | "accounts"
  | "advances"
  | "history";

const TABS: Array<{
  key: FinanceTabKey;
  label: string;
  icon: typeof Wallet;
}> = [
  { key: "cashflow", label: "Thu chi", icon: Wallet },
  { key: "company-ledger", label: "Thu chi TK công ty", icon: Building2 },
  { key: "advances", label: "Ai đang thiếu tiền", icon: UserCheck },
  { key: "accounts", label: "Tài khoản & Danh mục", icon: Landmark },
  { key: "history", label: "Lịch sử & Nhật ký", icon: History },
];

export function FinancePage() {
  const [activeTab, setActiveTab] = useState<FinanceTabKey>("cashflow");

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Quản lý Tài chính
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Quản lý thu chi, tài khoản quỹ, nhân viên ứng tiền và lịch sử chỉnh sửa.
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

      {activeTab === "cashflow" && <CashflowTab />}
      {activeTab === "company-ledger" && <CompanyCashflowTab />}
      {activeTab === "accounts" && <AccountsCategoriesTab />}
      {activeTab === "advances" && <AdvancesTab />}
      {activeTab === "history" && <TransactionHistoryTab />}
    </div>
  );
}
