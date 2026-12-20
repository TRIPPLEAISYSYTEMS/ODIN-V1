-- ====================================================================
-- ODIN TRADING SYSTEM — SERVER BACKGROUND PRICE ALERTS MIGRATION (ADDITIVE)
-- Re-runnable, idempotent migration (IF NOT EXISTS / DROP ... IF EXISTS).
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.user_price_alerts (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  condition TEXT NOT NULL,
  target_price NUMERIC NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT true,
  is_triggered BOOLEAN NOT NULL DEFAULT false,
  last_triggered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_user_price_alerts_enabled
  ON public.user_price_alerts (user_id, enabled);

ALTER TABLE public.user_price_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_price_alerts_select_own" ON public.user_price_alerts;
CREATE POLICY "user_price_alerts_select_own"
  ON public.user_price_alerts FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_price_alerts_insert_own" ON public.user_price_alerts;
CREATE POLICY "user_price_alerts_insert_own"
  ON public.user_price_alerts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_price_alerts_update_own" ON public.user_price_alerts;
CREATE POLICY "user_price_alerts_update_own"
  ON public.user_price_alerts FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_price_alerts_delete_own" ON public.user_price_alerts;
CREATE POLICY "user_price_alerts_delete_own"
  ON public.user_price_alerts FOR DELETE
  USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
