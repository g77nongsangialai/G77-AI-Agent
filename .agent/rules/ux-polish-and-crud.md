# G77 Business — UI Polish, Readability & Admin CRUD Rules

## 1. De-clutter & Clean Copy (BẮT BUỘC)
- **Xóa toàn bộ text kỹ thuật khỏi UI:** TUYỆT ĐỐI không hiển thị tên phase (`Phase 0`), tên bảng database (`RiceBatch`, `ProductSKU`), chữ `Seed Preview`, `Schema 001`, hay giải thích code tiếng Anh lên giao diện người dùng.
- **Tối giản nội dung:** Mỗi tiêu đề chỉ tối đa 3–5 từ. Mỗi KPI Card chỉ có: Tên chỉ số + 1 con số chính + tối đa 1 dòng phụ ngắn.
- **Tối ưu không gian & Font:**
  - Nội dung chính dùng `max-w-[1440px]` hoặc `w-full px-6` để tận dụng tốt màn hình desktop, không bó hẹp ở giữa.
  - Cỡ chữ nội dung bảng tối thiểu `14px` (`text-sm`), tránh chữ quá nhỏ khó nhìn.
  - Tăng khoảng thở (`gap-6`, `p-6`) giữa các khu vực để mắt dễ nghỉ.

## 2. Admin Full CRUD (Sửa & Xóa dễ dàng)
- Quy tắc "không xóa" cũ được thay thế bằng cơ chế **Soft-delete & Auto-Recalculate** cho Admin:
  - Mọi danh sách (Giao dịch thu chi, Đơn hàng, Lô gạo, Túi PA/PE, Khách hàng, Nhật ký đóng gói) BẮT BUỘC có nút **Sửa (Edit)** và **Xóa (Delete)** rõ ràng ở cuối mỗi dòng (hoặc trong menu `⋮`).
  - Cho phép click vào dòng bất kỳ để mở **Side Drawer** xem chi tiết, chỉnh sửa và lưu lại.
  - Khi Admin **Sửa hoặc Xóa** giao dịch tài chính / đơn hàng / đóng gói: hiển thị hộp thoại xác nhận, tự động ghi log vào `AuditLog` và **tính lại chính xác số dư tài khoản / tồn kho / công nợ liên quan**.
  - Cung cấp nút **"Dọn dữ liệu mẫu (Clear Seed Data)"** trong phần Cài đặt để Admin có thể reset về sổ trắng khi bắt đầu nhập dữ liệu thật.
