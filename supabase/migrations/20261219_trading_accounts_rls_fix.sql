-- ====================================================================
-- ODIN TRADING SYSTEM — MULTI-USER ACCOUNT RLS HARDENING (ADDITIVE)
-- Re-runnable, idempotent migration (DROP POLICY IF EXISTS / CREATE).
-- Ensures trading_accounts & trades enforce strict ownership on both
-- USING (existing row) and WITH CHECK (new/updated row) expressions.
-- ====================================================================

ALTER TABLE IF EXISTS public.trading_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own accounts" ON public.trading_accounts;
CREATE POLICY "Users can view their own accounts" ON public.trading_accounts
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own accounts" ON public.trading_accounts;
CREATE POLICY "Users can insert their own accounts" ON public.trading_accounts
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own accounts" ON public.trading_accounts;
CREATE POLICY "Users can update their own accounts" ON public.trading_accounts
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own accounts" ON public.trading_accounts;
CREATE POLICY "Users can delete their own accounts" ON public.trading_accounts
  FOR DELETE
  USING (auth.uid() = user_id);

-- Harden trades UPDATE policy symmetrically with WITH CHECK
ALTER TABLE IF EXISTS public.trades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can update their own trades" ON public.trades;
CREATE POLICY "Users can update their own trades" ON public.trades
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
