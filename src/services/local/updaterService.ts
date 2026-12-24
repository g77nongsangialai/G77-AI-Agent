import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { isTauriRuntime } from "@/db/client";

const FALLBACK_APP_VERSION = "0.1.1";

export type UpdateCheckStatus =
  | "available"
  | "up-to-date"
  | "unsupported"
  | "not-configured"
  | "error";

export interface UpdateProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  phase: "downloading" | "installing" | "relaunching";
}

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  currentVersion: string;
  availableVersion?: string;
  releaseDate?: string;
  releaseNotes?: string;
  message: string;
}

let pendingUpdate: Update | null = null;

async function releasePendingUpdate(): Promise<void> {
  if (!pendingUpdate) return;
  try {
    await pendingUpdate.close();
  } catch {
    // Bỏ qua lỗi khi dọn handle cũ
  } finally {
    pendingUpdate = null;
  }
}

export const updaterService = {
  isDesktopSupported(): boolean {
    return isTauriRuntime();
  },

  async getCurrentVersion(): Promise<string> {
    if (!isTauriRuntime()) {
      return FALLBACK_APP_VERSION;
    }
    try {
      return await getVersion();
    } catch {
      return FALLBACK_APP_VERSION;
    }
  },

  async checkForUpdate(): Promise<UpdateCheckResult> {
    const currentVersion = await this.getCurrentVersion();

    if (!isTauriRuntime()) {
      return {
        status: "unsupported",
        currentVersion,
        message:
          "Tính năng tự động cập nhật chỉ hoạt động trên bản cài đặt Windows (.exe / .msi).",
      };
    }

    await releasePendingUpdate();

    try {
      const update = await check();
      if (!update) {
        return {
          status: "up-to-date",
          currentVersion,
          message: `Bạn đang dùng phiên bản mới nhất (v${currentVersion}).`,
        };
      }

      pendingUpdate = update;

      return {
        status: "available",
        currentVersion,
        availableVersion: update.version,
        releaseDate: update.date,
        releaseNotes: update.body,
        message: `Đã có phiên bản mới v${update.version}. Dữ liệu sổ gốc sẽ được giữ nguyên sau khi cập nhật.`,
      };
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const lower = rawMessage.toLowerCase();

      if (
        lower.includes("replace_with_your") ||
        lower.includes("replace_github") ||
        lower.includes("pubkey") ||
        lower.includes("base64") ||
        lower.includes("signature")
      ) {
        return {
          status: "not-configured",
          currentVersion,
          message:
            "Chưa gắn khóa ký số (public key) hoặc đường dẫn kho phát hành bản cập nhật.",
        };
      }

      return {
        status: "error",
        currentVersion,
        message: `Không thể kiểm tra cập nhật lúc này. Vui lòng kiểm tra kết nối mạng (${rawMessage}).`,
      };
    }
  },

  async downloadAndInstall(
    onProgress?: (progress: UpdateProgress) => void
  ): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error(
        "Chỉ có thể tải và cài đặt bản cập nhật trên ứng dụng Windows."
      );
    }

    if (!pendingUpdate) {
      const result = await this.checkForUpdate();
      if (result.status !== "available" || !pendingUpdate) {
        throw new Error(result.message);
      }
    }

    const update = pendingUpdate;
    let totalBytes: number | null = null;
    let downloadedBytes = 0;

    await update.downloadAndInstall((event) => {
      if (event.event === "Started") {
        totalBytes = event.data.contentLength ?? null;
        downloadedBytes = 0;
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent: totalBytes ? 0 : null,
          phase: "downloading",
        });
      } else if (event.event === "Progress") {
        downloadedBytes += event.data.chunkLength;
        const percent =
          totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : null;
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent,
          phase: "downloading",
        });
      } else if (event.event === "Finished") {
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent: 100,
          phase: "installing",
        });
      }
    });

    pendingUpdate = null;

    onProgress?.({
      downloadedBytes,
      totalBytes,
      percent: 100,
      phase: "relaunching",
    });

    await relaunch();
  },
};
