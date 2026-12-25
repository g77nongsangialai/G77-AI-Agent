import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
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
import { getErrorMessage } from "@/lib/format";
import {
  updaterService,
  type UpdateCheckResult,
  type UpdateProgress,
} from "@/services/local";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatReleaseDate(raw?: string): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function AppUpdaterPanel() {
  const [currentVersion, setCurrentVersion] = useState<string>("0.1.0");
  const [isDesktop, setIsDesktop] = useState<boolean>(false);
  const [checking, setChecking] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);
  const [checkResult, setCheckResult] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIsDesktop(updaterService.isDesktopSupported());
    updaterService
      .getCurrentVersion()
      .then((ver) => {
        if (active) setCurrentVersion(ver);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCheckUpdate = async () => {
    setChecking(true);
    setInstallError(null);
    setProgress(null);
    try {
      const result = await updaterService.checkForUpdate();
      setCheckResult(result);
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    setInstalling(true);
    setInstallError(null);
    try {
      await updaterService.downloadAndInstall((nextProgress) => {
        setProgress(nextProgress);
      });
    } catch (err) {
      setInstallError(
        getErrorMessage(err, "Không thể cài đặt bản cập nhật. Vui lòng thử lại.")
      );
      setInstalling(false);
    }
  };

  const formattedDate = formatReleaseDate(checkResult?.releaseDate);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="border-b border-[#E2E8F0] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <RefreshCw className="h-4 w-4 text-[#15803D]" />
                <span>Cập nhật ứng dụng</span>
              </CardTitle>
              <CardDescription className="mt-1">
                Tự động tải phiên bản mới và giữ nguyên toàn bộ dữ liệu sổ gốc trên máy.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="tabular-nums">
                Phiên bản v{currentVersion}
              </Badge>
              <Badge variant={isDesktop ? "default" : "outline"}>
                {isDesktop ? "Ứng dụng Windows" : "Trình duyệt Web"}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-slate-50/70 p-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Kiểm tra phiên bản mới
              </p>
              <p className="text-xs text-slate-500">
                Khuyến nghị bấm <strong>Sao lưu dữ liệu</strong> ở trang Báo cáo trước khi nâng cấp bản lớn.
              </p>
            </div>
            <Button
              type="button"
              onClick={handleCheckUpdate}
              disabled={checking || installing}
              className="gap-2"
            >
              <RefreshCw
                className={`h-4 w-4 ${checking ? "animate-spin" : ""}`}
              />
              <span>{checking ? "Đang kiểm tra..." : "Kiểm tra cập nhật"}</span>
            </Button>
          </div>

          {/* Có phiên bản mới */}
          {checkResult?.status === "available" && (
            <div className="space-y-4 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#15803D]">
                    <Sparkles className="h-4 w-4" />
                    <span className="tabular-nums">
                      Phiên bản mới v{checkResult.availableVersion} đã sẵn sàng
                    </span>
                  </div>
                  {formattedDate && (
                    <p className="text-xs text-slate-600 tabular-nums">
                      Ngày phát hành: {formattedDate}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  onClick={handleInstallUpdate}
                  disabled={installing}
                  className="gap-2 bg-[#15803D] hover:bg-[#166534]"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {installing ? "Đang cập nhật..." : "Tải & Cập nhật ngay"}
                  </span>
                </Button>
              </div>

              {checkResult.releaseNotes && (
                <div className="rounded-md border border-emerald-200/80 bg-white p-3 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                  {checkResult.releaseNotes}
                </div>
              )}

              {progress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 tabular-nums">
                    <span>
                      {progress.phase === "downloading" &&
                        "Đang tải gói cập nhật..."}
                      {progress.phase === "installing" &&
                        "Đang xác thực và cài đặt..."}
                      {progress.phase === "relaunching" &&
                        "Đang khởi động lại ứng dụng..."}
                    </span>
                    <span>
                      {progress.percent !== null
                        ? `${progress.percent}%`
                        : formatBytes(progress.downloadedBytes)}
                      {progress.totalBytes
                        ? ` (${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)})`
                        : ""}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full rounded-full bg-[#15803D] transition-all duration-200"
                      style={{
                        width: `${progress.percent ?? 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Đã là bản mới nhất */}
          {checkResult?.status === "up-to-date" && (
            <div className="flex items-center gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{checkResult.message}</span>
            </div>
          )}

          {/* Chạy trên web / chưa cấu hình / lỗi mạng */}
          {checkResult &&
            (checkResult.status === "unsupported" ||
              checkResult.status === "not-configured" ||
              checkResult.status === "error") && (
              <div
                className={`flex items-center gap-2.5 rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                  checkResult.status === "error"
                    ? "border-red-200 bg-red-50 text-[#DC2626]"
                    : "border-amber-200 bg-amber-50 text-[#B45309]"
                }`}
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{checkResult.message}</span>
              </div>
            )}

          {installError && (
            <div className="flex items-center gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{installError}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" />
            <span>
              Mọi bản cập nhật đều được xác thực chữ ký số trước khi cài đặt. Sổ gốc được lưu tách biệt nên không bị mất dữ liệu.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
