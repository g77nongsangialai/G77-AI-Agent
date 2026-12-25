import { useState, type FormEvent } from "react";
import { AlertCircle, Lock, ShieldCheck, Sprout } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/format";
import { authService, type AdminSession } from "@/services/local/authService";

interface LoginPageProps {
  onSuccess: (session: AdminSession) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await authService.login(username, password);
      onSuccess(session);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#15803D] text-white shadow-sm">
            <Sprout className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
            G77 Business — Gạo Sát Dối
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Đăng nhập quản trị tài chính, kho gạo &amp; đơn hàng
          </p>
        </div>

        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-[#15803D]" />
              Đăng nhập quản trị
            </CardTitle>
            <CardDescription className="text-sm">
              Dữ liệu được bảo vệ và lưu trữ trực tiếp trên máy tính của bạn.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Tài khoản Admin
                </label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Mật khẩu
                </label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu Admin..."
                  autoComplete="current-password"
                  required
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Đang xác thực..." : "Mở sổ gốc G77"}
              </Button>
            </form>

            <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] text-slate-500">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
              <span>
                Tài khoản khởi tạo mặc định: <strong>admin</strong> / mật khẩu:{" "}
                <strong className="font-mono text-slate-800">g77admin</strong>.
                Bạn có thể đổi mật khẩu sau khi đăng nhập.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
