-- ============================================================================
-- G77 Business AI — Khóa chặt bảo mật Read-only (Hướng 2: RPC + Admin Sync PIN)
-- Chạy trực tiếp trong Supabase SQL Editor (giữ nguyên 2 bảng bạn đã tạo).
-- ============================================================================

-- 1. Đảm bảo 2 bảng tồn tại đúng cấu trúc gọn 7 cột & 4 cột
CREATE TABLE IF NOT EXISTS public.pending_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type TEXT NOT NULL, -- 'income' | 'expense' | 'advance' | 'order'
  payload JSONB NOT NULL,
  source TEXT NOT NULL DEFAULT 'mobile_web',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'imported' | 'rejected'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dashboard_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_key TEXT UNIQUE NOT NULL, -- 'latest_summary'
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Bảng bí mật nội bộ lưu Admin Sync PIN (CHỈ hàm SECURITY DEFINER mới đọc được)
CREATE TABLE IF NOT EXISTS public.g77_sync_secrets (
  secret_key TEXT PRIMARY KEY,
  secret_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.g77_sync_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.g77_sync_secrets FROM anon, authenticated;

-- ĐỔI MÃ 'G77-ADMIN-SYNC-2026' THÀNH MÃ BÍ MẬT RIÊNG CỦA BẠN:
INSERT INTO public.g77_sync_secrets (secret_key, secret_value)
VALUES ('admin_sync_pin', 'G77-ADMIN-SYNC-2026')
ON CONFLICT (secret_key) DO NOTHING;

-- 3. Bật RLS & GỠ bỏ các policy ghi/sửa công khai cũ
ALTER TABLE public.pending_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow upsert dashboard_snapshots" ON public.dashboard_snapshots;
DROP POLICY IF EXISTS "Allow update dashboard_snapshots" ON public.dashboard_snapshots;
DROP POLICY IF EXISTS "Allow update pending_entries" ON public.pending_entries;

-- Khóa chặt quyền ghi trực tiếp trên dashboard_snapshots (Web /readonly CHỈ ĐƯỢC SELECT)
REVOKE INSERT, UPDATE, DELETE ON public.dashboard_snapshots FROM anon, authenticated;
GRANT SELECT ON public.dashboard_snapshots TO anon, authenticated;

DROP POLICY IF EXISTS "Allow public read dashboard_snapshots" ON public.dashboard_snapshots;
CREATE POLICY "Allow public read dashboard_snapshots"
  ON public.dashboard_snapshots
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- pending_entries: Mobile chỉ được INSERT mới với status = 'pending'; khóa UPDATE/DELETE trực tiếp
REVOKE UPDATE, DELETE ON public.pending_entries FROM anon, authenticated;
GRANT SELECT, INSERT ON public.pending_entries TO anon, authenticated;

DROP POLICY IF EXISTS "Allow insert pending_entries" ON public.pending_entries;
CREATE POLICY "Allow insert pending_entries"
  ON public.pending_entries
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    status = 'pending'
    AND source = 'mobile_web'
  );

DROP POLICY IF EXISTS "Allow read pending_entries" ON public.pending_entries;
CREATE POLICY "Allow read pending_entries"
  ON public.pending_entries
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 4. RPC #1: Đẩy / cập nhật Snapshot (khớp đúng 4 cột id, snapshot_key, data, updated_at)
CREATE OR REPLACE FUNCTION public.push_latest_dashboard_snapshot(
  p_admin_pin TEXT,
  p_snapshot JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_pin TEXT;
  v_now TIMESTAMPTZ := now();
  v_id UUID;
BEGIN
  SELECT secret_value INTO v_expected_pin
  FROM public.g77_sync_secrets
  WHERE secret_key = 'admin_sync_pin';

  IF v_expected_pin IS NULL OR coalesce(p_admin_pin, '') <> v_expected_pin THEN
    RAISE EXCEPTION 'Mã bí mật đồng bộ Admin (Sync PIN) không đúng.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.dashboard_snapshots (snapshot_key, data, updated_at)
  VALUES ('latest_summary', p_snapshot, v_now)
  ON CONFLICT (snapshot_key) DO UPDATE SET
    data = EXCLUDED.data,
    updated_at = v_now
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_id,
    'snapshot_key', 'latest_summary',
    'synced_at', v_now
  );
END;
$$;

-- 5. RPC #2: Đánh dấu trạng thái pending / imported / rejected trên pending_entries
CREATE OR REPLACE FUNCTION public.mark_pending_entry_status(
  p_admin_pin TEXT,
  p_entry_id UUID,
  p_status TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_pin TEXT;
  v_updated_count INTEGER;
BEGIN
  SELECT secret_value INTO v_expected_pin
  FROM public.g77_sync_secrets
  WHERE secret_key = 'admin_sync_pin';

  IF v_expected_pin IS NULL OR coalesce(p_admin_pin, '') <> v_expected_pin THEN
    RAISE EXCEPTION 'Mã bí mật đồng bộ Admin (Sync PIN) không đúng.' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('pending', 'imported', 'rejected') THEN
    RAISE EXCEPTION 'Trạng thái không hợp lệ: %', p_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.pending_entries
  SET status = p_status,
      updated_at = now()
  WHERE id = p_entry_id;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count > 0;
END;
$$;

-- 6. RPC #3: Cập nhật nội dung/payload bản ghi Hộp thư từ xa (khi Admin sửa lại hoặc gắn mã phiếu/đơn đã duyệt)
CREATE OR REPLACE FUNCTION public.update_pending_entry_payload(
  p_admin_pin TEXT,
  p_entry_id UUID,
  p_entry_type TEXT,
  p_payload JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_pin TEXT;
  v_updated_count INTEGER;
BEGIN
  SELECT secret_value INTO v_expected_pin
  FROM public.g77_sync_secrets
  WHERE secret_key = 'admin_sync_pin';

  IF v_expected_pin IS NULL OR coalesce(p_admin_pin, '') <> v_expected_pin THEN
    RAISE EXCEPTION 'Mã bí mật đồng bộ Admin (Sync PIN) không đúng.' USING ERRCODE = '42501';
  END IF;

  IF p_entry_type NOT IN ('income', 'expense', 'advance', 'order') THEN
    RAISE EXCEPTION 'Loại bản ghi không hợp lệ: %', p_entry_type USING ERRCODE = '22023';
  END IF;

  UPDATE public.pending_entries
  SET entry_type = p_entry_type,
      payload = p_payload,
      updated_at = now()
  WHERE id = p_entry_id;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count > 0;
END;
$$;

-- 7. RPC #4: Xóa bản ghi khỏi Hộp thư từ xa (chỉ Admin có Sync PIN)
CREATE OR REPLACE FUNCTION public.delete_pending_entry(
  p_admin_pin TEXT,
  p_entry_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_pin TEXT;
  v_deleted_count INTEGER;
BEGIN
  SELECT secret_value INTO v_expected_pin
  FROM public.g77_sync_secrets
  WHERE secret_key = 'admin_sync_pin';

  IF v_expected_pin IS NULL OR coalesce(p_admin_pin, '') <> v_expected_pin THEN
    RAISE EXCEPTION 'Mã bí mật đồng bộ Admin (Sync PIN) không đúng.' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.pending_entries
  WHERE id = p_entry_id;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  RETURN v_deleted_count > 0;
END;
$$;

GRANT EXECUTE ON FUNCTION public.push_latest_dashboard_snapshot(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_pending_entry_status(TEXT, UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_pending_entry_payload(TEXT, UUID, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_pending_entry(TEXT, UUID) TO anon, authenticated;
