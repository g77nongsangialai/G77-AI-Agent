import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SETTINGS_URL_KEY = "g77_supabase_url";
const SETTINGS_ANON_KEY = "g77_supabase_anon_key";
const SETTINGS_SYNC_PIN_KEY = "g77_admin_sync_pin";

let cachedClient: SupabaseClient | null = null;
let cachedSignature = "";

/**
 * Chuẩn hóa Supabase Project URL:
 * - Tự động cắt bỏ phần đường dẫn thừa như `/rest/v1` hoặc `/` ở cuối.
 * - Tự động nhận diện nếu người dùng dán nhầm link Dashboard `https://supabase.com/dashboard/project/<ref>`
 *   và chuyển thành `https://<ref>.supabase.co`.
 */
export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("https://")) {
    throw new Error("Supabase URL phải bắt đầu bằng https://");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Supabase URL không đúng định dạng.");
  }

  // Trường hợp dán nhầm link Supabase Dashboard: https://supabase.com/dashboard/project/<ref>
  if (parsed.hostname === "supabase.com" || parsed.hostname === "app.supabase.com") {
    const match = parsed.pathname.match(/\/project\/([a-z0-9]+)/i);
    if (match?.[1]) {
      return `https://${match[1]}.supabase.co`;
    }
    throw new Error(
      "Bạn đang dán link trang Dashboard (supabase.com). Hãy dùng Project URL dạng https://<project-id>.supabase.co."
    );
  }

  // Luôn chỉ lấy phần origin (https://<ref>.supabase.co), bỏ mọi đuôi thừa như /rest/v1
  return parsed.origin;
}

export function getSupabaseCredentials(): {
  url: string;
  anonKey: string;
  adminSyncPin: string;
  source: "settings" | "env";
} | null {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const envAnonKey = (
    import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  )?.trim();
  const envSyncPin = (
    import.meta.env.VITE_G77_ADMIN_SYNC_PIN as string | undefined
  )?.trim();

  const storedUrl =
    typeof window !== "undefined"
      ? window.localStorage.getItem(SETTINGS_URL_KEY)?.trim()
      : undefined;
  const storedKey =
    typeof window !== "undefined"
      ? window.localStorage.getItem(SETTINGS_ANON_KEY)?.trim()
      : undefined;
  const storedPin =
    typeof window !== "undefined"
      ? window.localStorage.getItem(SETTINGS_SYNC_PIN_KEY)?.trim()
      : undefined;

  const tryNormalize = (raw: string): string => {
    try {
      return normalizeSupabaseUrl(raw);
    } catch {
      return raw;
    }
  };

  if (storedUrl && storedKey) {
    return {
      url: tryNormalize(storedUrl),
      anonKey: storedKey,
      adminSyncPin: storedPin || envSyncPin || "",
      source: "settings",
    };
  }
  if (envUrl && envAnonKey) {
    return {
      url: tryNormalize(envUrl),
      anonKey: envAnonKey,
      adminSyncPin: storedPin || envSyncPin || "",
      source: "env",
    };
  }

  return null;
}

export function getAdminSyncPin(): string {
  return getSupabaseCredentials()?.adminSyncPin ?? "";
}

/**
 * Lưu cấu hình Supabase URL, Anon Key và Admin Sync PIN tại trang Cài đặt máy cục bộ.
 * TUYỆT ĐỐI không lưu Service Role Key ở phía frontend.
 */
export function saveSupabaseCredentials(
  url: string,
  anonKey: string,
  adminSyncPin = ""
): void {
  const cleanUrl = normalizeSupabaseUrl(url);
  const cleanKey = anonKey.trim();
  const cleanPin = adminSyncPin.trim();

  if (cleanKey.length < 20) {
    throw new Error("Supabase Anon/Publishable Key không hợp lệ.");
  }
  if (cleanKey.toLowerCase().includes("service_role")) {
    throw new Error(
      "Cảnh báo bảo mật: Tuyệt đối KHÔNG nhập Service Role Key vào ứng dụng client."
    );
  }

  if (typeof window !== "undefined") {
    window.localStorage.setItem(SETTINGS_URL_KEY, cleanUrl);
    window.localStorage.setItem(SETTINGS_ANON_KEY, cleanKey);
    if (cleanPin) {
      window.localStorage.setItem(SETTINGS_SYNC_PIN_KEY, cleanPin);
    } else {
      window.localStorage.removeItem(SETTINGS_SYNC_PIN_KEY);
    }
  }
  cachedClient = null;
  cachedSignature = "";
}

export function clearSupabaseCredentials(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(SETTINGS_URL_KEY);
    window.localStorage.removeItem(SETTINGS_ANON_KEY);
    window.localStorage.removeItem(SETTINGS_SYNC_PIN_KEY);
  }
  cachedClient = null;
  cachedSignature = "";
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseCredentials() !== null;
}

export function getSupabaseClient(): SupabaseClient | null {
  const creds = getSupabaseCredentials();
  if (!creds) return null;

  const signature = `${creds.url}::${creds.anonKey.slice(0, 12)}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = createClient(creds.url, creds.anonKey, {
      auth: { persistSession: false },
    });
    cachedSignature = signature;
  }

  return cachedClient;
}
