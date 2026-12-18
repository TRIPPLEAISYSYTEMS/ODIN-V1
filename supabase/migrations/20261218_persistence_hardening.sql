-- ====================================================================
-- ODIN TRADING SYSTEM — DURABLE PERSISTENCE HARDENING MIGRATION (ADDITIVE)
-- Re-runnable, idempotent migration (IF NOT EXISTS / DROP ... IF EXISTS).
-- Preserves all existing data across app updates and schema evolutions.
-- ====================================================================

-- 1. Persist full non-secret user preferences, tradePlan, preTradingChecklist,
--    and integration metadata inside user_settings.preferences_meta
ALTER TABLE IF EXISTS public.user_settings
  ADD COLUMN IF NOT EXISTS preferences_meta JSONB DEFAULT '{}'::jsonb;

-- 2. Persist user custom strategies / playbooks in Supabase with strict RLS
CREATE TABLE IF NOT EXISTS public.user_strategies (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Custom Playbook',
  description TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

ALTER TABLE public.user_strategies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_strategies_select_own" ON public.user_strategies;
CREATE POLICY "user_strategies_select_own"
  ON public.user_strategies FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_strategies_insert_own" ON public.user_strategies;
CREATE POLICY "user_strategies_insert_own"
  ON public.user_strategies FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_strategies_update_own" ON public.user_strategies;
CREATE POLICY "user_strategies_update_own"
  ON public.user_strategies FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_strategies_delete_own" ON public.user_strategies;
CREATE POLICY "user_strategies_delete_own"
  ON public.user_strategies FOR DELETE
  USING (auth.uid() = user_id);

-- 3. Reload PostgREST schema cache so new columns & tables are immediately usable
NOTIFY pgrst, 'reload schema';
