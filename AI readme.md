# G77 BUSINESS AI (Gạo Sát Dối)

Hệ thống quản lý và phân tích hoạt động kinh doanh tập trung cho **G77 (Gạo Sát Dối)**, thay thế quy trình theo dõi thủ công bằng Excel. Dự án được phát triển theo mô hình **Desktop Local-First + Cloud Inbox + Read-Only Web Dashboard** bằng phương pháp **AI Vibe Coding**.

> **Lưu ý cho AI Coding Agent (Antigravity):** Đọc kỹ file `README.md` này cùng với 3 file quy tắc trong `.agent/rules/` (`stack-architecture.md`, `ui-design-rules.md`, `g77-domain-logic.md`) trước khi lập kế hoạch, thiết kế database, hoặc viết bất kỳ dòng code nào. Không tự ý thay đổi kiến trúc, tech stack hoặc nghiệp vụ đã thống nhất.

---

## 1. Mục tiêu & Mô hình vận hành

* **Sổ gốc (Admin trên máy Windows):** Ứng dụng Desktop chạy offline tốc độ cao bằng **SQLite**. Chỉ máy tính của Admin mới có quyền ghi trực tiếp vào sổ gốc để đảm bảo an toàn dữ liệu và không bị xung đột (conflict).
* **Nhập liệu từ xa (Cloud Inbox):** Khi ở ngoài đường, Admin mở Mobile Web Form (PWA) để gửi nhanh giao dịch/đơn hàng vào hộp thư tạm (`pending_entries`) trên **Supabase Free**. Khi về nhà mở app Windows, hệ thống tự động quét về mục **"Hộp thư từ xa"** để Admin kiểm tra và bấm **Duyệt & Ghi sổ**.
* **Theo dõi từ xa (Read-Only Web Dashboard):** App Windows định kỳ (hoặc khi bấm đồng bộ) đẩy dữ liệu tổng hợp (`dashboard_snapshots`) lên Supabase để các thành viên khác xem trên Web Dashboard với quyền **chỉ đọc (RLS Read-only)**.
* **Chi phí vận hành:** Tối ưu **0 đồng** giai đoạn đầu bằng Supabase Free + Vercel Free.

---

## 2. Tech Stack & Kiến trúc hệ thống

### Tech Stack đã chốt

* **Desktop App (Windows):** Tauri 2 (Rust backend) + React 18+ + TypeScript (Vite) + Tailwind CSS + shadcn/ui + Lucide React.
* **Local Database:** SQLite (`tauri-plugin-sql`) — lưu trữ sổ gốc.
* **Cloud Layer:** Supabase Free (PostgreSQL + RLS + Auto API) — chỉ làm **Cloud Inbox (`pending_entries`)** và **Read-Only Web Dashboard (`dashboard_snapshots`)**.
* **State Management:** TanStack Query (React Query) + Zustand.
* **Visualization & AI:** Recharts + Gemini API / OpenAI API (tùy chọn cấu hình qua API Key).

### Nguyên tắc kiến trúc bắt buộc (Repository Pattern)

1. **Tách biệt UI và Database:** TUYỆT ĐỐI không viết câu lệnh SQL hoặc gọi Supabase trực tiếp trong React component. Mọi thao tác phải đi qua `src/services/`:
   * `src/services/local/` — CRUD SQLite chính thức.
   * `src/services/cloud/inboxService.ts` — Kéo `pending_entries` từ Supabase về, đánh dấu `imported` sau khi Admin duyệt.
   * `src/services/cloud/snapshotService.ts` — Đẩy bản snapshot báo cáo/tổng quan lên Supabase.
2. **UUID & Audit Fields:** Mọi bảng dữ liệu bắt buộc dùng `UUID` (`id`), kèm `created_at`, `updated_at` (ISO 8601 UTC), `created_by`, và `sync_status` (`'local' | 'synced' | 'pending'`).
3. **Không hardcode:** Không đưa API key hoặc Supabase service key vào source code (dùng `.env` và trang Settings).

### Cấu trúc thư mục

```text
g77-business/
├── .agent/
│   └── rules/
│       ├── stack-architecture.md
│       ├── ui-design-rules.md
│       └── g77-domain-logic.md
├── src/
│   ├── components/
│   │   ├── ui/               # Base components (shadcn/ui)
│   │   └── features/         # dashboard, finance, inventory, orders, packaging, inbox, ai-assistant
│   ├── pages/                # Các màn hình chính (bao gồm Mobile Quick Entry nếu build chung repo)
│   ├── services/             # Local SQLite & Cloud Sync services
│   ├── db/                   # SQLite schema, migrations, seed data
│   ├── types/                # TypeScript interfaces dùng chung
│   └── lib/                  # Helpers (format tiền VNĐ, ngày tháng, tính định lượng)
├── src-tauri/                # Rust backend & cấu hình đóng gói Windows (.exe / .msi)
└── README.md
```

---

## 3. Thực thể & Nghiệp vụ cốt lõi (G77 Gạo Sát Dối)

### Các thực thể chính (SQLite Local)

* **RiceBatch (Lô gạo):** `id`, `batch_code`, `rice_type`, `import_date`, `initial_weight_kg`, `remaining_weight_kg`, `cost_per_kg`, `supplier`, `notes`.
* **PackagingInventory (Vật tư bao bì):** Túi hút chân không PA/PE (`1kg`, `2kg`, `5kg`), số lượng tồn, đơn giá nhập/túi.
* **PackagingLog (Đóng gói & Hao hụt):** Chuyển từ gạo xá (`RiceBatch`) sang túi thành phẩm (`ProductSKU`), bắt buộc ghi `loss_weight_kg` (hao hụt thực tế).
* **ProductSKU (Thành phẩm):** Túi 1kg, 2kg, 5kg — giá bán lẻ, giá bán sỉ, tồn kho thành phẩm.
* **Customer & Order (Bán hàng):** Khách lẻ/sỉ, đơn hàng, trạng thái thanh toán (`'paid' | 'partial' | 'pending'`), trạng thái giao hàng, công nợ phải thu.
* **FinancialTransaction (Thu/Chi/Ứng tiền):** `id`, `tx_code`, `type` (`'income' | 'expense' | 'transfer' | 'advance' | 'reimbursement'`), `account_id`, `category`, `amount`, `related_person`, `reference_id`, `tx_date`, `note`.
* **PendingEntry (Cloud Inbox — Supabase):** `id`, `entry_type`, `payload` (JSON dữ liệu thô nhập từ xa), `source` (`'mobile_web'`), `status` (`'pending' | 'imported' | 'rejected'`), `created_at`.

### Nguyên tắc tài chính & kiểm soát dữ liệu

1. **Tách bạch rõ các khái niệm dữ liệu:**
   * Doanh thu ghi nhận ≠ Tiền thực tế đã thu.
   * Chi phí ghi nhận ≠ Tiền thực tế đã chi.
   * Chuyển tiền nội bộ giữa các tài khoản (không tính vào thu/chi).
   * Nhập hàng (ghi nhận tăng kho + giá trị tồn) ≠ Thanh toán tiền (có thể là công nợ phải trả).
   * Nhân viên ứng trước ≠ Công ty hoàn ứng.
2. **Không xóa giao dịch đã xác nhận:** Mọi điều chỉnh tài chính phải thực hiện bằng bút toán điều chỉnh có lưu lịch sử (`audit_log`).
3. **Tự động cập nhật kho:** Đóng gói tự trừ gạo xá + túi PA/PE; đơn hàng xác nhận tự trừ tồn kho thành phẩm.
4. **Giới hạn quyền của AI:** AI chỉ được đề xuất, phân loại, tạo bản nháp (VD: *"Mua bao bì 34k Bảo ứng trước"* → JSON chờ duyệt) và tóm tắt báo cáo. Tuyệt đối không tự ý ghi sổ hay sửa số dư khi chưa có xác nhận.

---

## 4. Định hướng giao diện (UI/UX)

* **Phong cách:** Modern Financial SaaS — hiện đại, tối giản, thoáng mắt, dễ đọc lướt.
* **Màu sắc (Light Mode mặc định):** Nền `#F8FAFC`, Card `#FFFFFF` (viền `#E2E8F0`), Accent G77 `#15803D` (Xanh nông sản) hoặc `#B45309` (Vàng lúa chín), Cảnh báo `#DC2626`, Chờ duyệt `#D97706`.
* **Typography:** `Inter` hoặc `Plus Jakarta Sans`, bắt buộc bật `tabular-nums` cho mọi số liệu tiền tệ và khối lượng.
* **Sidebar Desktop:**
  1. Tổng quan (Dashboard)
  2. Hộp thư từ xa (Cloud Inbox — kèm badge số lượng `pending`)
  3. Tài chính *(Thu chi, Tài khoản, Công nợ, Ứng & Hoàn ứng)*
  4. Kho & Sản phẩm *(Lô gạo, Vật tư PA/PE, Đóng gói & Hao hụt)*
  5. Bán hàng *(Đơn hàng, Khách hàng)*
  6. Báo cáo & Lãi lỗ
  7. Trợ lý AI & Cài đặt *(Sync, API Key, Backup)*
* **Topbar:** Thanh tìm kiếm nhanh, nút `"+ Tạo đơn / Giao dịch"`, nút `"Đồng bộ ngay"` kèm chấm trạng thái Online/Offline.

---

## 5. Lộ trình phát triển (Development Roadmap)

Không code toàn bộ hệ thống trong 1 prompt. Triển khai lần lượt theo từng Phase và kiểm thử đủ tiêu chí nghiệm thu trước khi chuyển bước:

* **Phase 0 – Foundation:** Thiết lập cấu trúc thư mục, 3 file `.agent/rules/`, SQLite schema + migration đầu tiên + seed data thực tế, giao diện khung (Sidebar, Topbar).
* **Phase 1 – Desktop MVP (Tài chính):** Đăng nhập, Dashboard cơ bản, quản lý thu chi, tài khoản, danh mục, nhân viên ứng trước/hoàn ứng, lịch sử giao dịch, lọc/tìm kiếm, audit log.
* **Phase 2 – Inventory & Sales:** Quản lý lô gạo, túi PA/PE, nhật ký đóng gói & hao hụt, SKU thành phẩm, đơn hàng, khách hàng, thanh toán, công nợ và tính giá vốn thực tế.
* **Phase 3 – Business Analytics:** Báo cáo doanh thu, chi phí, lợi nhuận gộp/ròng, dòng tiền, điểm hòa vốn, hiệu quả sản phẩm và xuất Excel/PDF.
* **Phase 4 – Cloud Inbox & Mobile Quick Entry:** Kết nối Supabase `pending_entries`, xây dựng giao diện Mobile Web Form nhập nhanh từ xa và màn hình duyệt giao dịch (Hộp thư từ xa) trên Desktop.
* **Phase 5 – Read-Only Web Dashboard:** Đẩy dữ liệu `dashboard_snapshots` lên Supabase và deploy giao diện Dashboard chỉ đọc (Vercel) cho các thành viên quản trị theo dõi từ xa.
* **Phase 6 – AI Assistant & Automation:** Tích hợp LLM API (Gemini/OpenAI) để nhập liệu bằng ngôn ngữ tự nhiên (tạo bản nháp chờ duyệt), cảnh báo tồn kho/bao bì sắp hết và tóm tắt báo cáo tuần.

---

## 6. Quy tắc làm việc cho AI Coding Agent

1. Chia nhỏ từng module và từng task; luôn liệt kê kế hoạch các file sẽ tạo/sửa trước khi viết code.
2. Luôn đọc cấu trúc dự án hiện tại và 3 file trong `.agent/rules/` trước khi thực hiện task.
3. Không tự ý ghi đè file đang hoạt động hoặc xóa chức năng cũ.
4. Mọi thay đổi DB schema bắt buộc đi kèm migration.
5. Kiểm tra đường dẫn file và quyền ghi tương thích với hệ điều hành Windows.