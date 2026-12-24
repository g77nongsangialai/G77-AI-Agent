const AUTH_CRED_KEY = "g77_local_admin_cred_v1";
const AUTH_SESSION_KEY = "g77_local_admin_session_v1";

interface StoredAdminCredential {
  username: string;
  salt: string;
  passwordHash: string;
  updatedAt: string;
}

export interface AdminSession {
  username: string;
  loggedInAt: string;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback hash nếu môi trường không có Web Crypto
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

async function ensureDefaultCredential(): Promise<StoredAdminCredential> {
  if (typeof window !== "undefined") {
    const raw = window.localStorage.getItem(AUTH_CRED_KEY);
    if (raw) {
      try {
        return JSON.parse(raw) as StoredAdminCredential;
      } catch {
        // Tạo lại nếu JSON lỗi
      }
    }
  }

  const salt = "g77-local-salt-v1";
  const passwordHash = await sha256Hex(`${salt}::g77admin`);
  const cred: StoredAdminCredential = {
    username: "admin",
    salt,
    passwordHash,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    window.localStorage.setItem(AUTH_CRED_KEY, JSON.stringify(cred));
  }
  return cred;
}

export const authService = {
  getSession(): AdminSession | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(AUTH_SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as AdminSession;
    } catch {
      return null;
    }
  },

  async login(username: string, password: string): Promise<AdminSession> {
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      throw new Error("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
    }

    const cred = await ensureDefaultCredential();
    const candidateHash = await sha256Hex(`${cred.salt}::${password}`);

    if (cleanUser !== cred.username || candidateHash !== cred.passwordHash) {
      throw new Error("Sai tên đăng nhập hoặc mật khẩu Admin.");
    }

    const session: AdminSession = {
      username: cred.username,
      loggedInAt: new Date().toISOString(),
    };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    }
    return session;
  },

  async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (newPassword.length < 6) {
      throw new Error("Mật khẩu mới cần ít nhất 6 ký tự.");
    }
    const cred = await ensureDefaultCredential();
    const currentHash = await sha256Hex(`${cred.salt}::${currentPassword}`);
    if (currentHash !== cred.passwordHash) {
      throw new Error("Mật khẩu hiện tại không chính xác.");
    }

    const nextSalt = `g77-${Date.now()}`;
    const nextHash = await sha256Hex(`${nextSalt}::${newPassword}`);
    const updated: StoredAdminCredential = {
      username: cred.username,
      salt: nextSalt,
      passwordHash: nextHash,
      updatedAt: new Date().toISOString(),
    };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(AUTH_CRED_KEY, JSON.stringify(updated));
    }
  },

  logout(): void {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(AUTH_SESSION_KEY);
    }
  },
};
