# G77 Business (Gạo Sát Dối) — Domain Logic & Sync Rules

## 1. Core Business Entities (SQLite Local)
- **RiceBatch (Lô gạo):** `id`, `batch_code`, `rice_type`, `import_date`, `initial_weight_kg`, `remaining_weight_kg`, `cost_per_kg`, `supplier`, `notes`.
- **PackagingInventory (Vật tư bao bì):** Quản lý túi hút chân không PA/PE (`1kg`, `2kg`, `5kg`), số lượng tồn, đơn giá nhập/túi.
- **PackagingLog (Đóng gói & Hao hụt):** Chuyển từ gạo xá (`RiceBatch`) sang túi thành phẩm (`ProductSKU`), bắt buộc ghi `loss_weight_kg` (hao hụt thực tế).
- **ProductSKU (Thành phẩm):** Túi 1kg, 2kg, 5kg — giá bán lẻ, giá bán sỉ, tồn kho thành phẩm.
- **Customer & Order (Bán hàng):** Khách lẻ/sỉ, đơn hàng, trạng thái thanh toán (`'paid' | 'partial' | 'pending'`), trạng thái giao hàng, công nợ phải thu.
- **FinancialTransaction (Thu/Chi/Ứng tiền):** `id`, `tx_code`, `type` (`'income' | 'expense' | 'transfer' | 'advance' | 'reimbursement'`), `account_id`, `category`, `amount`, `related_person` (nhân viên ứng trước/hoàn ứng), `reference_id`, `tx_date`, `note`.
- **PendingEntry (Cloud Inbox — Supabase):** `id`, `entry_type`, `payload` (JSON dữ liệu thô nhập từ xa), `source` (`'mobile_web'`), `status` (`'pending' | 'imported' | 'rejected'`), `created_at`.

## 2. Nguyên tắc nghiệp vụ bắt buộc
- **Tách bạch dữ liệu tài chính:** Tuyệt đối không gộp chung:
  - Doanh thu ghi nhận ≠ Tiền thực tế đã thu.
  - Chi phí ghi nhận ≠ Tiền thực tế đã chi.
  - Chuyển tiền nội bộ giữa các tài khoản (không tính vào thu/chi).
  - Nhập hàng (ghi nhận tăng kho + giá trị tồn) ≠ Thanh toán tiền (có thể là công nợ phải trả).
  - Nhân viên ứng trước ≠ Công ty hoàn ứng.
- **Không xóa giao dịch đã xác nhận:** Mọi điều chỉnh tài chính đều thực hiện bằng bút toán điều chỉnh có lưu lịch sử (`audit_log`).
- **Tự động cập nhật kho:** Đóng gói tự trừ gạo xá + túi PA/PE; đơn hàng xác nhận tự trừ tồn kho thành phẩm.

## 3. Luồng duyệt Cloud Inbox & AI Assistant
- **Cloud Inbox Workflow:** Dữ liệu nhập từ xa trên Mobile Web **chỉ nằm ở bảng `pending_entries`**. Khi mở app Windows, hệ thống tự quét về mục *Hộp thư từ xa*. Chỉ khi Admin bấm **"Duyệt & Ghi sổ"**, dữ liệu mới được ghi vào SQLite gốc và cập nhật trạng thái `imported` trên Cloud.
- **AI Assistant (G77 AI):** Chỉ hỗ trợ đề xuất, phân loại, tạo bản nháp (VD: *"Mua bao bì 34k Bảo ứng trước"* → JSON chờ duyệt) và tóm tắt báo cáo. Không bao giờ tự ý ghi sổ hay sửa số dư khi chưa có xác nhận.
