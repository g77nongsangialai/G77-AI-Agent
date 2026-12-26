-- ============================================================================
-- G77 Business AI — SQLite Migration (002): Phân loại Tài khoản Công ty / Nhân viên
-- ============================================================================

ALTER TABLE accounts
  ADD COLUMN owner_type TEXT NOT NULL DEFAULT 'company'
  CHECK (owner_type IN ('company', 'staff'));
