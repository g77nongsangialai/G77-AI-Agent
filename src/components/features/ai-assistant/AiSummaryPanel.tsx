import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  MessageSquare,
  Send,
  Sparkles,
} from "lucide-react";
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
import { formatKg, formatVND, getErrorMessage } from "@/lib/format";
import {
  aiService,
  type AiSummaryReport,
} from "@/services/cloud/aiService";

export function AiSummaryPanel() {
  const [period, setPeriod] = useState<"week" | "month">("month");
  const [summary, setSummary] = useState<AiSummaryReport | null>(null);
  const [question, setQuestion] = useState("");
  const [qaHistory, setQaHistory] = useState<
    Array<{ question: string; answer: string; source: string }>
  >([]);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const summaryMutation = useMutation({
    mutationFn: (targetPeriod: "week" | "month") =>
      aiService.generateBusinessSummary(targetPeriod),
    onSuccess: (result) => {
      setErrorNotice(null);
      setSummary(result);
    },
    onError: (err: unknown) => {
      setErrorNotice(getErrorMessage(err));
    },
  });

  const qaMutation = useMutation({
    mutationFn: (q: string) => {
      const turns = [
        ...qaHistory
          .slice()
          .reverse()
          .flatMap((h) => [
            { role: "user" as const, content: h.question },
            { role: "assistant" as const, content: h.answer },
          ]),
        { role: "user" as const, content: q },
      ];
      return aiService.chatWithAssistant(turns, period);
    },
    onSuccess: (res, asked) => {
      setErrorNotice(null);
      setQaHistory((prev) => [
        {
          question: asked,
          answer: res.warning ? `${res.answer}\n\n(${res.warning})` : res.answer,
          source: res.source,
        },
        ...prev,
      ]);
      setQuestion("");
    },
    onError: (err: unknown) => {
      setErrorNotice(getErrorMessage(err));
    },
  });

  const handleAsk = (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setErrorNotice(null);
    qaMutation.mutate(question);
  };

  return (
    <div className="space-y-5">
      {errorNotice && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorNotice}</span>
        </div>
      )}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#B45309]" />
                Smart Summary &amp; Cảnh báo tồn kho thông minh
              </CardTitle>
              <CardDescription className="mt-1">
                Tổng hợp Doanh thu, Lãi ròng ước tính, Tỷ lệ hao hụt đóng gói, SKU bán chạy và cảnh báo gạo/túi PA/PE sắp hết.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={period === "week" ? "default" : "outline"}
                onClick={() => {
                  setPeriod("week");
                  summaryMutation.mutate("week");
                }}
                disabled={summaryMutation.isPending}
              >
                Tóm tắt Tuần này
              </Button>
              <Button
                type="button"
                size="sm"
                variant={period === "month" ? "default" : "outline"}
                onClick={() => {
                  setPeriod("month");
                  summaryMutation.mutate("month");
                }}
                disabled={summaryMutation.isPending}
              >
                Tóm tắt Tháng này
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-4">
          {!summary ? (
            <div className="rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              Bấm <strong>&quot;Tóm tắt Tuần này&quot;</strong> hoặc{" "}
              <strong>&quot;Tóm tắt Tháng này&quot;</strong> để G77 AI tổng hợp tình hình kinh doanh và quét cảnh báo tồn kho.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  {summary.headline}
                </h4>
                <Badge variant="secondary">Nguồn: {summary.generatedBy}</Badge>
              </div>

              {summary.warning && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]">
                  {summary.warning}
                </div>
              )}

              {/* 4 chỉ số nổi bật */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-slate-500">Doanh thu ghi nhận</div>
                  <div className="mt-1 text-base font-bold text-[#15803D] tabular-nums">
                    {formatVND(summary.metrics.recognizedRevenue)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-slate-500">Lãi ròng ước tính</div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {formatVND(summary.metrics.estimatedNetProfit)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-slate-500">Hao hụt đóng gói</div>
                  <div className="mt-1 text-base font-bold text-[#B45309] tabular-nums">
                    {formatKg(summary.metrics.lossWeightKg)} ({summary.metrics.lossRatePercent}%)
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-slate-500">SKU bán chạy nhất</div>
                  <div className="mt-1 truncate text-xs font-bold text-slate-900">
                    {summary.metrics.topSkuLabel}
                  </div>
                </div>
              </div>

              {/* Nội dung tóm tắt */}
              <ul className="space-y-2 rounded-lg border border-[#E2E8F0] bg-white p-4 text-xs text-slate-700">
                {summary.bulletPoints.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>

              {/* Cảnh báo tồn kho gạo / túi PA/PE sắp hết */}
              {summary.lowStockAlerts.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#DC2626]">
                    <AlertTriangle className="h-4 w-4" />
                    <span>
                      Cảnh báo tồn kho gạo / túi PA/PE cần nhập bổ sung (
                      {summary.lowStockAlerts.length})
                    </span>
                  </div>
                  <ul className="space-y-1 pl-6 text-xs text-red-900 list-disc">
                    {summary.lowStockAlerts.map((alert, idx) => (
                      <li key={idx}>{alert}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Q&A nhanh với dữ liệu kinh doanh */}
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-3.5">
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#15803D]" />
            Hỏi đáp nhanh (Q&amp;A) về số liệu G77
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4 space-y-3">
          <form onSubmit={handleAsk} className="flex gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder='VD: "Túi PA/PE nào sắp hết?" hoặc "Tỷ lệ hao hụt đóng gói tháng này là bao nhiêu?"'
            />
            <Button type="submit" size="sm" disabled={qaMutation.isPending}>
              <Send className="h-3.5 w-3.5" />
              <span>Hỏi AI</span>
            </Button>
          </form>

          {qaHistory.length > 0 && (
            <div className="space-y-2.5">
              {qaHistory.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Hỏi: {item.question}
                    </span>
                    <Badge variant="outline">{item.source}</Badge>
                  </div>
                  <p className="whitespace-pre-line text-slate-700 leading-relaxed">
                    {item.answer}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
