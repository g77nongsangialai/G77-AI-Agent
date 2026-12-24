import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatVND } from "@/lib/format";
import {
  financeService,
  type StaffAdvanceSummary,
} from "@/services/local/financeService";

export function AdvancesTab() {
  const queryClient = useQueryClient();
  const [settlingPerson, setSettlingPerson] =
    useState<StaffAdvanceSummary | null>(null);
  const [reimburseAmount, setReimburseAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const { data: summaries = [] } = useQuery({
    queryKey: ["finance", "advances"],
    queryFn: () => financeService.getStaffAdvanceSummaries(),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["finance", "accounts"],
    queryFn: () => financeService.listAccounts(),
  });

  const selectedAccountId = accountId || accounts[0]?.id || "";

  const reimburseMutation = useMutation({
    mutationFn: () => {
      if (!settlingPerson) throw new Error("Chưa chọn nhân viên.");
      return financeService.createTransaction({
        type: "reimbursement",
        account_id: selectedAccountId,
        category: "Nhân viên ứng trước / Hoàn ứng",
        amount: Number(reimburseAmount),
        related_person: settlingPerson.related_person,
        tx_date: new Date().toISOString().slice(0, 10),
        note: `Hoàn ứng quyết toán của ${settlingPerson.related_person}`,
      });
    },
    onSuccess: (tx) => {
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-overview"] });
      setFeedback({
        type: "success",
        message: `Đã ghi nhận phiếu hoàn ứng ${tx.tx_code} (${formatVND(tx.amount)}) cho ${tx.related_person}.`,
      });
      setSettlingPerson(null);
      setReimburseAmount("");
    },
    onError: (err: Error) => setFeedback({ type: "error", message: err.message }),
  });

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
              : "border-red-200 bg-red-50 text-[#DC2626]"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {settlingPerson && (
        <Card className="border-amber-300 bg-amber-50/40">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm text-[#B45309]">
              Tạo phiếu Hoàn ứng cho nhân viên: {settlingPerson.related_person}
            </CardTitle>
            <CardDescription className="tabular-nums">
              Số dư đang tạm ứng:{" "}
              <strong>{formatVND(settlingPerson.outstanding)}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Số tiền hoàn ứng (VNĐ)
              </label>
              <Input
                type="number"
                min="1000"
                value={reimburseAmount}
                onChange={(e) => setReimburseAmount(e.target.value)}
                className="w-44 bg-white tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">
                Tài khoản nhận hoàn ứng
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="flex h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => reimburseMutation.mutate()}
              disabled={reimburseMutation.isPending}
            >
              Xác nhận hoàn ứng
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSettlingPerson(null)}
            >
              Hủy
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#B45309]" />
            Theo dõi Ứng trước &amp; Hoàn ứng theo từng nhân viên (`related_person`)
          </CardTitle>
          <CardDescription>
            Tách biệt hoàn toàn Nhân viên ứng trước (`advance`) và Hoàn ứng (`reimbursement`) — không gộp chung vào chi phí kinh doanh.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Nhân viên</th>
                <th className="px-4 py-3 font-semibold text-right">Tổng tạm ứng</th>
                <th className="px-4 py-3 font-semibold text-right">Đã hoàn ứng</th>
                <th className="px-4 py-3 font-semibold text-right">Còn quyết toán</th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {summaries.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    Chưa phát sinh giao dịch tạm ứng / hoàn ứng nào.
                  </td>
                </tr>
              ) : (
                summaries.map((item) => (
                  <tr key={item.related_person} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {item.related_person}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {item.tx_count} phiếu • Gần nhất: {item.last_tx_date}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                      {formatVND(item.total_advanced)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-[#15803D] tabular-nums">
                      {formatVND(item.total_reimbursed)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {item.outstanding > 0 ? (
                        <Badge variant="pending">
                          {formatVND(item.outstanding)}
                        </Badge>
                      ) : (
                        <Badge variant="default">Đã tất toán</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.outstanding > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSettlingPerson(item);
                            setReimburseAmount(String(item.outstanding));
                          }}
                        >
                          Hoàn ứng
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
