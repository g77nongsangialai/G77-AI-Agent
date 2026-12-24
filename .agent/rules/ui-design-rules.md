# G77 Business — UI/UX & Design System Rules

## 1. Visual Philosophy
- **Phong cách:** Modern Financial SaaS — hiện đại, tối giản, thoáng mắt, dễ đọc lướt (scannable).
- **UI Library:** Chỉ dùng **TailwindCSS** + **shadcn/ui** + **Lucide React**.
- **Typography:** Font sans-serif hiện đại (`Inter` hoặc `Plus Jakarta Sans`). Bắt buộc bật `tabular-nums` cho mọi con số tiền tệ và khối lượng để căn thẳng hàng.

## 2. Color Palette & Theme
- Mặc định dùng **Light Mode** sạch sẽ:
  - Background chính: `#F8FAFC` (Slate 50)
  - Card / Surface: `#FFFFFF`, viền mảnh `#E2E8F0` (Slate 200), shadow rất nhẹ.
  - Accent / Brand (G77 Gạo Sát Dối): Xanh lá nông sản trầm (`#15803D`) hoặc Vàng lúa chín (`#B45309`).
  - Cảnh báo tồn kho thấp / công nợ / giao dịch chờ duyệt: `#DC2626` (nợ/cảnh báo) và `#D97706` (chờ duyệt).

## 3. Layout & Navigation (Desktop App)
- **Sidebar bên trái (thu gọn được):**
  1. Tổng quan (Dashboard)
  2. Hộp thư từ xa (Cloud Inbox — hiện badge số lượng bản ghi `pending`)
  3. Tài chính (Thu chi, Tài khoản, Công nợ, Ứng & Hoàn ứng)
  4. Kho & Sản phẩm (Lô gạo, Vật tư PA/PE, Đóng gói & Hao hụt)
  5. Bán hàng (Đơn hàng, Khách hàng)
  6. Báo cáo & Lãi lỗ
  7. Trợ lý AI & Cài đặt (Sync, API Key, Backup)
- **Topbar gọn nhẹ:** Thanh tìm kiếm nhanh, nút `"+ Tạo đơn / Giao dịch"`, nút `"Đồng bộ ngay"` kèm chấm trạng thái (Online/Offline & lần sync cuối).

## 4. Mobile Web Form (Quick Entry từ xa)
- Thiết kế **tối ưu màn hình điện thoại (1 cột, nút bấm to, ít thao tác)** cho trang nhập nhanh lên Cloud Inbox: chỉ gồm chọn loại (Thu / Chi / Ứng tiền / Đơn mới), nhập số tiền, nội dung, ghi chú và nút `"Gửi về máy ở nhà"`.
