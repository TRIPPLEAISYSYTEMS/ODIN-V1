-- =============================================================================
-- ODIN Trading System: Per-User Encrypted API Keys Vault Migration
-- Stores client-encrypted integration credentials (AI, Market Data, Calendar,
-- Webhook secrets) per authenticated user with strict auth.uid() RLS isolation.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.user_client_vault (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  encrypted_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  key_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_client_vault ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own client vault" ON public.user_client_vault;
CREATE POLICY "Users select own client vault"
  ON public.user_client_vault
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own client vault" ON public.user_client_vault;
CREATE POLICY "Users insert own client vault"
  ON public.user_client_vault
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own client vault" ON public.user_client_vault;
CREATE POLICY "Users update own client vault"
  ON public.user_client_vault
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own client vault" ON public.user_client_vault;
CREATE POLICY "Users delete own client vault"
  ON public.user_client_vault
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_client_vault TO authenticated;
REVOKE ALL ON public.user_client_vault FROM anon;

NOTIFY pgrst, 'reload schema';
