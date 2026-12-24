# G77 Business — Architecture & Tech Stack Rules

## 1. Core Model: Desktop Local-First + Cloud Inbox + Web Read-Only
- **Desktop App (Admin — Sổ gốc):** Tauri v2 (Rust backend) + React 18+ / TypeScript (Vite) đóng gói file `.exe`/`.msi` trên Windows. Chạy offline tốc độ cao bằng **SQLite** (`tauri-plugin-sql`).
- **Cloud Layer (Supabase Free):** Chỉ đóng 2 vai trò trung gian, KHÔNG dùng làm nơi sửa trực tiếp sổ gốc:
  1. **Cloud Inbox (`pending_entries`):** Hộp thư tạm để Admin nhập liệu từ xa qua Mobile Web Form (PWA/Vercel). App Windows tự động quét về mục "Chờ duyệt" khi có mạng.
  2. **Read-Only Web Dashboard (`dashboard_snapshots` / synced views):** App Windows đẩy dữ liệu tổng hợp/bản sao lên Supabase để các thành viên khác xem trên Web Dashboard với quyền chỉ đọc (RLS Read-only).
- **State Management:** TanStack Query + Zustand.

## 2. Data Layer & Sync Pattern (BẮT BUỘC)
- **Tách biệt UI và DB:** TUYỆT ĐỐI không viết SQL hoặc gọi Supabase trực tiếp trong React component. Mọi thao tác phải đi qua `src/services/` (Repository Pattern):
  - `src/services/local/` — CRUD SQLite chính thức.
  - `src/services/cloud/inboxService.ts` — Kéo `pending_entries` từ Supabase về, đánh dấu `imported` sau khi Admin duyệt.
  - `src/services/cloud/snapshotService.ts` — Đẩy dữ liệu báo cáo/tổng quan lên Supabase cho Web Dashboard.
- **UUID & Audit Fields:** Mọi bảng dữ liệu bắt buộc dùng `UUID` (`id`), kèm `created_at`, `updated_at` (ISO 8601 UTC), `created_by`, và `sync_status` (`'local' | 'synced' | 'pending'`).

## 3. Folder Structure
- `src/components/ui/` — Base components (shadcn/ui).
- `src/components/features/` — Module theo nghiệp vụ (dashboard, finance, inventory, orders, packaging, inbox, ai-assistant).
- `src/pages/` — Các màn hình chính (bao gồm cả route Mobile Quick Entry gọn nhẹ nếu build chung repo).
- `src/services/` — Local SQLite & Cloud Sync services.
- `src/db/` — SQLite schema, migrations, seed data.
- `src/types/` — TypeScript interfaces dùng chung giữa Desktop & Web.
- `src/lib/` — Helper format tiền VNĐ, ngày tháng, tính toán định lượng.

## 4. Coding Guardrails
- Không hardcode API key hoặc Supabase service key trong source code (dùng `.env` và phần Settings).
- Luôn kiểm tra đường dẫn file tương thích Windows.
- Mọi thay đổi DB schema phải đi kèm migration và không tự ý xóa dữ liệu cũ.
