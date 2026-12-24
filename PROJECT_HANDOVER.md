# G77 Business AI (Gạo Sát Dối) — Tài liệu Bàn giao Dự án (Handover)

> **Hướng dẫn cho hội thoại AI mới:** Đọc file này cùng [AI readme.md](./AI%20readme.md) và 4 file quy tắc trong `.agent/rules/` (`stack-architecture.md`, `ui-design-rules.md`, `g77-domain-logic.md`, `ux-polish-and-crud.md`) trước khi chỉnh sửa code.

---

## 1. Trạng thái hiện tại (Hoàn thành 7/7 Phase + UI Polish + Kiểm thử thật)

| Hạng mục | Trạng thái | Ghi chú |
| :--- | :---: | :--- |
| **Phase 0 – Foundation** | Hoàn tất | Tauri v2 (`src-tauri/`) + React 18 + TS + Vite + Tailwind + shadcn/ui + SQLite 12 bảng (`001_initial_schema.sql`). |
| **Phase 1 – Tài chính & Auth** | Hoàn tất | Đăng nhập Admin local (`admin` / `g77admin`, SHA-256 + salt), CRUD Tài khoản & Danh mục, Giao dịch 5 loại (`income`, `expense`, `transfer`, `advance`, `reimbursement`), Sửa/Xóa tự động tính lại số dư (`diff = 0`) + chặn âm quỹ + đồng bộ ngược Đơn hàng ↔ Phiếu thu + `AuditLog`. |
| **Phase 2 – Kho & Bán hàng** | Hoàn tất | Lô gạo xá (`RiceBatch`) + Trả nợ NCC, Vật tư túi PA/PE (`1kg`, `2kg`, `5kg`), Đóng gói & Hao hụt (`PackagingLog` bắt buộc `loss_weight_kg`, chống xuất âm), Thành phẩm (`ProductSKU`), Đơn hàng & Khách lẻ/sỉ + Thu nợ nhiều đợt. |
| **Phase 3 – Báo cáo & Lãi lỗ** | Hoàn tất | Lọc Ngày/Tuần/Tháng/Quý/Năm/Tùy chọn, COGS thực (gạo + hao hụt + túi PA/PE), Recharts, click truy ngược nguồn, xuất Excel `.xlsx` (4 sheet) / `.csv` (UTF-8 BOM), in PDF, Backup SQLite `.sql`. |
| **Phase 4 & 5 – Cloud Sync (Supabase)** | Hoàn tất & Đã test live 5/5 PASS | Khớp 100% 2 bảng thật trên Supabase (`pending_entries` 7 cột & `dashboard_snapshots` 4 cột `id, snapshot_key, data, updated_at`), khóa chặt RLS Read-only bằng 2 hàm RPC `SECURITY DEFINER` + `Admin Sync PIN` (`supabase/schema.sql`). Đã hỗ trợ tự chuẩn hóa URL Supabase. |
| **Phase 6 – G77 AI Assistant** | Hoàn tất | Quick Entry bản nháp JSON (AI không tự ghi/sửa sổ), Smart Summary & cảnh báo tồn kho, Hội thoại nhiều lượt (Multi-turn) nạp toàn bộ ngữ cảnh sống G77 (Gemini/OpenAI + fallback cục bộ), và **Khung Chat box nổi** góc dưới bên phải (`FloatingAiChatBox.tsx`). |
| **UI Polish & Dọn dữ liệu mẫu** | Hoàn tất | Layout rộng `max-w-[1440px]`, cỡ chữ bảng `text-sm`, xóa chữ kỹ thuật thừa, Side Drawer Sửa/Xóa trên mọi bảng, nút **Xóa dữ liệu mẫu** xác nhận kép (`XOA DU LIEU MAU`) lưu bền vững qua `F5`. |

---

## 2. Cấu trúc thư mục chính

- `src/db/`: `schema.ts`, `migrations/001_initial_schema.sql`, `seed.ts`, `client.ts` (SQLite Tauri + browser `localStorage` persistence + `runInTransaction` + `clearAllSeedData`).
- `src/services/local/`: `authService.ts`, `dashboardService.ts`, `financeService.ts`, `inventoryService.ts`, `packagingService.ts`, `orderService.ts`, `analyticsService.ts`, `exportBackupService.ts`, `aiDraftCommitService.ts`.
- `src/services/cloud/`: `supabaseClient.ts`, `inboxService.ts`, `snapshotService.ts`, `aiService.ts`.
- `src/pages/`: `LoginPage.tsx`, `DashboardPage.tsx`, `InboxPage.tsx`, `FinancePage.tsx`, `InventoryPage.tsx`, `SalesPage.tsx`, `ReportsPage.tsx`, `SettingsPage.tsx`, `MobileQuickEntryPage.tsx`, `ReadOnlyDashboardPage.tsx`.
- `src/components/features/`: `dashboard/`, `finance/`, `inventory/`, `packaging/`, `orders/`, `reports/`, `inbox/`, `ai-assistant/` (có `FloatingAiChatBox.tsx`).
- `supabase/schema.sql`: SQL tạo bảng, RLS Read-only và 2 hàm RPC `push_latest_dashboard_snapshot` & `mark_pending_entry_status`.
- `src-tauri/`: Cấu hình Tauri v2 + `tauri-plugin-sql` (`sqlite:g77_business.db`).

---

## 3. Lệnh chạy & URL cục bộ

```powershell
# Chạy môi trường phát triển (hiện đang mở cổng 1420)
npm run dev

# Kiểm tra TypeScript & build production (đã tách manualChunks gọn nhẹ)
npm run build

# Đóng gói bản Desktop Windows (.exe / .msi) — cần cài Rust (rustup) + VS C++ Build Tools
npm run tauri build
```

- **App Desktop:** `http://localhost:1420/` (đăng nhập mặc định: `admin` / `g77admin`)
- **Mobile Quick Entry:** `http://localhost:1420/?mode=mobile` (hoặc `/mobile`)
- **Web Dashboard Read-only:** `http://localhost:1420/?mode=readonly` (hoặc `/readonly`)

---

## 4. Biến môi trường (`.env` — đã có trong `.gitignore`)

```env
VITE_SUPABASE_URL=https://<project-id>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable_hoac_anon_key>
VITE_G77_ADMIN_SYNC_PIN=<ma_pin_admin_sync>
VITE_AI_PROVIDER=gemini
```

*(Lưu ý khi deploy `/mobile` & `/readonly` lên Vercel: chỉ khai báo `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`, KHÔNG đưa `VITE_G77_ADMIN_SYNC_PIN` lên môi trường web công khai.)*

---

## 5. Cơ chế Auto-Update (Tauri v2 Updater + GitHub Releases)

Đã tích hợp sẵn `tauri-plugin-updater` + `tauri-plugin-process`, service `src/services/local/updaterService.ts`, tab **Cập nhật ứng dụng** (`AppUpdaterPanel.tsx`) và workflow tự động build `.exe`/`.msi` trên Windows tại `.github/workflows/release-desktop.yml`.

Để kích hoạt phát hành bản cập nhật thật trên GitHub:
1. **Tạo cặp khóa ký số (1 lần duy nhất):** chạy `npx tauri signer generate -w ~/.tauri/g77.key` (trên máy có Node/Tauri CLI).
2. **Điền thông tin vào `src-tauri/tauri.conf.json`:**
   - Thay `REPLACE_WITH_YOUR_TAURI_UPDATER_PUBLIC_KEY` bằng nội dung file `g77.key.pub`.
   - Thay `REPLACE_GITHUB_OWNER/REPLACE_GITHUB_REPO` bằng tên GitHub repo thật của bạn.
3. **Thêm Secrets trong GitHub Repo → Settings → Secrets and variables → Actions:**
   - `TAURI_SIGNING_PRIVATE_KEY`: nội dung file `g77.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: mật khẩu khóa bạn đặt ở bước 1 (nếu có)
4. **Mỗi khi muốn ra bản mới:** tăng `version` đồng bộ trong `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` (VD `0.2.0`), commit và push tag `git tag v0.2.0 && git push origin v0.2.0`. GitHub Actions sẽ tự build `.exe`/`.msi`, ký số và xuất `latest.json`.

---

## 6. Deploy lên Vercel (0 đồng) cho `/mobile` & `/readonly`

Đã cấu hình sẵn [vercel.json](./vercel.json) (SPA rewrite `/mobile`, `/readonly` không lỗi 404), PWA [manifest.webmanifest](./public/manifest.webmanifest) (hỗ trợ "Thêm vào màn hình chính" trên điện thoại) và chế độ bảo vệ `VITE_WEB_ONLY=true` trong `src/App.tsx` (tự ẩn màn hình Desktop Admin và nút quay lại Desktop trên bản web công khai).

Các biến môi trường cần khai báo trên **Vercel → Project Settings → Environment Variables**:
- `VITE_SUPABASE_URL` = `https://<project-id>.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = `<publishable_hoac_anon_key>`
- `VITE_WEB_ONLY` = `true`
- **KHÔNG** thêm `VITE_G77_ADMIN_SYNC_PIN` lên Vercel.

Sau khi deploy xong:
- Nhập nhanh trên điện thoại: `https://<ten-du-an>.vercel.app/mobile`
- Xem báo cáo chỉ đọc: `https://<ten-du-an>.vercel.app/readonly` (hoặc trang chủ `/`)

---

## 7. Việc tiếp theo có thể làm ở hội thoại mới

1. **Deploy lên Vercel (0 đồng)** cho link `/mobile` (nhập nhanh trên điện thoại) và `/readonly` (xem báo cáo chỉ đọc).
2. **Đóng gói bộ cài `.exe` / `.msi` trên Windows** bằng Tauri v2 sau khi cài Rust.
3. **Bắt đầu vận hành sổ thật:** Vào **Trợ lý AI & Cài đặt → Cloud Sync → Xóa dữ liệu mẫu** (nhập `XOA DU LIEU MAU`) rồi nhập tài khoản, lô gạo và đơn hàng thực tế của G77.
