import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Power } from "lucide-react";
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
import {
  getAiConfig,
  saveAiConfig,
  type AiProvider,
} from "@/services/cloud/aiService";

export function AiSettingsPanel() {
  const initial = getAiConfig();
  const [provider, setProvider] = useState<AiProvider>(initial.provider);
  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [model, setModel] = useState(initial.model);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleProviderChange = (next: AiProvider) => {
    setProvider(next);
    setModel(next === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash");
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    saveAiConfig({ provider, apiKey, model, enabled });
    setSavedMsg(
      enabled
        ? `Đã lưu cài đặt G77 AI (${provider.toUpperCase()} — ${model}). Key chỉ lưu cục bộ trên máy này.`
        : "Đã tạm tắt tính năng G77 AI."
    );
  };

  return (
    <Card>
      <CardHeader className="border-b border-[#E2E8F0] pb-4">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#15803D]" />
            Cài đặt G77 AI Assistant (Gemini / OpenAI)
          </CardTitle>
          <Badge variant={enabled ? "default" : "secondary"}>
            {enabled ? "AI đang BẬT" : "AI đang TẮT"}
          </Badge>
        </div>
        <CardDescription>
          API Key chỉ lưu trên máy Admin (localStorage), không bao giờ hardcode trong mã nguồn. Khi chưa nhập Key hoặc mất mạng, hệ thống tự fallback sang bộ phân tích cục bộ an toàn.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-5">
        <form onSubmit={handleSave} className="space-y-4">
          {/* Công tắc Bật / Tắt AI */}
          <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Power
                className={`h-4 w-4 ${enabled ? "text-[#15803D]" : "text-slate-400"}`}
              />
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Kích hoạt tính năng G77 AI Assistant
                </div>
                <div className="text-[11px] text-slate-500">
                  Cho phép phân tích câu tự nhiên thành bản nháp &amp; tóm tắt báo cáo.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                enabled ? "bg-[#15803D]" : "bg-slate-300"
              }`}
              aria-pressed={enabled}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  enabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">
                Nhà cung cấp AI
              </label>
              <select
                value={provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as AiProvider)
                }
                className="flex h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-slate-900"
              >
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI API</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">
                Model sử dụng
              </label>
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-2.5-flash hoặc gpt-4o-mini"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">
              API Key ({provider === "gemini" ? "Gemini API Key" : "OpenAI Secret Key"})
            </label>
            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                provider === "gemini" ? "AIzaSy..." : "sk-proj-..."
              }
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm">
              Lưu cài đặt AI
            </Button>
          </div>

          {savedMsg && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{savedMsg}</span>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
