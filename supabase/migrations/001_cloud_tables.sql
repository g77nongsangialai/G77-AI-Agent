-- ============================================================================
-- G77 Business AI — Supabase Free Cloud Layer (Reference Migration)
-- Vai trò:
--   1. pending_entries: Cloud Inbox cho Mobile Quick Entry (chờ Admin duyệt)
--   2. dashboard_snapshots: Read-only Web Dashboard cho thành viên theo dõi từ xa
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pending_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense', 'advance', 'order')),
  payload JSONB NOT NULL,
  source TEXT NOT NULL DEFAULT 'mobile_web',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'imported', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT NOT NULL DEFAULT 'mobile_admin',
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('local', 'synced', 'pending'))
);

CREATE TABLE IF NOT EXISTS public.dashboard_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date DATE NOT NULL,
  period_label TEXT NOT NULL,
  recognized_revenue BIGINT NOT NULL DEFAULT 0,
  cash_collected BIGINT NOT NULL DEFAULT 0,
  cash_disbursed BIGINT NOT NULL DEFAULT 0,
  total_receivables BIGINT NOT NULL DEFAULT 0,
  raw_rice_remaining_kg NUMERIC(10, 2) NOT NULL DEFAULT 0,
  finished_bags_count INTEGER NOT NULL DEFAULT 0,
  low_stock_alerts INTEGER NOT NULL DEFAULT 0,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT NOT NULL DEFAULT 'desktop_admin',
  sync_status TEXT NOT NULL DEFAULT 'synced'
);

ALTER TABLE public.pending_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_snapshots ENABLE ROW LEVEL SECURITY;

-- Read-only policy cho thành viên xem Web Dashboard
CREATE POLICY "Read-only dashboard snapshots for authenticated viewers"
  ON public.dashboard_snapshots
  FOR SELECT
  TO authenticated
  USING (true);
